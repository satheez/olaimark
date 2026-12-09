import Foundation

/// A problem that can be shown to the person as it is.
public struct NotesError: LocalizedError {
    public let message: String
    public init(_ message: String) { self.message = message }
    public var errorDescription: String? { message }
}

public struct FileInfo: Equatable {
    public var path: String
    /// Whole milliseconds since 1970.
    public var modified: Double
    public var created: Double
    public var size: Int
}

public enum WriteResult {
    case saved(FileInfo)
    /// Asked to create a file, but something has that name.
    case exists
    /// Asked to change a file that is no longer there.
    case missing
    /// The file changed since it was last read.
    case conflict(text: String, modified: Double)
}

/// The folder notes are kept in. Paths are relative to it, with "/" between parts.
public final class NotesFolder: @unchecked Sendable {
    public let root: URL
    private let recovery: URL?
    private let fm = FileManager.default
    private let lock = NSLock()
    private var trashed: [String: URL] = [:]

    public static let extensions: Set<String> = ["md", "markdown", "txt", Vault.fileExtension]
    private static let largest = 8_000_000

    /// `recovery` holds a copy of each note for the moment it is being written.
    public init(root: URL, recovery: URL?) throws {
        self.root = root
        self.recovery = recovery
        var isFolder: ObjCBool = false
        guard FileManager.default.fileExists(atPath: root.path, isDirectory: &isFolder), isFolder.boolValue else {
            throw NotesError("The folder “\(root.lastPathComponent)” isn’t there.")
        }
        // Fails now, rather than at the first save, if macOS doesn't allow access.
        _ = try FileManager.default.contentsOfDirectory(atPath: root.path)
    }

    // MARK: Paths

    public func url(_ path: String) throws -> URL {
        if path.isEmpty { return root }
        let parts = path.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
        guard !parts.contains(where: { $0.isEmpty || $0 == "." || $0 == ".." || $0.contains("\0") }) else {
            throw NotesError("That isn’t a valid file name.")
        }
        return parts.reduce(root) { $0.appendingPathComponent($1) }
    }

    private func info(_ path: String, _ url: URL) throws -> FileInfo {
        let a = try fm.attributesOfItem(atPath: url.path)
        func ms(_ key: FileAttributeKey) -> Double {
            (((a[key] as? Date)?.timeIntervalSince1970 ?? 0) * 1000).rounded()
        }
        return FileInfo(
            path: path,
            modified: ms(.modificationDate),
            created: ms(.creationDate),
            size: (a[.size] as? NSNumber)?.intValue ?? 0
        )
    }

    private func present(_ url: URL) -> Bool { fm.fileExists(atPath: url.path) }

    // MARK: Reading

    public func scan() throws -> (files: [FileInfo], folders: [String]) {
        var files: [FileInfo] = []
        var folders: [String] = []
        let keys: [URLResourceKey] = [.isDirectoryKey, .isPackageKey, .isRegularFileKey, .contentModificationDateKey, .creationDateKey, .fileSizeKey]

        func walk(_ folder: URL, _ prefix: String, _ depth: Int) throws {
            let items = try fm.contentsOfDirectory(at: folder, includingPropertiesForKeys: keys, options: [.skipsHiddenFiles])
            for item in items {
                let name = item.lastPathComponent.precomposedStringWithCanonicalMapping
                if name.hasPrefix(".") { continue }
                let path = prefix.isEmpty ? name : prefix + "/" + name
                // A file can vanish between listing and looking at it.
                guard let v = try? item.resourceValues(forKeys: Set(keys)) else { continue }
                if v.isDirectory == true {
                    if v.isPackage == true || depth >= 24 { continue }
                    folders.append(path)
                    do {
                        try walk(item, path, depth + 1)
                    } catch where !present(item) {
                        folders.removeAll { $0 == path }
                    }
                } else if v.isRegularFile == true, Self.extensions.contains(item.pathExtension.lowercased()) {
                    let modified = ((v.contentModificationDate?.timeIntervalSince1970 ?? 0) * 1000).rounded()
                    let created = ((v.creationDate?.timeIntervalSince1970 ?? 0) * 1000).rounded()
                    files.append(FileInfo(path: path, modified: modified, created: created, size: v.fileSize ?? 0))
                }
            }
        }
        try walk(root, "", 0)
        return (files, folders)
    }

