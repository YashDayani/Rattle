import XCTest
@testable import Rattle

final class WhisperServerTests: XCTestCase {
    private func fields(seconds: Double, prompt: String = "Feedspace, pycaps") -> [String: String] {
        Dictionary(uniqueKeysWithValues: WhisperServer.fields(sampleCount: Int(seconds * 16_000), language: "en", prompt: prompt))
    }

    /// With timestamps on, whisper.cpp can answer "," or ".com," to the dictionary prompt and skip the whole recording.
    func testRecordingInOneWindowTurnsTimestampsOff() {
        XCTAssertEqual(fields(seconds: 2)["no_timestamps"], "true")
        XCTAssertEqual(fields(seconds: 29.5)["no_timestamps"], "true")
        XCTAssertEqual(fields(seconds: 30)["no_timestamps"], "true")
    }

    /// Past 30 seconds the timestamps decide where the next window starts; without them words are lost at the seams.
    func testLongerRecordingKeepsTimestamps() {
        XCTAssertNil(fields(seconds: 30.1)["no_timestamps"])
        XCTAssertNil(fields(seconds: 90)["no_timestamps"])
    }

    func testDictionaryStillSentAsPrompt() {
        XCTAssertEqual(fields(seconds: 5)["prompt"], "Feedspace, pycaps")
        XCTAssertNil(fields(seconds: 5, prompt: "")["prompt"])
        XCTAssertEqual(fields(seconds: 5)["language"], "en")
    }

    /// A bare list invites Whisper to carry on with it, which garbles or drops the start of the dictation.
    func testDictionaryPromptIsAFinishedSentence() {
        XCTAssertEqual(Transcriber.prompt(["Feedspace", "pycaps"]), "Feedspace, pycaps.")
        XCTAssertEqual(Transcriber.prompt(["TechUp", "Acme Inc."]), "TechUp, Acme Inc.")
        XCTAssertEqual(Transcriber.prompt([]), "")
    }

    private func cleaned(_ raw: String) -> String {
        var settings = Settings()
        settings.cleanup = .light
        return TextProcessor.process(raw: raw, settings: settings, dictionary: [], snippets: [], category: .other)
    }

    func testStrayStartFromThePromptIsRemoved() {
        XCTAssertEqual(cleaned(", all the rules are followed.\n"), "All the rules are followed.")
        XCTAssertEqual(cleaned(".com, also add the icons.\n"), "Also add the icons.")
        XCTAssertEqual(cleaned(". We need a new tool.\n"), "We need a new tool.")
        XCTAssertEqual(cleaned(",\n also use the margin.\n"), "Also use the margin.")
    }

    /// Speech Whisper really heard starts with a space, and a file name keeps its dot.
    func testRealStartsAreKept() {
        XCTAssertEqual(cleaned(" , and one more thing."), ", And one more thing.")
        XCTAssertEqual(cleaned(".env goes in the root."), ".Env goes in the root.")
        XCTAssertEqual(cleaned("... and then it stopped."), "... And then it stopped.")
    }
}
