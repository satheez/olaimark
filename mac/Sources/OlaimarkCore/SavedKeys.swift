import Foundation
import Security

/// The key, kept in this Mac's login Keychain while the app lock is off. That is how
/// Olaimark opens encrypted notes by itself. While the lock is on, nothing is kept here.
///
/// Items stay on this Mac: they aren't marked for iCloud Keychain.
public struct SavedKeys: Sendable {
    public static let app = SavedKeys(service: "dev.satheez.olaimark.key")
    private let service: String

    public init(service: String) { self.service = service }

    private func query(_ more: [CFString: Any] = [:]) -> CFDictionary {
        let base: [CFString: Any] = [kSecClass: kSecClassGenericPassword, kSecAttrService: service]
        return base.merging(more) { _, new in new } as CFDictionary
    }

    private func trouble(_ status: OSStatus) -> NotesError {
        if status == errSecUserCanceled || status == errSecAuthFailed {
            return NotesError("Olaimark wasn’t allowed to use the key kept in the Keychain.")
        }
        let why = SecCopyErrorMessageString(status, nil) as String? ?? "Error \(status)."
        return NotesError("The Keychain answered: \(why)")
    }

    /// The names of the keys that are kept. Doesn't read the keys themselves.
    public func names() throws -> [String] {
        var found: CFTypeRef?
        let status = SecItemCopyMatching(query([kSecReturnAttributes: true, kSecMatchLimit: kSecMatchLimitAll]), &found)
        if status == errSecItemNotFound { return [] }
        guard status == errSecSuccess else { throw trouble(status) }
        return (found as? [[String: Any]] ?? []).compactMap { $0[kSecAttrAccount as String] as? String }
    }

    /// May wait for the person: after an update, macOS asks them before it hands the key over.
    public func read(_ name: String) throws -> String? {
        var found: CFTypeRef?
        let status = SecItemCopyMatching(query([kSecAttrAccount: name, kSecReturnData: true, kSecMatchLimit: kSecMatchLimitOne]), &found)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = found as? Data else { throw trouble(status) }
        return String(data: data, encoding: .utf8)
    }

    public func save(_ key: String, name: String) throws {
        // Made afresh each time, so that it belongs to the version of the app that is running.
        try remove(name)
        let status = SecItemAdd(query([kSecAttrAccount: name, kSecAttrLabel: "Olaimark notes key", kSecValueData: Data(key.utf8)]), nil)
        guard status == errSecSuccess else { throw trouble(status) }
        guard try read(name) == key else { throw NotesError("The Keychain didn’t keep the key.") }
    }

    public func remove(_ name: String) throws {
        let status = SecItemDelete(query([kSecAttrAccount: name]))
        guard status == errSecSuccess || status == errSecItemNotFound else { throw trouble(status) }
    }

    /// Remove every key but one, or all of them, and make sure they are gone.
    public func clear(except kept: String? = nil) throws {
        for name in try names() where name != kept { try remove(name) }
        guard try names().allSatisfy({ $0 == kept }) else { throw NotesError("The key is still in the Keychain.") }
    }
}
