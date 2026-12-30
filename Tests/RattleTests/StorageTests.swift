import XCTest
@testable import Rattle

final class StorageTests: XCTestCase {
    private var root: URL!
    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("rattle-storage-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }
    override func tearDown() { try? FileManager.default.removeItem(at: root) }

    @discardableResult private func file(_ path: String, _ bytes: Int) throws -> URL {
        let u = root.appendingPathComponent(path)
        try FileManager.default.createDirectory(at: u.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(count: bytes).write(to: u)
        return u
    }

    /// Every byte in the data folder is counted once: nothing missing, nothing twice.
    func testEverythingIsCountedOnce() throws {
        let small = try file("Rattle/models/ggml-small.en.bin", 5000)
        try file("Parakeet/v2/weights", 3000)
        try file("Rattle/Recordings/a.m4a", 700); try file("Rattle/Recordings/b.m4a", 300)
        try file("Rattle/Recordings/x.inprogress.json", 11)
        try file("Rattle/Dictations/c.m4a", 70)
        try file("Rattle/history.json", 40); try file("Rattle/meetings.json", 60)
        try file("Rattle/meetings.json.bak", 25); try file("Rattle/models/leftover.part", 9); try file("Rattle/.hidden", 5)
        try file("Rattle.app/Contents/MacOS/Rattle", 800); try file("Caches/Cache.db", 90)

        let support = root.appendingPathComponent("Rattle")
        let u = Storage.measure(support: support, models: ["small.en": small, "parakeet-v2": root.appendingPathComponent("Parakeet/v2")],
                                app: root.appendingPathComponent("Rattle.app"), caches: [root.appendingPathComponent("Caches"), root.appendingPathComponent("missing")])
        XCTAssertEqual(u.models, ["small.en": 5000, "parakeet-v2": 3000])
        XCTAssertEqual(u.recordings, 1000); XCTAssertEqual(u.recordingCount, 2)
        XCTAssertEqual(u.dictations, 70); XCTAssertEqual(u.dictationCount, 1)
        XCTAssertEqual(u.data, 100); XCTAssertEqual(u.app, 800); XCTAssertEqual(u.caches, 90)
        XCTAssertEqual(u.other, 25 + 9 + 5 + 11)
        XCTAssertEqual(u.modelTotal, 8000)
        XCTAssertEqual(u.total, ModelStore.size(of: support) + 3000 + 800 + 90)
    }

    func testAnEmptyFolderIsZeroNotAnError() {
        let u = Storage.measure(support: root.appendingPathComponent("none"), models: [:], app: root.appendingPathComponent("none.app"), caches: [])
        XCTAssertEqual(u.total, 0)
    }

    /// A meeting being recorded keeps its file, and only recordings are ever offered for deletion.
    func testRecordingsInUseAndOtherFilesAreKept() throws {
        let live = UUID()
        let old = try file("Recordings/\(UUID().uuidString).m4a", 10)
        try file("Recordings/\(live.uuidString).m4a", 10); try file("Recordings/\(live.uuidString).inprogress.json", 10)
        let dir = root.appendingPathComponent("Recordings")
        XCTAssertEqual(Storage.recordings(in: dir, keeping: [live]).map(\.lastPathComponent), [old.lastPathComponent])
        XCTAssertEqual(Storage.recordings(in: dir).count, 2)
    }

    /// An icon missing from Lucide.swift silently falls back to Apple's thinner symbol, which looks out of place.
    @MainActor func testEverySettingsIconComesFromTheSameSet() {
        for t in SettingsTab.allCases { XCTAssertNotNil(Lucide.image(t.icon), "\(t.rawValue) uses \(t.icon), which has no Lucide drawing") }
    }
}
