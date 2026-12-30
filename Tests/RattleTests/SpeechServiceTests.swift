import XCTest
@testable import Rattle

final class SpeechServiceTests: XCTestCase {
    private let wav = Data("RIFFfake".utf8)

    private func body(_ r: URLRequest) -> String { String(decoding: r.httpBody ?? Data(), as: UTF8.self) }
    private func json(_ r: URLRequest) throws -> [String: Any] {
        try XCTUnwrap(JSONSerialization.jsonObject(with: XCTUnwrap(r.httpBody)) as? [String: Any])
    }
    private func message(_ work: () throws -> Void) -> String {
        do { try work(); return "" } catch { return error.localizedDescription }
    }

    // MARK: Settings

    func testDefaultsAndOldSettingsFiles() throws {
        let old = try JSONDecoder().decode(Settings.self, from: Data(#"{"speechEngine":"cloud","groqKey":"k"}"#.utf8))
        XCTAssertEqual(old.cloudSpeech, CloudSpeech(key: "k", model: "whisper-large-v3-turbo"))
        XCTAssertEqual(old.speechService, .gemini)
        XCTAssertNil(Settings().cloudSpeech)
    }

    func testRoundTripAndUnknownServiceKeepsTheRest() throws {
        var s = Settings()
        s.speechEngine = .api; s.speechService = .mistral
        s.speechKeys = ["mistral": "m"]; s.speechModels = ["mistral": "x"]; s.speechURL = "https://a.b/v1"
        XCTAssertEqual(try JSONDecoder().decode(Settings.self, from: JSONEncoder().encode(s)), s)
        // A service from a newer Rattle must not make the whole settings file unreadable.
        let odd = try JSONDecoder().decode(Settings.self, from: Data(#"{"speechService":"later","userName":"Ana"}"#.utf8))
        XCTAssertEqual(odd.userName, "Ana"); XCTAssertEqual(odd.speechService, .gemini)
    }

    func testEachServiceKeepsItsOwnKeyAndModel() {
        var s = Settings()
        s.speechEngine = .api; s.speechService = .openai
        s.speechKeys = ["openai": " o ", "gemini": "g"]
        XCTAssertEqual(s.cloudSpeech, CloudSpeech(service: .openai, key: "o", model: "gpt-transcribe"))
        s.speechService = .gemini
        XCTAssertEqual(s.cloudSpeech, CloudSpeech(service: .gemini, key: "g", model: "gemini-transcribe-1"))
    }

    func testReusesTheAIKeyOnlyForTheSameService() {
        var s = Settings()
        s.llmBaseURL = "https://generativelanguage.googleapis.com/v1beta/openai"; s.llmKey = "ai"
        XCTAssertEqual(s.speechKey(.gemini), "ai")
        XCTAssertEqual(s.speechKey(.openai), "")
        XCTAssertEqual(s.speechKey(.custom), "")
        s.speechKeys = ["gemini": "own"]
        XCTAssertEqual(s.speechKey(.gemini), "own")
        // A look-alike address must not receive or lend a key.
        s.speechKeys = [:]; s.llmBaseURL = "https://generativelanguage.googleapis.com.evil.test/v1"
        XCTAssertEqual(s.speechKey(.gemini), "")
    }

    func testReady() {
        var s = Settings(); s.speechEngine = .api
        XCTAssertFalse(s.cloudSpeechReady)
        s.speechKeys = ["gemini": "g"]; XCTAssertTrue(s.cloudSpeechReady)
        s.speechService = .custom; XCTAssertFalse(s.cloudSpeechReady)
        s.speechURL = "http://localhost:8000/v1"; XCTAssertFalse(s.cloudSpeechReady)
        s.speechModels = ["custom": "whisper"]; XCTAssertTrue(s.cloudSpeechReady, "a server of your own may need no key")
    }

    func testMeetingsCanUseAServiceOnTheirOwn() {
        var s = Settings()
        s.speechKeys = ["openrouter": "r"]
        s.meetingSpeechModel = "api:openrouter/deepgram/nova-3"
        XCTAssertEqual(s.meetingSpeech.cloud, CloudSpeech(service: .openrouter, key: "r", model: "deepgram/nova-3"))
        XCTAssertNil(s.cloudSpeech, "dictation stays local")
        s.meetingSpeechModel = "api:gone/x"
        XCTAssertNil(s.meetingSpeech.cloud, "an unknown service follows dictation")
        s.meetingSpeechModel = ""; s.speechEngine = .api; s.speechKeys["gemini"] = "g"
        XCTAssertEqual(s.meetingSpeech.cloud?.service, .gemini)
    }

    func testTitlesDontRepeatTheService() {
        XCTAssertEqual(CloudSpeech(service: .gemini, key: "", model: "gemini-transcribe-1").title, "Gemini Transcribe 1")
        XCTAssertEqual(CloudSpeech(service: .openai, key: "", model: "gpt-transcribe").title, "OpenAI · GPT Transcribe")
    }

    // MARK: Requests

    func testGroqRequestIsUnchanged() throws {
        let r = try CloudSpeech(key: "k", model: "whisper-large-v3").request(wav: wav, language: "en", vocabulary: ["Rattle", "Kalaa"])
        XCTAssertEqual(r.url?.absoluteString, "https://api.groq.com/openai/v1/audio/transcriptions")
        XCTAssertEqual(r.value(forHTTPHeaderField: "Authorization"), "Bearer k")
        let b = body(r)
        for part in ["name=\"model\"\r\n\r\nwhisper-large-v3\r\n", "name=\"language\"\r\n\r\nen\r\n", "name=\"prompt\"\r\n\r\nRattle, Kalaa.\r\n",
                     "name=\"temperature\"\r\n\r\n0\r\n", "name=\"response_format\"\r\n\r\njson\r\n", "filename=\"audio.wav\"", "RIFFfake"] {
            XCTAssertTrue(b.contains(part), part)
        }
    }

    func testGeminiTranscribeSendsAudioAndIsNotStored() throws {
        let r = try CloudSpeech(service: .gemini, key: "g", model: "gemini-transcribe-1").request(wav: wav, language: "hi", vocabulary: ["Kalaa"])
        XCTAssertEqual(r.url?.absoluteString, "https://generativelanguage.googleapis.com/v1beta/interactions")
        XCTAssertEqual(r.value(forHTTPHeaderField: "x-goog-api-key"), "g")
        XCTAssertNil(r.value(forHTTPHeaderField: "Authorization"))
        let j = try json(r)
        XCTAssertEqual(j["store"] as? Bool, false)
        let input = try XCTUnwrap((j["input"] as? [[String: String]])?.first)
        XCTAssertEqual(input, ["type": "audio", "mime_type": "audio/wav", "data": wav.base64EncodedString()])
        let c = try XCTUnwrap((j["generation_config"] as? [String: Any])?["transcription_config"] as? [String: Any])
        XCTAssertEqual(c["language_codes"] as? [String], ["hi-IN"])
        XCTAssertEqual(c["custom_vocabulary"] as? [String], ["Kalaa"])
        let auto = try json(CloudSpeech(service: .gemini, key: "g", model: "gemini-transcribe-1").request(wav: wav, language: "auto", vocabulary: []))
        XCTAssertNil(auto["generation_config"])
    }

    func testOtherGeminiModelsAreToldToOnlyTranscribe() throws {
        let r = try CloudSpeech(service: .gemini, key: "g", model: "gemini-helium").request(wav: wav, language: "en", vocabulary: ["Kalaa"])
        XCTAssertEqual(r.url?.absoluteString, "https://generativelanguage.googleapis.com/v1beta/models/gemini-helium:generateContent")
        let b = body(r)
        for words in ["word for word", "Never answer", "summarize", "Kalaa", "English"] { XCTAssertTrue(b.contains(words), words) }
    }

    func testOpenAIRequest() throws {
        let b = body(try CloudSpeech(service: .openai, key: "o", model: "gpt-transcribe").request(wav: wav, language: "en", vocabulary: ["Kalaa", "a<b", "two\nlines"]))
        XCTAssertTrue(b.contains("name=\"languages[]\"\r\n\r\nen\r\n"))
        XCTAssertTrue(b.contains("name=\"keywords[]\"\r\n\r\nKalaa\r\n"))
        // OpenAI refuses the whole request over one bad keyword.
        XCTAssertFalse(b.contains("a<b")); XCTAssertFalse(b.contains("two\nlines"))
        XCTAssertFalse(b.contains("name=\"language\"")); XCTAssertFalse(b.contains("temperature"))
    }

    func testMistralRequest() throws {
        let r = try CloudSpeech(service: .mistral, key: "m", model: "voxtral-mini-transcribe-3").request(wav: wav, language: "auto", vocabulary: ["Kalaa"])
        XCTAssertEqual(r.url?.absoluteString, "https://api.mistral.ai/v1/audio/transcriptions")
        XCTAssertTrue(body(r).contains("name=\"context_bias\"\r\n\r\nKalaa\r\n"))
        XCTAssertFalse(body(r).contains("name=\"language\"")); XCTAssertFalse(body(r).contains("name=\"prompt\""))
    }

    func testCustomServer() throws {
        func url(_ u: String) throws -> String? {
            try CloudSpeech(service: .custom, key: "", model: "w", baseURL: u).request(wav: wav, language: "en", vocabulary: []).url?.absoluteString
        }
        for u in ["https://a.b/v1", "https://a.b/v1/", " https://a.b/v1/audio/transcriptions "] {
            XCTAssertEqual(try url(u), "https://a.b/v1/audio/transcriptions", u)
        }
        XCTAssertNil(try CloudSpeech(service: .custom, key: "", model: "w", baseURL: "https://a.b/v1").request(wav: wav, language: "en", vocabulary: []).value(forHTTPHeaderField: "Authorization"))
        for bad in ["", "nonsense", "file:///etc/hosts"] { XCTAssertThrowsError(try url(bad), bad) }
        XCTAssertTrue(message { _ = try url("https://api.anthropic.com/v1") }.contains("Claude"))
    }

    func testMissingKeyOrModelSaysWhereToFixIt() {
        XCTAssertTrue(message { _ = try CloudSpeech(service: .gemini, key: "", model: "m").request(wav: wav, language: "en", vocabulary: []) }.contains("Gemini API key in Settings → Model"))
        XCTAssertTrue(message { _ = try CloudSpeech(service: .custom, key: "", model: "", baseURL: "https://a.b").request(wav: wav, language: "en", vocabulary: []) }.contains("model"))
    }

    // MARK: Answers

    func testReadsEachAnswer() throws {
        let openai = CloudSpeech(service: .openai, key: "o", model: "gpt-transcribe")
        XCTAssertEqual(try openai.text(from: Data(#"{"text":" Hello. "}"#.utf8), status: 200), " Hello. ")
        let t = CloudSpeech(service: .gemini, key: "g", model: "gemini-transcribe-1")
        let steps = #"{"steps":[{"type":"thought","content":[{"type":"text","text":"hmm"}]},{"type":"model_output","content":[{"type":"text","text":"नमस्ते "},{"type":"text","text":"Yash"}]}]}"#
        XCTAssertEqual(try t.text(from: Data(steps.utf8), status: 200), "नमस्ते Yash")
        XCTAssertEqual(try t.text(from: Data(#"{"steps":[]}"#.utf8), status: 200), "", "silence is not an error")
        let g = CloudSpeech(service: .gemini, key: "g", model: "gemini-helium")
        XCTAssertEqual(try g.text(from: Data(#"{"candidates":[{"finishReason":"STOP","content":{"parts":[{"text":"x","thought":true},{"text":"Hi"}]}}]}"#.utf8), status: 200), "Hi")
        XCTAssertThrowsError(try g.text(from: Data(#"{"candidates":[{"finishReason":"MAX_TOKENS"}]}"#.utf8), status: 200), "a lost dictation must say so")
    }

    func testReadsEachError() {
        func said(_ s: SpeechService, _ body: String, _ status: Int) -> String {
            message { _ = try CloudSpeech(service: s, key: "k", model: "gemini-transcribe-1").text(from: Data(body.utf8), status: status) }
        }
        XCTAssertEqual(said(.openai, "{}", 401), "OpenAI rejected the API key. Check it in Settings → Model.")
        XCTAssertEqual(said(.gemini, #"[{"error":{"message":"Bad audio"}}]"#, 400), "Gemini: Bad audio")
        XCTAssertEqual(said(.mistral, #"{"message":"No credit"}"#, 402), "Mistral: No credit")
        XCTAssertEqual(said(.mistral, #"{"detail":"Bad file"}"#, 422), "Mistral: Bad file")
        XCTAssertEqual(said(.openrouter, "<html>", 502), "OpenRouter returned an unexpected response (502).")
        XCTAssertEqual(said(.groq, "{}", 200), "Groq returned an unexpected response (200).")
    }
}
