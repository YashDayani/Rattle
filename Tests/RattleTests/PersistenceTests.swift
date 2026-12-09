import XCTest
@testable import Rattle

final class PersistenceTests: XCTestCase {
    private var dir: URL!

    override func setUpWithError() throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("RattlePersistence-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }
    override func tearDownWithError() throws { try? FileManager.default.removeItem(at: dir) }

    // MARK: Reading

    func testMissingFileReadsAsNil() throws {
        let notes: [Note]? = try StoreFiles.read("notes", in: dir)
        XCTAssertNil(notes)
    }

    func testRecordMissingAFieldStillLoads() throws {
        // A note written before `pinned` and `updated` existed.
        let json = #"[{"id":"\#(UUID().uuidString)","text":"hello","created":"2026-01-02T03:04:05Z"}]"#
        try Data(json.utf8).write(to: StoreFiles.url("notes", in: dir))
        let notes: [Note] = try XCTUnwrap(try StoreFiles.read("notes", in: dir))
        XCTAssertEqual(notes.count, 1)
        XCTAssertEqual(notes[0].text, "hello")
        XCTAssertFalse(notes[0].pinned)
    }

    func testGarbageThrowsAndBackupKeepsTheBytes() throws {
        let garbage = Data("{ not json".utf8)
        try garbage.write(to: StoreFiles.url("notes", in: dir))
        XCTAssertThrowsError(try StoreFiles.read("notes", in: dir) as [Note]?)
        let copy = try XCTUnwrap(StoreFiles.backUp("notes", in: dir))
        XCTAssertEqual(try Data(contentsOf: copy), garbage)
    }

    // MARK: Merging

    private func note(_ text: String, id: UUID = UUID()) -> Note { Note(id: id, text: text) }

    func testMergeKeepsAnEditFromEachSide() {
        let a = note("a"), b = note("b")
        let mine = [Note(id: a.id, text: "a edited here"), b]
        let theirs = [a, Note(id: b.id, text: "b edited there")]
        let out = StoreFiles.merge(base: [a, b], mine: mine, theirs: theirs)
        XCTAssertEqual(out.map(\.text), ["a edited here", "b edited there"])
    }

    func testMergeKeepsRecordsAddedOnBothSides() {
        let a = note("a")
        let mineNew = note("mine"), theirNew = note("theirs")
        let out = StoreFiles.merge(base: [a], mine: [mineNew, a], theirs: [theirNew, a])
        XCTAssertEqual(Set(out.map(\.text)), ["mine", "theirs", "a"])
        XCTAssertEqual(out.count, 3)
    }

    func testMergeAppliesTheirDelete() {
        let a = note("a"), b = note("b")
        let out = StoreFiles.merge(base: [a, b], mine: [a, b], theirs: [a])
        XCTAssertEqual(out.map(\.text), ["a"])
    }

    func testMergeAppliesMyDeleteUnlessTheyEditedIt() {
        let a = note("a"), b = note("b")
        XCTAssertEqual(StoreFiles.merge(base: [a, b], mine: [a], theirs: [a, b]).map(\.text), ["a"])
        let edited = Note(id: b.id, text: "b edited there")
        XCTAssertEqual(StoreFiles.merge(base: [a, b], mine: [a], theirs: [a, edited]).map(\.text), ["a", "b edited there"])
    }

    func testMergeOnSameRecordPrefersMine() {
        let a = note("a")
        let out = StoreFiles.merge(base: [a], mine: [Note(id: a.id, text: "mine")], theirs: [Note(id: a.id, text: "theirs")])
        XCTAssertEqual(out.map(\.text), ["mine"])
    }
}
