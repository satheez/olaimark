import AppKit
import OlaimarkCore
import UniformTypeIdentifiers
import WebKit

/// Answers the interface. Each message is a name and some JSON, and gets JSON back.
/// web/dev/memory-host.js is a stand-in with the same names.
@MainActor
final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
    weak var window: NSWindow?
    var onReady: () -> Void = {}
    var onFolderChange: () -> Void = {}

    private var folder: NotesFolder?
    private let vault = Vault()
    private var watcher: FolderWatcher?
    private let disk = DispatchQueue(label: "dev.satheez.olaimark.disk", qos: .userInitiated, attributes: .concurrent)
    private var lastPress: NSEvent?
    private nonisolated static var nothing: [String: Any] { [:] }

    override init() {
        super.init()
        NSEvent.addLocalMonitorForEvents(matching: .leftMouseDown) { [weak self] event in
            self?.lastPress = event
            return event
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        guard message.frameInfo.isMainFrame,
              let body = message.body as? [String: Any],
              let name = body["name"] as? String
        else { return (nil, "That message wasn’t understood.") }
        do {
            let raw = Data((body["args"] as? String ?? "{}").utf8)
            let args = try JSONSerialization.jsonObject(with: raw) as? [String: Any] ?? [:]
            let answer = try await handle(name, Args(args))
            let json = try JSONSerialization.data(withJSONObject: answer, options: .fragmentsAllowed)
            return (String(decoding: json, as: UTF8.self), nil)
        } catch {
            return (nil, error.localizedDescription)
        }
    }

    private struct Args {
        let values: [String: Any]
        init(_ values: [String: Any]) { self.values = values }
        func text(_ key: String) throws -> String {
            guard let v = values[key] as? String else { throw NotesError("Something is missing: \(key).") }
            return v
        }
        func number(_ key: String) -> Double? { (values[key] as? NSNumber)?.doubleValue }
    }

    /// Runs file work away from the interface. A cloud folder can take a while to answer.
    private func onDisk(_ work: @escaping @Sendable (NotesFolder) throws -> Any) async throws -> Any {
        guard let folder else { throw NotesError("No folder is open.") }
        return try await withCheckedThrowingContinuation { (done: CheckedContinuation<Any, Error>) in
            disk.async { done.resume(with: Result { try work(folder) }) }
        }
    }

    /// Runs Keychain work away from the interface. macOS may stop to ask the person something.
    private func aside<T: Sendable>(_ work: @escaping @Sendable () throws -> T) async throws -> T {
        try await withCheckedThrowingContinuation { (done: CheckedContinuation<T, Error>) in
            disk.async { done.resume(with: Result { try work() }) }
        }
    }

    private func handle(_ name: String, _ args: Args) async throws -> Any {
        switch name {
        // The app
        case "info": return info()
        case "saveSettings": return try saveSettings(args)
        case "window": return moveWindow(try args.text("do"))
        case "theme": return setTheme(try args.text("theme"))
        case "edit": return edit(try args.text("do"))
        case "copy":
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(try args.text("text"), forType: .string)
            return Self.nothing
        case "openUrl":
            guard let url = URL(string: try args.text("url")), ["http", "https", "mailto"].contains(url.scheme?.lowercased() ?? "") else {
                throw NotesError("That link can’t be opened.")
            }
            NSWorkspace.shared.open(url)
            return Self.nothing

        // The folder
        case "pickFolder": return pickFolder(from: try args.text("from"))
        case "openRoot": return try await openRoot(try args.text("path"))
        case "reveal":
            guard let folder else { throw NotesError("No folder is open.") }
            NSWorkspace.shared.activateFileViewerSelecting([try folder.url(try args.text("path"))])
            return Self.nothing
        case "scan":
            return try await onDisk { f in
                let s = try f.scan()
                return [
                    "folders": s.folders,
                    "files": s.files.map { ["path": $0.path, "mtime": $0.modified, "ctime": $0.created, "size": $0.size] as [String: Any] },
                ] as [String: Any]
            }
        case "read":
            let path = try args.text("path")
            return try await onDisk { f in
                let r = try f.read(path)
                return ["text": r.text, "mtime": r.info.modified, "size": r.info.size] as [String: Any]
            }
        case "readFile":
            let path = try args.text("path")
            return try await onDisk { f in try readPicture(f, path) }
        case "writeFile":
            let path = try args.text("path")
            let data = try args.text("data")
            return try await onDisk { f in try writePicture(f, path, data) }
        case "write":
            let path = try args.text("path")
            let text = try args.text("text")
            let expected = args.number("mtime")
            let created = args.number("created")
            let modified = args.number("modified")
            return try await onDisk { f in
                switch try f.write(path, text: text, expected: expected, created: created, modified: modified) {
                case .saved(let i): return ["mtime": i.modified, "ctime": i.created, "size": i.size] as [String: Any]
                case .exists: return ["exists": true]
                case .missing: return ["missing": true]
                case .conflict(let text, let modified): return ["conflict": true, "text": text, "mtime": modified] as [String: Any]
                }
            }
        case "remove":
            let path = try args.text("path")
            guard let expected = args.number("mtime") else { throw NotesError("Something is missing: mtime.") }
            return try await onDisk { f in ["changed": !(try f.remove(path, expected: expected))] }
        case "pickBackup": return try await pickBackup()
        case "saveFile": return try await saveFile(name: try args.text("name"), data: try args.text("data"))
        case "move":
            let from = try args.text("from")
            let to = try args.text("to")
            return try await onDisk { f in ["exists": !(try f.move(from, to: to))] }
        case "mkdir":
            let path = try args.text("path")
            return try await onDisk { f in
                try f.makeFolder(path)
                return Self.nothing
            }
        case "trash":
            let path = try args.text("path")
            return try await onDisk { f in ["trashed": try f.trash(path) ?? ""] }
        case "untrash":
            let ticket = try args.text("trashed")
            let to = try args.text("to")
            return try await onDisk { f in ["exists": !(try f.restore(ticket, to: to))] }

        // Locking
        case "keyNew": return ["key": Vault.newKey()]
        case "keyId": return ["id": try Vault.identifier(try args.text("key"))]
        case "keyHold": return ["id": try vault.hold(try args.text("key"), makeCurrent: (args.values["current"] as? Bool) ?? false)]
        case "keyForget":
            vault.forget()
            return Self.nothing
        case "keyLoad":
            let current = args.values["current"] as? String
            let found = try await aside { () -> [String: String] in
                var keys: [String: String] = [:]
                for name in try SavedKeys.app.names() { keys[name] = try SavedKeys.app.read(name) }
                return keys
            }
            for (name, key) in found { try vault.hold(key, makeCurrent: name == current) }
            return ["held": Array(found.keys)]
        case "keyKeep":
            let held = vault.held
            guard !held.isEmpty else { throw NotesError("Olaimark is locked. Enter your key first.") }
            try await aside { for (name, key) in held { try SavedKeys.app.save(key, name: name) } }
            return Self.nothing
        case "keyDrop":
            let kept = args.values["except"] as? String
            try await aside { try SavedKeys.app.clear(except: kept) }
            return Self.nothing
        case "seal":
            let sealed = try vault.seal(try args.text("text"))
            return ["text": sealed, "id": vault.current ?? ""]
        case "unseal":
            let file = try args.text("text")
            guard let id = Vault.identifier(ofFile: file) else { throw NotesError("This locked note is damaged.") }
            guard let text = try vault.open(file) else { return ["id": id, "shut": true] as [String: Any] }
            return ["id": id, "text": text]
        case "copySecret": return copySecret(try args.text("text"))

        // Spelling
        case "spellCheck": return misspelled(args.values["words"] as? [String] ?? [], try args.text("lang"))
        case "spellSuggest": return guesses(try args.text("word"), try args.text("lang"))
        case "dictRead": return TamilDictionary.read()
        case "dictInstall":
            try await TamilDictionary.install()
            return Self.nothing
        case "dictPick": return try pickDictionary()
        case "dictRemove":
            try TamilDictionary.remove()
            return Self.nothing
        default: throw NotesError("Unknown request: \(name).")
        }
    }

    // MARK: The app

    private func info() -> [String: Any] {
        var out: [String: Any] = [
            "version": Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0",
            "languages": NSSpellChecker.shared.availableLanguages,
            "defaultRoot": Storage.usualFolder.path,
        ]
        if let data = try? Data(contentsOf: Storage.settings), let saved = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            out["settings"] = saved
        }
        return out
    }

    private func saveSettings(_ args: Args) throws -> Any {
        let data = try JSONSerialization.data(withJSONObject: args.values["values"] as? [String: Any] ?? [:], options: [.prettyPrinted, .sortedKeys])
        try FileManager.default.createDirectory(at: Storage.support, withIntermediateDirectories: true)
        try data.write(to: Storage.settings, options: .atomic)
        return Self.nothing
    }

    private func moveWindow(_ action: String) -> Any {
        switch action {
        case "ready": onReady()
        case "drag":
            if let lastPress, NSEvent.pressedMouseButtons & 1 == 1 { window?.performDrag(with: lastPress) }
        case "zoom":
            if UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") == "Minimize" { window?.performMiniaturize(nil) } else { window?.performZoom(nil) }
        default: break
        }
        return Self.nothing
    }

    private func setTheme(_ theme: String) -> Any {
        switch theme {
        case "light": NSApp.appearance = NSAppearance(named: .aqua)
        case "dark": NSApp.appearance = NSAppearance(named: .darkAqua)
        default: NSApp.appearance = nil
        }
        return Self.nothing
    }

    private func edit(_ action: String) -> Any {
        switch action {
        case "cut": NSApp.sendAction(#selector(NSText.cut(_:)), to: nil, from: nil)
        case "copy": NSApp.sendAction(#selector(NSText.copy(_:)), to: nil, from: nil)
        case "paste": NSApp.sendAction(#selector(NSText.paste(_:)), to: nil, from: nil)
        default: break
        }
        return Self.nothing
    }

    // MARK: The folder

    private func pickFolder(from current: String) -> Any {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = true
        panel.prompt = "Use This Folder"
        panel.message = "Choose where your notes are kept. To sync them, pick or make a folder inside iCloud Drive, Google Drive, Dropbox or OneDrive."
        if !current.isEmpty { panel.directoryURL = URL(fileURLWithPath: current).deletingLastPathComponent() }
        guard panel.runModal() == .OK, let url = panel.url else { return ["path": NSNull()] }
        return ["path": url.path]
    }

    private func openRoot(_ path: String) async throws -> Any {
        let url = URL(fileURLWithPath: path)
        let next = try await withCheckedThrowingContinuation { (done: CheckedContinuation<NotesFolder, Error>) in
            disk.async {
                done.resume(with: Result {
                    if url.path == Storage.usualFolder.path {
                        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
                    }
                    let f = try NotesFolder(root: url, recovery: Storage.recovery)
                    f.recover()
                    return f
                })
            }
        }
        folder = next
        watcher = FolderWatcher(path: next.root.path) { [weak self] in
            guard let self else { return }
            self.onFolderChange()
        }
        return [
            "path": next.root.path,
            "shown": (next.root.path as NSString).abbreviatingWithTildeInPath,
            "name": next.root.lastPathComponent,
            "service": NotesFolder.service(for: next.root.path),
        ]
    }

    /// Puts the key on the clipboard, asks clipboard managers not to keep it, and clears it after a minute.
    private func copySecret(_ text: String) -> Any {
        let board = NSPasteboard.general
        board.clearContents()
        board.setString(text, forType: .string)
        board.setString("", forType: NSPasteboard.PasteboardType("org.nspasteboard.ConcealedType"))
        let mine = board.changeCount
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(60))
            if NSPasteboard.general.changeCount == mine { NSPasteboard.general.clearContents() }
        }
        return Self.nothing
    }

    /// The text of a Standard Notes backup: the file itself, or the .zip it comes in.
    /// Export: the interface makes the file (a note, or a zip of many), and this asks where it goes.
    private func saveFile(name: String, data: String) async throws -> Any {
        guard let bytes = Data(base64Encoded: data) else { throw NotesError("The export couldn’t be prepared.") }
        let panel = NSSavePanel()
        panel.title = "Export"
        panel.prompt = "Export"
        panel.nameFieldStringValue = name
        panel.canCreateDirectories = true
        panel.isExtensionHidden = false
        if let type = UTType(filenameExtension: (name as NSString).pathExtension) { panel.allowedContentTypes = [type] }
        panel.directoryURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
        guard panel.runModal() == .OK, let url = panel.url else { return ["path": NSNull()] }
        try await aside { try bytes.write(to: url, options: .atomic) }
        return ["path": url.path]
    }

    private func pickBackup() async throws -> Any {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = false
        panel.message = "Choose a decrypted Standard Notes backup: the .zip, or the “Backup and Import File” inside it."
        panel.prompt = "Import"
        guard panel.runModal() == .OK, let url = panel.url else { return ["text": NSNull()] }
        let text = try await withCheckedThrowingContinuation { (done: CheckedContinuation<String, Error>) in
            disk.async {
                done.resume(with: Result {
                    let data = url.pathExtension.lowercased() == "zip" ? try Self.backup(inside: url) : try Data(contentsOf: url)
                    guard let text = String(data: data, encoding: .utf8) else { throw NotesError("That file isn’t text.") }
                    return text
                })
            }
        }
        return ["text": text, "name": url.lastPathComponent]
    }

    private nonisolated static func backup(inside zip: URL) throws -> Data {
        let unzip = Process()
        unzip.executableURL = URL(fileURLWithPath: "/usr/bin/unzip")
        // Straight to memory, so no readable copy is left on the disk.
        unzip.arguments = ["-p", zip.path, "*Backup and Import File*"]
        let pipe = Pipe()
        unzip.standardOutput = pipe
        unzip.standardError = FileHandle.nullDevice
        try unzip.run()
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        unzip.waitUntilExit()
        guard unzip.terminationStatus == 0, !data.isEmpty else { throw NotesError("There’s no Standard Notes backup in that .zip.") }
        return data
    }

    // MARK: Spelling

    /// One answer per word: is it misspelled?
    private func misspelled(_ words: [String], _ language: String) -> Any {
        var wrong = [Bool](repeating: false, count: words.count)
        // One word per line, so a single pass finds them all.
        let text = words.joined(separator: "\n")
        var starts: [Int] = []
        var at = 0
        for w in words {
            starts.append(at)
            at += w.utf16.count + 1
        }
        var from = 0
        var k = 0
        while from < at {
            let r = NSSpellChecker.shared.checkSpelling(of: text, startingAt: from, language: language, wrap: false, inSpellDocumentWithTag: 0, wordCount: nil)
            if r.location == NSNotFound || r.length == 0 { break }
            while k + 1 < starts.count, starts[k + 1] <= r.location { k += 1 }
            wrong[k] = true
            from = max(NSMaxRange(r), from + 1)
        }
        return wrong
    }

    private func guesses(_ word: String, _ language: String) -> Any {
        let range = NSRange(location: 0, length: word.utf16.count)
        let found = NSSpellChecker.shared.guesses(forWordRange: range, in: word, language: language, inSpellDocumentWithTag: 0) ?? []
        return Array(found.prefix(6))
    }

    private func pickDictionary() throws -> Any {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = false
        panel.message = "Choose a Tamil .dic file. Its .aff file has to be in the same folder."
        guard panel.runModal() == .OK, let url = panel.url else { return ["picked": false] }
        guard url.pathExtension.lowercased() == "dic" else { throw NotesError("Choose the file that ends in .dic.") }
        try TamilDictionary.adopt(url)
        return ["picked": true]
    }
}

