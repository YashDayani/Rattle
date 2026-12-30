import XCTest
@testable import Rattle

final class ModelDeletionTests: XCTestCase {
    private func tempDir() throws -> URL {
        let d = FileManager.default.temporaryDirectory.appendingPathComponent("rattle-models-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: d) }
        return d
    }

    private func settings(_ engine: SpeechEngine, _ model: String, meetings: String = "") -> Settings {
        var s = Settings()
        s.speechEngine = engine; s.model = model; s.meetingSpeechModel = meetings
        return s
    }

    func testModelsInUseAreProtected() {
        XCTAssertEqual(settings(.local, "small.en").localModelsInUse, ["small.en"])
        XCTAssertEqual(settings(.local, "small.en", meetings: "local:large-v3").localModelsInUse, ["small.en", "large-v3"])
        XCTAssertEqual(settings(.local, "small.en", meetings: "cloud:whisper-large-v3").localModelsInUse, ["small.en"])
        XCTAssertEqual(settings(.cloud, "small.en").localModelsInUse, [])
        XCTAssertEqual(settings(.cloud, "small.en", meetings: "local:large-v3").localModelsInUse, ["large-v3"])
    }

    func testDeletingAWhisperModelRemovesOnlyItsFile() throws {
        let d = try tempDir()
        let gone = d.appendingPathComponent("ggml-large-v3.bin"), kept = d.appendingPathComponent("ggml-large-v3-turbo.bin")
        try Data(count: 5000).write(to: gone); try Data(count: 10).write(to: kept)
        XCTAssertEqual(ModelStore.size(of: gone), 5000)
        try ModelStore.delete(at: gone)
        XCTAssertFalse(FileManager.default.fileExists(atPath: gone.path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: kept.path))
    }

    func testParakeetFolderIsCountedAndRemovedWhole() throws {
        let folder = try tempDir().appendingPathComponent("parakeet-v2")
        let inner = folder.appendingPathComponent("Encoder.mlmodelc")
        try FileManager.default.createDirectory(at: inner, withIntermediateDirectories: true)
        try Data(count: 300).write(to: inner.appendingPathComponent("weights")); try Data(count: 20).write(to: folder.appendingPathComponent("config.json"))
        XCTAssertEqual(ModelStore.size(of: folder), 320)
        try ModelStore.delete(at: folder)
        XCTAssertFalse(FileManager.default.fileExists(atPath: folder.path))
    }

    /// Every model must map to a place of its own, so deleting one never takes another with it.
    func testEachModelIsStoredSeparately() {
        let paths = WhisperModel.all.map(\.storedAt.path)
        XCTAssertEqual(Set(paths).count, WhisperModel.all.count)
        for a in paths { for b in paths where a != b { XCTAssertFalse(b.hasPrefix(a + "/"), "\(b) is inside \(a)") } }
    }
}
