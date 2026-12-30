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
}