    public func read(_ path: String) throws -> (text: String, info: FileInfo) {
        let file = try url(path)
        let before = try info(path, file)
        guard before.size <= Self.largest else { throw NotesError("It’s too large to be a note.") }
        var result: Result<Data, Error> = .failure(NotesError("It couldn’t be read."))
        var failure: NSError?
        // Waits for the sync service to finish with the file, and to download it if needed.
        NSFileCoordinator().coordinate(readingItemAt: file, options: .withoutChanges, error: &failure) { u in
            result = Result { try Data(contentsOf: u) }
        }
        if let failure { throw failure }
        guard let text = String(data: try result.get(), encoding: .utf8) else {
            throw NotesError("It isn’t saved as Unicode (UTF-8) text.")
        }
        return (text, try info(path, file))
    }

    // MARK: Writing

    /// `expected` is when the file was last changed, as far as the caller knows. Nil creates a new file.
    /// `created` and `modified` set a new file's dates, for notes brought in from elsewhere.
    public func write(_ path: String, text: String, expected: Double?, created: Double? = nil, modified: Double? = nil) throws -> WriteResult {
        let file = try url(path)
        let data = Data(text.utf8)

        guard let expected else {
            if present(file) { return .exists }
            try fm.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            do {
                try data.write(to: file, options: .withoutOverwriting)
            } catch let e as CocoaError where e.code == .fileWriteFileExists {
                return .exists
            }
            var dates: [FileAttributeKey: Any] = [:]
            if let created { dates[.creationDate] = Date(timeIntervalSince1970: created / 1000) }
            if let modified { dates[.modificationDate] = Date(timeIntervalSince1970: modified / 1000) }
            if !dates.isEmpty { try? fm.setAttributes(dates, ofItemAtPath: file.path) }
            return .saved(try info(path, file))
        }

        guard present(file) else { return .missing }
        var result: Result<WriteResult, Error> = .failure(NotesError("It couldn’t be saved."))
        var failure: NSError?
        NSFileCoordinator().coordinate(writingItemAt: file, options: [], error: &failure) { u in
            result = Result {
                let now = try self.info(path, u)
                if now.modified != expected {
                    let text = String(data: try Data(contentsOf: u), encoding: .utf8) ?? ""
                    return .conflict(text: text, modified: now.modified)
                }
                let copy = try self.keepCopy(path, text)
                try Self.overwrite(u, with: data)
                if let copy { try? self.fm.removeItem(at: copy) }
                return .saved(try self.info(path, u))
            }
        }
        if let failure { throw failure }
        return try result.get()
    }

    /// Writes into the existing file instead of swapping in a new one, so sync services see
    /// an edit to the same file and keeps its history and sharing.
    private static func overwrite(_ file: URL, with data: Data) throws {
        let handle = try FileHandle(forWritingTo: file)
        defer { try? handle.close() }
        try handle.seek(toOffset: 0)
        try handle.write(contentsOf: data)
        try handle.truncate(atOffset: UInt64(data.count))
        try handle.synchronize()
    }

    // MARK: Recovery

    private struct Copy: Codable {
        var root: String
        var path: String
        var text: String
    }

    private func keepCopy(_ path: String, _ text: String) throws -> URL? {
        guard let recovery else { return nil }
        try fm.createDirectory(at: recovery, withIntermediateDirectories: true)
        let file = recovery.appendingPathComponent(UUID().uuidString + ".json")
        try JSONEncoder().encode(Copy(root: root.path, path: path, text: text)).write(to: file, options: .atomic)
        return file
    }

    /// Notes whose writing was cut short, by a crash or a power cut, come back as separate files.
    public func recover() {
        guard let recovery, let files = try? fm.contentsOfDirectory(at: recovery, includingPropertiesForKeys: nil) else { return }
        for file in files where file.pathExtension == "json" {
            guard let data = try? Data(contentsOf: file), let copy = try? JSONDecoder().decode(Copy.self, from: data), copy.root == root.path else { continue }
            if let now = try? read(copy.path), now.text == copy.text {
                try? fm.removeItem(at: file)
                continue
            }
            let name = copy.path as NSString
            let ext = name.pathExtension.isEmpty ? "md" : name.pathExtension
            for n in 1...50 {
                let path = "\(name.deletingPathExtension) (recovered\(n == 1 ? "" : " \(n)")).\(ext)"
                guard let r = try? write(path, text: copy.text, expected: nil) else { break }
                if case .saved = r {
                    try? fm.removeItem(at: file)
                    break
                }
            }
        }
    }

