import CryptoKit
import Foundation

/// Locks and opens notes.
///
/// There is one secret: the key the person was shown when they turned encryption on.
/// Nothing else can open an encrypted note. It is held in memory, and with the app lock
/// off also in the Mac's Keychain (SavedKeys.swift). There is no reset,
/// recovery key or master key. docs/ENCRYPTION.md describes the format, and
/// scripts/open-locked-note.mjs is a second implementation of it.
public final class Vault {
    public static let fileExtension = "olai"
    private static let magic = "OLAIMARK-LOCKED-1"
    private static let alphabet = Array("0123456789ABCDEFGHJKMNPQRSTVWXYZ")
    private static let randomLetters = 30
    private static let salt = Data("olaimark".utf8)

    private var masters: [String: SymmetricKey] = [:]
    /// The keys themselves, by name, for putting in the Keychain.
    public private(set) var held: [String: String] = [:]
    /// The key that newly locked notes use.
    public private(set) var current: String?

    public init() {}

    // MARK: Keys

    /// 30 random letters, 150 bits, and 2 more that catch typing mistakes.
    public static func newKey() -> String {
        var random = SystemRandomNumberGenerator()
        let body = (0..<randomLetters).map { _ in alphabet[Int.random(in: 0..<32, using: &random)] }
        return grouped(String(body) + check(String(body)))
    }

    private static func grouped(_ key: String) -> String {
        let letters = Array(key)
        return stride(from: 0, to: letters.count, by: 4).map { String(letters[$0..<min($0 + 4, letters.count)]) }.joined(separator: "-")
    }

    private static func check(_ body: String) -> String {
        let h = Array(SHA256.hash(data: Data(("olaimark/v1/check" + body).utf8)))
        return String([alphabet[Int(h[0] & 31)], alphabet[Int(h[1] & 31)]])
    }

    /// Accepts lower case, any spacing, and O for 0 or I and L for 1.
    public static func canonical(_ typed: String) throws -> String {
        var key = ""
        for c in typed.uppercased() where !(c == "-" || c == "–" || c == "—" || c.isWhitespace) {
            switch c {
            case "O": key.append("0")
            case "I", "L": key.append("1")
            default: key.append(c)
            }
        }
        guard key.count == randomLetters + 2 else {
            throw NotesError("A key has 32 letters and numbers. This has \(key.count).")
        }
        guard key.allSatisfy({ alphabet.contains($0) }), check(String(key.prefix(randomLetters))) == String(key.suffix(2)) else {
            throw NotesError("There’s a typing mistake in the key.")
        }
        return key
    }

    private static func derive(_ input: SymmetricKey, salt: Data, _ purpose: String, _ count: Int = 32) -> SymmetricKey {
        HKDF<SHA256>.deriveKey(inputKeyMaterial: input, salt: salt, info: Data(purpose.utf8), outputByteCount: count)
    }

    private static func secret(_ key: String) -> SymmetricKey { SymmetricKey(data: Data(key.utf8)) }

    /// A name for a key that says nothing about the key itself.
    public static func identifier(_ typed: String) throws -> String {
        derive(secret(try canonical(typed)), salt: salt, "olaimark/v1/id", 8).withUnsafeBytes { hex($0) }
    }

    /// Hold a key in memory, so that notes locked with it can be opened.
    @discardableResult
    public func hold(_ typed: String, makeCurrent: Bool) throws -> String {
        let key = try Self.canonical(typed)
        let id = try Self.identifier(key)
        masters[id] = Self.derive(Self.secret(key), salt: Self.salt, "olaimark/v1/master")
        held[id] = key
        if makeCurrent || current == nil { current = id }
        return id
    }

    /// Forget every key. Locked notes can't be opened again until the key is entered.
    public func forget() {
        masters = [:]
        held = [:]
        current = nil
    }

    // MARK: Notes

    public func seal(_ text: String) throws -> String {
        guard let current, let master = masters[current] else { throw NotesError("Olaimark is locked. Enter your key first.") }
        // A fresh salt, and so a fresh encryption key, each time a note is saved.
        let fresh = SymmetricKey(size: .bits128).withUnsafeBytes { Data($0) }
        let header = "\(Self.magic) \(current) \(fresh.withUnsafeBytes { Self.hex($0) })"
        let noteKey = Self.derive(master, salt: fresh, "olaimark/v1/note")
        let box = try AES.GCM.seal(Data(text.utf8), using: noteKey, authenticating: Data(header.utf8))
        guard let combined = box.combined else { throw NotesError("The note couldn’t be locked.") }
        return header + "\n" + combined.base64EncodedString() + "\n"
    }

    private static func parts(_ file: String) -> (header: String, id: String, salt: Data, body: Data)? {
        let lines = file.split(whereSeparator: { $0.isNewline }).map(String.init)
        guard lines.count == 2 else { return nil }
        let words = lines[0].split(separator: " ", omittingEmptySubsequences: false).map(String.init)
        guard words.count == 3, words[0] == magic, words[1].count == 16, words[2].count == 32,
              let salt = bytes(words[2]), let body = Data(base64Encoded: lines[1]) else { return nil }
        return (lines[0], words[1], salt, body)
    }

    /// Which key locked this file.
    public static func identifier(ofFile file: String) -> String? { parts(file)?.id }

    /// Nil when the key for it hasn't been entered. Throws when the file is damaged or was tampered with.
    public func open(_ file: String) throws -> String? {
        guard let p = Self.parts(file) else { throw NotesError("This locked note is damaged.") }
        guard let master = masters[p.id] else { return nil }
        let noteKey = Self.derive(master, salt: p.salt, "olaimark/v1/note")
        guard let box = try? AES.GCM.SealedBox(combined: p.body),
              let data = try? AES.GCM.open(box, using: noteKey, authenticating: Data(p.header.utf8)),
              let text = String(data: data, encoding: .utf8)
        else { throw NotesError("This locked note is damaged.") }
        return text
    }

    // MARK: Hex

    private static func hex(_ raw: UnsafeRawBufferPointer) -> String {
        raw.map { String(format: "%02x", $0) }.joined()
    }

    private static func bytes(_ hex: String) -> Data? {
        let c = Array(hex)
        guard c.count % 2 == 0 else { return nil }
        var out = Data()
        for i in stride(from: 0, to: c.count, by: 2) {
            guard let b = UInt8(String(c[i...i + 1]), radix: 16) else { return nil }
            out.append(b)
        }
        return out
    }
}
