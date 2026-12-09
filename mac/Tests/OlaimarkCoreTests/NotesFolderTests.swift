import XCTest
@testable import OlaimarkCore

final class NotesFolderTests: XCTestCase {
    private var base: URL!
    private var folder: NotesFolder!

    override func setUpWithError() throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("olaimark-\(UUID().uuidString)")
        let notes = base.appendingPathComponent("notes")
        try FileManager.default.createDirectory(at: notes, withIntermediateDirectories: true)
        folder = try NotesFolder(root: notes, recovery: base.appendingPathComponent("recovery"))
    }

    override func tearDown() { try? FileManager.default.removeItem(at: base) }

    private func saved(_ r: WriteResult, line: UInt = #line) throws -> FileInfo {
        guard case .saved(let info) = r else { XCTFail("not saved: \(r)", line: line); throw NotesError("") }
        return info
    }

    func testCreateReadChange() throws {
        let a = try saved(folder.write("Work/தமிழ்.md", text: "one", expected: nil))
        XCTAssertEqual(try folder.read("Work/தமிழ்.md").text, "one")
        _ = try saved(folder.write("Work/தமிழ்.md", text: "a longer text", expected: a.modified))
        XCTAssertEqual(try folder.read("Work/தமிழ்.md").text, "a longer text")
        let s = try folder.scan()
        XCTAssertEqual(s.files.map(\.path), ["Work/தமிழ்.md"])
        XCTAssertEqual(s.folders, ["Work"])
    }

    func testShorterTextLeavesNothingBehind() throws {
        let a = try saved(folder.write("a.md", text: String(repeating: "x", count: 500), expected: nil))
        _ = try saved(folder.write("a.md", text: "y", expected: a.modified))
        XCTAssertEqual(try folder.read("a.md").text, "y")
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: base.appendingPathComponent("recovery").path), [])
    }

    func testNeverOverwrites() throws {
        _ = try folder.write("a.md", text: "one", expected: nil)
        guard case .exists = try folder.write("a.md", text: "two", expected: nil) else { return XCTFail() }
        guard case .conflict(let text, _) = try folder.write("a.md", text: "two", expected: 5) else { return XCTFail() }
        XCTAssertEqual(text, "one")
        guard case .missing = try folder.write("b.md", text: "two", expected: 5) else { return XCTFail() }
    }

    func testStaysInsideTheFolder() {
        for p in ["../x.md", "a/../../x.md", "/etc/hosts", "a//b", "./a"] {
            XCTAssertThrowsError(try folder.url(p), p)
        }
    }

    func testMoveAndChangeOfCase() throws {
        _ = try folder.write("idea.md", text: "one", expected: nil)
        XCTAssertTrue(try folder.move("idea.md", to: "Idea.md"))
        XCTAssertEqual(try folder.scan().files.map(\.path), ["Idea.md"])
        _ = try folder.write("b.md", text: "two", expected: nil)
        XCTAssertFalse(try folder.move("b.md", to: "Idea.md"))
        XCTAssertTrue(try folder.move("b.md", to: "New/b.md"))
    }

    func testRecovery() throws {
        let dir = base.appendingPathComponent("recovery")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let json = try JSONSerialization.data(withJSONObject: ["root": folder.root.path, "path": "a.md", "text": "whole"])
        try json.write(to: dir.appendingPathComponent("x.json"))
        _ = try folder.write("a.md", text: "who", expected: nil)
        folder.recover()
        XCTAssertEqual(try folder.read("a (recovered).md").text, "whole")
        XCTAssertEqual(try folder.read("a.md").text, "who")
    }

    func testService() {
        let s = { NotesFolder.service(for: $0, home: "/Users/me") }
        XCTAssertEqual(s("/Users/me/Library/CloudStorage/GoogleDrive-me@x.com/My Drive/Notes"), "Google Drive")
        XCTAssertEqual(s("/Users/me/My Drive/Notes"), "Google Drive")
        XCTAssertEqual(s("/Users/me/Library/Mobile Documents/com~apple~CloudDocs/Notes"), "iCloud Drive")
        XCTAssertEqual(s("/Users/me/Library/CloudStorage/Dropbox/Notes"), "Dropbox")
        XCTAssertEqual(s("/Users/me/Library/CloudStorage/OneDrive-Personal/Notes"), "OneDrive")
        XCTAssertEqual(s("/Users/me/Library/CloudStorage/Box-Box/Notes"), "Box")
        XCTAssertEqual(s("/Users/me/Documents/Notes"), "")
    }
}
