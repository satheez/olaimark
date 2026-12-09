import Foundation
import OlaimarkCore

// Runs on the Mac that will use the app, before it is installed. Uses a temporary folder only.
var failures = 0
func check(_ name: String, _ test: () throws -> Bool) {
    var ok = false
    var why = ""
    do { ok = try test() } catch { why = " (\(error.localizedDescription))" }
    print(ok ? "  ✓ \(name)" : "  ✗ \(name)\(why)")
    if !ok { failures += 1 }
}
func fails(_ work: () throws -> Void) -> Bool {
    do { try work() } catch { return true }
    return false
}

// Made by scripts/open-locked-note.mjs, a separate implementation of the same format.
let sampleKey = "0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXQ4"
let sampleFile = "OLAIMARK-LOCKED-1 30d3991bd8c6603a 000102030405060708090a0b0c0d0e0f\nEBESExQVFhcYGRob7ep52poK9VVsUpdZudu/p68AxrmMoYZmZqGjeMW8Fk46D80n3hUWvC+gDWJqtrVBBLFZgYG8btvfz7BgxrxvlJzUdXmSDVqzPtT9VAbwqC4GPg==\n"
let sampleText = "{\"title\":\"சோதனை\",\"text\":\"வணக்கம் hello\\n\"}"

check("opens a note locked by the other implementation") {
    let v = Vault()
    let id = try v.hold(sampleKey, makeCurrent: true)
    return try id == "30d3991bd8c6603a" && Vault.identifier(ofFile: sampleFile) == id && v.open(sampleFile) == sampleText
}
check("what it locks, it opens, and no two files are alike") {
    let v = Vault()
    try v.hold(Vault.newKey(), makeCurrent: true)
    let text = String(repeating: "தமிழ் and English. ", count: 4000)
    let a = try v.seal(text)
    let b = try v.seal(text)
    return try a != b && !a.contains("English") && v.open(a) == text && v.open(b) == text
}
check("another key can’t open it") {
    let v = Vault()
    try v.hold(Vault.newKey(), makeCurrent: true)
    let file = try v.seal("secret")
    let w = Vault()
    try w.hold(Vault.newKey(), makeCurrent: true)
    let other = try w.open(file)
    // Nor when the file claims to be for that other key.
    let forged = file.replacingOccurrences(of: v.current!, with: w.current!)
    return other == nil && fails { _ = try w.open(forged) }
}
check("a changed file is refused") {
    let v = Vault()
    try v.hold(sampleKey, makeCurrent: true)
    let broken = sampleFile.replacingOccurrences(of: "EBES", with: "EBET")
    let salted = sampleFile.replacingOccurrences(of: "0e0f", with: "0e0e")
    return fails { _ = try v.open(broken) } && fails { _ = try v.open(salted) } && fails { _ = try v.open("hello") }
}
check("forgetting the key locks everything") {
    let v = Vault()
    try v.hold(sampleKey, makeCurrent: true)
    v.forget()
    return try v.open(sampleFile) == nil && fails { _ = try v.seal("x") }
}
check("keys are strong, all different, and typing mistakes are caught") {
    let keys = (0..<500).map { _ in Vault.newKey() }
    let good = try keys.allSatisfy { try Vault.canonical($0.lowercased().replacingOccurrences(of: "-", with: " ")).count == 32 }
    let k = Array(sampleKey)
    let swapped = String(k[0..<5] + [k[6], k[5]] + k[7...])
    return good && Set(keys).count == 500 && fails { _ = try Vault.canonical(swapped) } && fails { _ = try Vault.canonical("short") }
}
check("keeps a key in this Mac’s Keychain, and takes it out again") {
    let keys = SavedKeys(service: "dev.satheez.olaimark.check-\(UUID().uuidString)")
    defer { try? keys.clear() }
    guard try keys.names().isEmpty, try keys.read("a") == nil else { return false }
    try keys.save("one", name: "a")
    try keys.save("two", name: "b")
    try keys.save("three", name: "a")
    guard try keys.read("a") == "three", try keys.read("b") == "two", try keys.names().sorted() == ["a", "b"] else { return false }
    try keys.clear(except: "a")
    guard try keys.names() == ["a"] else { return false }
    try keys.clear()
    return try keys.names().isEmpty && keys.read("a") == nil
}

let base = FileManager.default.temporaryDirectory.appendingPathComponent("olaimark-check-\(UUID().uuidString)")
try FileManager.default.createDirectory(at: base.appendingPathComponent("notes"), withIntermediateDirectories: true)
let folder = try NotesFolder(root: base.appendingPathComponent("notes"), recovery: base.appendingPathComponent("recovery"))
func saved(_ r: WriteResult) -> FileInfo? { if case .saved(let i) = r { return i } else { return nil } }

check("knows which service syncs a folder") {
    let s = { NotesFolder.service(for: $0, home: "/Users/me") }
    return s("/Users/me/Library/CloudStorage/GoogleDrive-me@x.com/My Drive/Notes") == "Google Drive"
        && s("/Users/me/Library/Mobile Documents/com~apple~CloudDocs/Notes") == "iCloud Drive"
        && s("/Users/me/Library/CloudStorage/Dropbox/Notes") == "Dropbox"
        && s("/Users/me/Library/CloudStorage/OneDrive-Personal/Notes") == "OneDrive"
        && s("/Users/me/Library/CloudStorage/pCloud Drive-x/Notes") == "pCloud Drive"
        && s("/Users/me/Documents/Notes") == ""
}
check("creates, reads and changes a note") {
    guard let a = saved(try folder.write("வேலை/a.md", text: String(repeating: "x", count: 900), expected: nil)),
          saved(try folder.write("வேலை/a.md", text: "short", expected: a.modified)) != nil else { return false }
    return try folder.read("வேலை/a.md").text == "short" && folder.scan().files.map(\.path) == ["வேலை/a.md"]
}
check("never overwrites a note that changed") {
    guard case .conflict(let text, _) = try folder.write("வேலை/a.md", text: "mine", expected: 1) else { return false }
    guard case .exists = try folder.write("வேலை/a.md", text: "mine", expected: nil) else { return false }
    return text == "short"
}
check("keeps the dates of imported notes") {
    let i = saved(try folder.write("old.md", text: "x", expected: nil, created: 1_600_000_000_000, modified: 1_650_000_000_000))
    return i?.created == 1_600_000_000_000 && i?.modified == 1_650_000_000_000
}
check("deletes a readable original only if it hasn’t changed") {
    let now = try folder.read("old.md").info.modified
    let refused = try folder.remove("old.md", expected: now - 5)
    let gone = try folder.remove("old.md", expected: now)
    return !refused && gone && fails { _ = try folder.read("old.md") }
}
check("renames, including a change of case only") {
    _ = try folder.write("idea.md", text: "x", expected: nil)
    return try folder.move("idea.md", to: "Idea.md") && folder.scan().files.map(\.path).contains("Idea.md")
}
check("leaves no copies behind") {
    ((try? FileManager.default.contentsOfDirectory(atPath: base.appendingPathComponent("recovery").path)) ?? []).isEmpty
}
try? FileManager.default.removeItem(at: base)

print(failures == 0 ? "  All checks passed." : "  \(failures) failed. Olaimark was not installed.")
exit(failures == 0 ? 0 : 1)
