import CryptoKit
import Foundation
import OlaimarkCore

/// The Tamil spelling dictionary. It is not part of the app; it is fetched when asked for.
/// By the Thamizha team, Mozilla Public License 1.1, as kept in the Chromium project.
enum TamilDictionary {
    private static let commit = "83a1f854454f27139f2be88340b6458a600847ca"
    private static let source = "https://chromium.googlesource.com/chromium/deps/hunspell_dictionaries/+/\(commit)/"
    /// Each file with the identifier Git gives exactly this content.
    private static let parts = [
        ("ta_IN.aff", "985b2107110dd6bff12e6321956053afdbb168ff"),
        ("ta_IN.dic", "a43995358d260fede1b830745ad22937f5adc86f"),
    ]

    static var folder: URL { Storage.support.appendingPathComponent("Dictionaries") }

    static func install() async throws {
        var files: [(String, Data)] = []
        for (name, id) in parts {
            guard let url = URL(string: source + name + "?format=TEXT") else { throw NotesError("The address is wrong.") }
            let body: Data
            do {
                let (data, response) = try await URLSession.shared.data(from: url)
                guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
                body = data
            } catch {
                throw NotesError("The dictionary couldn’t be downloaded. Check your connection and try again.")
            }
            // Google's server sends files as Base64 text.
            guard let file = Data(base64Encoded: body, options: .ignoreUnknownCharacters), gitIdentifier(file) == id else {
                throw NotesError("The download wasn’t the expected file, so it wasn’t used.")
            }
            files.append((name, file))
        }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        for (name, data) in files { try data.write(to: folder.appendingPathComponent(name), options: .atomic) }
        try Data("Thamizha, from the Chromium project".utf8).write(to: folder.appendingPathComponent("source.txt"), options: .atomic)
    }

    /// Use a dictionary the person already has: a .dic file with its .aff file next to it.
    static func adopt(_ dic: URL) throws {
        let aff = dic.deletingPathExtension().appendingPathExtension("aff")
        guard FileManager.default.fileExists(atPath: aff.path) else {
            throw NotesError("“\(aff.lastPathComponent)” needs to be in the same folder as “\(dic.lastPathComponent)”.")
        }
        let files = [("ta_IN.aff", try Data(contentsOf: aff)), ("ta_IN.dic", try Data(contentsOf: dic))]
        guard files.allSatisfy({ String(data: $0.1, encoding: .utf8) != nil }) else { throw NotesError("The dictionary has to be saved as UTF-8.") }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        for (name, data) in files { try data.write(to: folder.appendingPathComponent(name), options: .atomic) }
        try Data("Your file \(dic.lastPathComponent)".utf8).write(to: folder.appendingPathComponent("source.txt"), options: .atomic)
    }

    static func read() -> [String: Any] {
        func text(_ name: String) -> String? { try? String(contentsOf: folder.appendingPathComponent(name), encoding: .utf8) }
        guard let aff = text("ta_IN.aff"), let dic = text("ta_IN.dic") else { return [:] }
        return ["aff": aff, "dic": dic, "info": ["source": text("source.txt") ?? ""]]
    }

    static func remove() throws {
        if FileManager.default.fileExists(atPath: folder.path) { try FileManager.default.removeItem(at: folder) }
    }

    private static func gitIdentifier(_ data: Data) -> String {
        var whole = Data("blob \(data.count)\0".utf8)
        whole.append(data)
        return Insecure.SHA1.hash(data: whole).map { String(format: "%02x", $0) }.joined()
    }
}

/// The app's own files. Notes are never kept here.
enum Storage {
    static var support: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("Olaimark")
    }

    static var settings: URL { support.appendingPathComponent("settings.json") }
    static var recovery: URL { support.appendingPathComponent("Recovery") }

    /// Used when the person picks Documents at first start.
    static var usualFolder: URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("Olaimark")
    }
}