    // MARK: Moving and removing

    /// Returns false when something already has the new name.
    public func move(_ from: String, to: String) throws -> Bool {
        let a = try url(from)
        let b = try url(to)
        guard !from.isEmpty, !to.isEmpty else { throw NotesError("That isn’t a valid file name.") }
        guard present(a) else { throw NotesError("“\(a.lastPathComponent)” isn’t there any more.") }
        let sameFile = from.lowercased().precomposedStringWithCanonicalMapping == to.lowercased().precomposedStringWithCanonicalMapping
        if sameFile {
            // Only upper and lower case differ, which a Mac disk treats as the same name.
            guard rename(a.path, b.path) == 0 else { throw NotesError("It couldn’t be renamed.") }
            return true
        }
        if present(b) { return false }
        try fm.createDirectory(at: b.deletingLastPathComponent(), withIntermediateDirectories: true)
        try fm.moveItem(at: a, to: b)
        return true
    }

    public func makeFolder(_ path: String) throws {
        try fm.createDirectory(at: try url(path), withIntermediateDirectories: true)
    }

    /// Deletes a file outright, without the Trash. Used for the readable original once a locked
    /// copy has been checked. Returns false, and deletes nothing, if the file has changed.
    public func remove(_ path: String, expected: Double) throws -> Bool {
        let file = try url(path)
        guard !path.isEmpty, Self.extensions.contains(file.pathExtension.lowercased()) else { throw NotesError("That isn’t a note.") }
        var result: Result<Bool, Error> = .failure(NotesError("It couldn’t be deleted."))
        var failure: NSError?
        NSFileCoordinator().coordinate(writingItemAt: file, options: .forDeleting, error: &failure) { u in
            result = Result {
                guard self.present(u), try self.info(path, u).modified == expected else { return false }
                try self.fm.removeItem(at: u)
                return true
            }
        }
        if let failure { throw failure }
        return try result.get()
    }

    /// Returns a ticket for `restore`, or nil if the system doesn't say where the file went.
    public func trash(_ path: String) throws -> String? {
        guard !path.isEmpty else { throw NotesError("The notes folder itself can’t be removed here.") }
        var landed: NSURL?
        try fm.trashItem(at: try url(path), resultingItemURL: &landed)
        guard let place = landed as URL? else { return nil }
        let ticket = UUID().uuidString
        lock.lock()
        trashed[ticket] = place
        lock.unlock()
        return ticket
    }

    /// Returns false when something else has the name by now.
    public func restore(_ ticket: String, to path: String) throws -> Bool {
        lock.lock()
        let place = trashed[ticket]
        lock.unlock()
        guard let place, present(place) else { throw NotesError("It isn’t in the Trash any more.") }
        let target = try url(path)
        if present(target) { return false }
        try fm.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
        try fm.moveItem(at: place, to: target)
        lock.lock()
        trashed[ticket] = nil
        lock.unlock()
        return true
    }

    // MARK: Describing

    /// The service that syncs a folder, judged by where it is. Empty for an ordinary folder.
    public static func service(for path: String, home: String = NSHomeDirectory()) -> String {
        let p = path + "/"
        if p.contains("/Library/CloudStorage/GoogleDrive") || p.hasPrefix(home + "/My Drive/") || p.contains("/Google Drive/") || p.hasPrefix("/Volumes/GoogleDrive/") { return "Google Drive" }
        if p.contains("/Library/Mobile Documents/") { return "iCloud Drive" }
        if p.contains("/Library/CloudStorage/Dropbox") || p.hasPrefix(home + "/Dropbox/") { return "Dropbox" }
        if p.contains("/Library/CloudStorage/OneDrive") || p.hasPrefix(home + "/OneDrive") { return "OneDrive" }
        // Other services that use macOS's own way of syncing: Box, pCloud and so on.
        if let r = p.range(of: "/Library/CloudStorage/") {
            let name = p[r.upperBound...].prefix { $0 != "/" }.prefix { $0 != "-" }
            if !name.isEmpty { return String(name) }
        }
        return ""
    }
}