// ---- Pictures in notes ----
// Notes show pictures from anywhere in the notes folder. New ones are kept in .attachments, which
// isn't listed as a folder. An encrypted note's pictures are encrypted text files instead.

private let pictureTypes: Set<String> = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "heic", "avif"]

private func readPicture(_ f: NotesFolder, _ path: String) throws -> Any {
    let url = try f.url(path)
    guard pictureTypes.contains(url.pathExtension.lowercased()) else { throw NotesError("Only pictures can be read this way.") }
    let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
    guard size <= 25_000_000 else { throw NotesError("That picture is too big to show.") }
    guard let data = try? Data(contentsOf: url) else { throw NotesError("That picture isn’t there.") }
    return ["data": data.base64EncodedString()]
}

private func writePicture(_ f: NotesFolder, _ path: String, _ data: String) throws -> Any {
    guard path.hasPrefix(".attachments/") else { throw NotesError("New pictures go in .attachments.") }
    let url = try f.url(path)
    guard pictureTypes.contains(url.pathExtension.lowercased()), let bytes = Data(base64Encoded: data) else { throw NotesError("That isn’t a picture.") }
    if FileManager.default.fileExists(atPath: url.path) { return ["exists": true] }
    try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    try bytes.write(to: url, options: .withoutOverwriting)
    return ["saved": true]
}
