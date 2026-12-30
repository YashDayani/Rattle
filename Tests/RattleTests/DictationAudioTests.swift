import XCTest
@testable import Rattle

@MainActor final class DictationAudioTests: XCTestCase {
    private var dir: URL!
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    override func setUp() async throws { dir = FileManager.default.temporaryDirectory.appendingPathComponent("rattle-audio-\(UUID().uuidString)") }
    override func tearDown() async throws { try? FileManager.default.removeItem(at: dir) }

    /// A saved clip that is `days` old.
    @discardableResult private func clip(_ days: Double) throws -> UUID {
        let id = UUID(), u = dir.appendingPathComponent("\(id.uuidString).m4a")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try Data(count: 10).write(to: u)
        try FileManager.default.setAttributes([.modificationDate: now.addingTimeInterval(-days * 86_400)], ofItemAtPath: u.path)
        return id
    }

    func testSavedAudioReadsBackAsTheSameSound() async throws {
        let audio = DictationAudio(dir: dir), id = UUID()
        let tone = (0..<32_000).map { Float(sin(Double($0) * 2 * .pi * 440 / 16_000)) * 0.5 }
        let saved = await audio.save(tone, for: id)
        XCTAssertTrue(saved); XCTAssertTrue(audio.ids.contains(id))
        let back = try DictationAudio.read(audio.url(id))
        XCTAssertEqual(Double(back.count), 32_000, accuracy: 3_000)
        let loud = back[8_000..<24_000].reduce(Float(0)) { $0 + $1 * $1 } / 16_000
        XCTAssertEqual(loud.squareRoot(), 0.354, accuracy: 0.05, "same loudness as what was recorded")
        XCTAssertEqual(DictationAudio(dir: dir).ids, [id], "found again at the next launch")
    }

    func testKeepsOnlyWhatTheSettingSays() throws {
        let fresh = try clip(1), week = try clip(8), old = try clip(40)
        let audio = DictationAudio(dir: dir)
        audio.prune(.all, now: now); XCTAssertEqual(audio.ids, [fresh, week, old])
        // Off stops saving. It must never delete by itself: a settings file that can't be read falls back to Off.
        audio.prune(.off, now: now); XCTAssertEqual(audio.ids, [fresh, week, old])
        audio.prune(.month, now: now); XCTAssertEqual(audio.ids, [fresh, week])
        audio.prune(.week, now: now); XCTAssertEqual(audio.ids, [fresh])
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: dir.path), ["\(fresh.uuidString).m4a"])
    }

    func testCleanupListsAndOtherFilesAreLeftAlone() throws {
        try clip(1); try clip(5); try clip(8); try clip(40)
        try Data(count: 5).write(to: dir.appendingPathComponent("notes.txt")); try Data(count: 5).write(to: dir.appendingPathComponent("song.m4a"))
        let audio = DictationAudio(dir: dir)
        func count(_ c: DictationCleanup) -> Int { audio.files(olderThan: c.keepDays, now: now).count }
        XCTAssertEqual([count(.all), count(.month), count(.week), count(.threeDays)], [4, 1, 2, 3])
        XCTAssertEqual(audio.delete(audio.files(olderThan: nil, now: now)), 0)
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: dir.path).sorted(), ["notes.txt", "song.m4a"])
        XCTAssertTrue(audio.ids.isEmpty)
    }

    func testTheSettingIsOffUntilChosen() throws {
        XCTAssertEqual(Settings().dictationAudio, .off)
        XCTAssertEqual(try JSONDecoder().decode(Settings.self, from: Data("{}".utf8)).dictationAudio, .off)
        var s = Settings(); s.dictationAudio = .month
        XCTAssertEqual(try JSONDecoder().decode(Settings.self, from: JSONEncoder().encode(s)).dictationAudio, .month)
        XCTAssertEqual(try JSONDecoder().decode(Settings.self, from: Data(#"{"dictationAudio":"later","userName":"Ana"}"#.utf8)).userName, "Ana")
    }

    // MARK: Retry

    func testOnlyModelsThatCanRunAreOffered() {
        var s = Settings(); s.speechKeys = ["openai": "o"]
        let small = WhisperModel.all[0]
        XCTAssertEqual(s.speechChoices(installed: [small]).map(\.value), ["local:\(small.id)", "api:openai/gpt-transcribe"])
        s.groqKey = "g"
        XCTAssertTrue(s.speechChoices(installed: []).map(\.value).contains("cloud:whisper-large-v3"))
        for c in s.speechChoices(installed: [small]) {
            let picked = s.speech(for: c.value)
            XCTAssertEqual(c.value.hasPrefix("local:"), picked.cloud == nil, c.value)
        }
    }

    func testTheModelInUseIsNamedTheSameWayAsTheChoices() {
        var s = Settings()
        XCTAssertEqual(s.speechChoice, "local:\(s.model)")
        s.speechEngine = .cloud; XCTAssertEqual(s.speechChoice, "cloud:whisper-large-v3-turbo")
        s.speechEngine = .api; XCTAssertEqual(s.speechChoice, "api:gemini/gemini-transcribe-1")
        XCTAssertEqual(s.speech(for: s.speechChoice).cloud, s.cloudSpeech)
    }

    func testARetryChangesTheTextAndUndoBringsItBack() {
        let old = HistoryItem(date: now, raw: "helo", text: "Helo.", duration: 3, appName: "Slack", corrected: 1, dictFixes: 2, speech: "local:base.en")
        let new = DictationRetry.replacing(old, raw: "hello", text: "Hello.", corrected: 0, dictFixes: 0, speech: "cloud:x", now: now)
        XCTAssertEqual([new.raw, new.text, new.speech], ["hello", "Hello.", "cloud:x"])
        XCTAssertEqual(new.id, old.id); XCTAssertEqual(new.date, old.date)
        XCTAssertEqual(new.updatedAt, HistorySync.ms(now), "Chrome takes the newer text")
        let back = DictationRetry.replacing(new, raw: old.raw, text: old.text, corrected: old.corrected, dictFixes: old.dictFixes, speech: old.speech, now: now)
        XCTAssertEqual([back.raw, back.text, back.speech], ["helo", "Helo.", "local:base.en"])
        XCTAssertEqual(back.corrected, 1)
    }

    func testOlderHistoryStillReads() throws {
        let json = #"[{"id":"\#(UUID().uuidString)","date":"2026-12-01T10:00:00Z","raw":"a","text":"a","duration":1,"appName":"Mail"}]"#
        let items: [HistoryItem] = try StoreFiles.decode(Data(json.utf8))
        XCTAssertNil(items.first?.speech)
    }
}
