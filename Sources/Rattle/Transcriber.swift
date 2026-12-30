import Foundation
import FluidAudio

struct WhisperModel: Identifiable, Hashable {
    let id: String       // e.g. base.en
    let title: String
    let size: String
    let multilingual: Bool
    var blurb: String = ""
    /// Set for NVIDIA Parakeet models, which run on the Neural Engine through FluidAudio instead of whisper.cpp.
    var parakeet: AsrModelVersion? = nil
    var fileName: String { "ggml-\(id).bin" }
    var remote: URL { URL(string: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/\(fileName)")! }
    var localURL: URL { ModelStore.dir.appendingPathComponent(fileName) }
    /// Everything this model keeps on disk: one file for Whisper, one folder for Parakeet.
    var storedAt: URL { parakeet.map { AsrModels.defaultCacheDirectory(for: $0) } ?? localURL }
    var family: String { parakeet != nil ? "Parakeet" : "Whisper" }
    var installed: Bool {
        if let v = parakeet { return AsrModels.modelsExist(at: AsrModels.defaultCacheDirectory(for: v), version: v) }
        return FileManager.default.fileExists(atPath: localURL.path)
    }

    static let all: [WhisperModel] = [
        .init(id: "base.en", title: "Base (English)", size: "142 MB", multilingual: false, blurb: "English · fast"),
        .init(id: "small.en", title: "Small (English)", size: "466 MB", multilingual: false, blurb: "English · balanced"),
        .init(id: "base", title: "Base (Multilingual)", size: "142 MB", multilingual: true, blurb: "Multilingual · fast"),
        .init(id: "small", title: "Small (Multilingual)", size: "466 MB", multilingual: true, blurb: "Multilingual · balanced"),
        .init(id: "medium", title: "Medium", size: "1.5 GB", multilingual: true, blurb: "Multilingual · accurate, slower"),
        .init(id: "large-v3-turbo-q5_0", title: "Large v3 Turbo, compact", size: "574 MB", multilingual: true, blurb: "Multilingual · near-top accuracy, small download"),
        .init(id: "large-v3-turbo", title: "Large v3 Turbo", size: "1.6 GB", multilingual: true, blurb: "Multilingual · very accurate and fast"),
        .init(id: "large-v3", title: "Large v3", size: "3.1 GB", multilingual: true, blurb: "Multilingual · most accurate, slowest"),
        .init(id: "parakeet-v2", title: "Parakeet v2", size: "~480 MB", multilingual: false, blurb: "English · fastest, runs on the Neural Engine", parakeet: .v2),
        .init(id: "parakeet-v3", title: "Parakeet v3", size: "~480 MB", multilingual: true, blurb: "25 European languages · runs on the Neural Engine", parakeet: .v3),
    ]
}

enum ModelStore {
    static let dir: URL = {
        let d = AppStore.supportDir.appendingPathComponent("models")
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }()

    /// Bytes used by a model's file or folder.
    static func size(of url: URL) -> Int64 {
        let keys: Set<URLResourceKey> = [.isRegularFileKey, .fileSizeKey]
        let inside = FileManager.default.enumerator(at: url, includingPropertiesForKeys: Array(keys))?.compactMap { $0 as? URL } ?? []
        return ([url] + inside).reduce(0) { sum, file in
            guard let v = try? file.resourceValues(forKeys: keys), v.isRegularFile == true else { return sum }
            return sum + Int64(v.fileSize ?? 0)
        }
    }

    /// Removed for good, not moved to the Trash: the point is to free the space, and it can be downloaded again.
    static func delete(at url: URL) throws { try FileManager.default.removeItem(at: url) }
}

@MainActor
final class ModelDownloader: NSObject, ObservableObject, URLSessionDownloadDelegate {
    static let shared = ModelDownloader()
    @Published var progress: [String: Double] = [:]
    @Published var error: String?
    private var session: URLSession!
    private var active: [Int: WhisperModel] = [:]

    override init() {
        super.init()
        session = URLSession(configuration: .default, delegate: self, delegateQueue: .main)
    }

    func download(_ m: WhisperModel) {
        guard progress[m.id] == nil, !m.installed else { return }
        error = nil
        progress[m.id] = 0
        if let v = m.parakeet {
            Task {
                do { try await AsrModels.download(version: v) } catch { self.error = error.localizedDescription }
                progress[m.id] = nil
                objectWillChange.send()
            }
            return
        }
        let t = session.downloadTask(with: m.remote)
        active[t.taskIdentifier] = m
        t.resume()
    }

    /// Deletes a downloaded model, unless dictation or meetings still use it.
    @discardableResult
    func delete(_ m: WhisperModel) -> Task<Void, Never>? {
        guard progress[m.id] == nil, m.installed, !AppStore.shared.settings.localModelsInUse.contains(m.id) else { return nil }
        error = nil
        return Task {
            if let v = m.parakeet { await ParakeetEngine.shared.unload(v) }
            do { try ModelStore.delete(at: m.storedAt) } catch { self.error = "Couldn't delete \(m.title): \(error.localizedDescription)" }
            objectWillChange.send()
        }
    }

    nonisolated func urlSession(_ s: URLSession, downloadTask t: URLSessionDownloadTask, didWriteData _: Int64, totalBytesWritten w: Int64, totalBytesExpectedToWrite e: Int64) {
        guard e > 0 else { return }
        let id = t.taskIdentifier
        MainActor.assumeIsolated { if let m = active[id] { progress[m.id] = Double(w) / Double(e) } }
    }

    nonisolated func urlSession(_ s: URLSession, downloadTask t: URLSessionDownloadTask, didFinishDownloadingTo loc: URL) {
        let id = t.taskIdentifier
        MainActor.assumeIsolated {
            guard let m = active[id] else { return }
            try? FileManager.default.removeItem(at: m.localURL)
            do { try FileManager.default.moveItem(at: loc, to: m.localURL) } catch { self.error = error.localizedDescription }
        }
    }

    nonisolated func urlSession(_ s: URLSession, task t: URLSessionTask, didCompleteWithError err: Error?) {
        let id = t.taskIdentifier
        MainActor.assumeIsolated {
            if let m = active[id] {
                progress[m.id] = nil
                active[id] = nil
                if let err { error = err.localizedDescription }
                objectWillChange.send()
            }
        }
    }
}


/// Keeps one whisper.cpp server running so the model stays loaded between dictations.
final class WhisperServer {
    static let shared = WhisperServer()
    private var process: Process?
    private var modelPath: String?
    private let port = 18765
    private var reaped = false

    var serverPath: String? {
        let bundled = Bundle.main.resourcePath.map { $0 + "/whisper-server" }
        return ([bundled].compactMap { $0 } + ["/opt/homebrew/bin/whisper-server", "/usr/local/bin/whisper-server"])
            .first { FileManager.default.isExecutableFile(atPath: $0) }
    }

    /// Kills whisper-servers left behind by a previous Rattle that was force-quit.
    func reapStale() {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/usr/bin/pkill")
        p.arguments = ["-f", "whisper-server.*--port \(port)"]
        try? p.run(); p.waitUntilExit()
    }

    func ensure(model: WhisperModel) {
        if model.parakeet != nil { stop(); return }
        guard model.installed, let exe = serverPath else { return }
        if let p = process, p.isRunning, modelPath == model.localURL.path { return }
        stop()
        if !reaped { reapStale(); reaped = true; Thread.sleep(forTimeInterval: 0.3) }
        let p = Process()
        p.executableURL = URL(fileURLWithPath: exe)
        p.arguments = ["-m", model.localURL.path, "--host", "127.0.0.1", "--port", "\(port)", "-t", "6"]
        p.standardOutput = FileHandle.nullDevice
        p.standardError = FileHandle.nullDevice
        do { try p.run(); process = p; modelPath = model.localURL.path } catch { process = nil }
    }

    func stop() {
        if let p = process, p.isRunning { p.terminate() }
        process = nil; modelPath = nil
    }

    /// Whisper hears audio in 30-second windows (16 kHz samples).
    private static let windowSamples = 30 * 16_000

    /// With timestamps on, Whisper sometimes just continues the dictionary prompt ("," or ".com,"), stamps the end
    /// time, and whisper.cpp then skips the whole window, losing the dictation. Audio that fits one window doesn't
    /// need timestamps. Longer audio does: they decide where the next window starts.
    static func fields(sampleCount: Int, language: String, prompt: String) -> [(String, String)] {
        var out = [("response_format", "json"), ("temperature", "0.0"), ("language", language)]
        if sampleCount <= windowSamples { out.append(("no_timestamps", "true")) }
        if !prompt.isEmpty { out.append(("prompt", prompt)) }
        return out
    }

    func transcribe(samples: [Float], language: String, prompt: String) async throws -> String {
        let wav = AudioRecorder.wav(from: samples)
        let boundary = "rattle-\(UUID().uuidString)"
        var body = Data()
        func field(_ name: String, _ value: String) {
            body.append("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"\r\n\r\n\(value)\r\n".data(using: .utf8)!)
        }
        body.append("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.wav\"\r\nContent-Type: audio/wav\r\n\r\n".data(using: .utf8)!)
        body.append(wav); body.append("\r\n".data(using: .utf8)!)
        for (name, value) in Self.fields(sampleCount: samples.count, language: language, prompt: prompt) { field(name, value) }
        body.append("--\(boundary)--\r\n".data(using: .utf8)!)

        var req = URLRequest(url: URL(string: "http://127.0.0.1:\(port)/inference")!)
        req.httpMethod = "POST"
        req.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = 60
        // The server needs a moment to load the model right after launch.
        var lastError: Error = URLError(.cannotConnectToHost)
        for _ in 0..<40 {
            do {
                let (data, resp) = try await URLSession.shared.upload(for: req, from: body)
                guard (resp as? HTTPURLResponse)?.statusCode == 200,
                      let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let text = json["text"] as? String else { throw URLError(.badServerResponse) }
                return text
            } catch let e as URLError where e.code == .cannotConnectToHost || e.code == .networkConnectionLost {
                lastError = e
                try await Task.sleep(nanoseconds: 250_000_000)
            }
        }
        throw lastError
    }
}

/// Groq's hosted Whisper, reached through its OpenAI-compatible transcription endpoint.
struct CloudSpeech: Equatable {
    let key: String
    let model: String

    static let models: [(id: String, title: String)] = [
        ("whisper-large-v3-turbo", "Whisper Large v3 Turbo"),
        ("whisper-large-v3", "Whisper Large v3"),
    ]

    func transcribe(wav: Data, language: String, prompt: String) async throws -> String {
        guard !key.isEmpty else { throw Transcriber.Failure.failed("Add your Groq API key in Settings → Model.") }
        let boundary = "rattle-\(UUID().uuidString)"
        var body = Data()
        func field(_ name: String, _ value: String) {
            body.append("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"\r\n\r\n\(value)\r\n".data(using: .utf8)!)
        }
        body.append("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"audio.wav\"\r\nContent-Type: audio/wav\r\n\r\n".data(using: .utf8)!)
        body.append(wav); body.append("\r\n".data(using: .utf8)!)
        field("model", model); field("response_format", "json"); field("temperature", "0")
        if language != "auto" { field("language", language) }
        if !prompt.isEmpty { field("prompt", prompt) }
        body.append("--\(boundary)--\r\n".data(using: .utf8)!)

        var req = URLRequest(url: URL(string: "https://api.groq.com/openai/v1/audio/transcriptions")!)
        req.httpMethod = "POST"
        req.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        req.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = 30

        let data: Data, resp: URLResponse
        do { (data, resp) = try await URLSession.shared.upload(for: req, from: body) }
        catch { throw Transcriber.Failure.failed("Couldn't reach Groq. Check your internet connection.") }
        let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401 || status == 403 { throw Transcriber.Failure.failed("Groq rejected the API key. Check it in Settings → Model.") }
        guard status == 200, let text = json?["text"] as? String else {
            let detail = (json?["error"] as? [String: Any])?["message"] as? String
            throw Transcriber.Failure.failed(detail.map { "Groq: \($0)" } ?? "Groq returned an unexpected response (\(status)).")
        }
        return text
    }
}

/// Parakeet (CoreML, Neural Engine). Keeps the loaded manager between dictations.
actor ParakeetEngine {
    static let shared = ParakeetEngine()
    private var manager: AsrManager?
    private var loaded: AsrModelVersion?

    /// Lets go of a model that is about to be deleted, so its space is really freed.
    func unload(_ version: AsrModelVersion) {
        if loaded == version { manager = nil; loaded = nil }
    }

    func transcribe(samples: [Float], version: AsrModelVersion) async throws -> String {
        if manager == nil || loaded != version {
            let models = try await AsrModels.downloadAndLoad(version: version)
            let m = AsrManager(config: .default)
            try await m.initialize(models: models)
            manager = m; loaded = version
        }
        // Parakeet needs at least ~1s of audio.
        let padded = samples.count < 16_000 ? samples + [Float](repeating: 0, count: 16_000 - samples.count) : samples
        return try await manager!.transcribe(padded, source: .microphone).text
    }
}

enum Transcriber {
    enum Failure: LocalizedError {
        case noEngine, noModel(String), failed(String)
        var errorDescription: String? {
            switch self {
            case .noEngine: return "whisper.cpp isn't installed. Run: brew install whisper-cpp"
            case .noModel(let m): return "Model \(m) isn't downloaded yet. Open Settings → Model."
            case .failed(let s): return s
            }
        }
    }

    static var enginePath: String? {
        let bundled = Bundle.main.resourcePath.map { $0 + "/whisper-cli" }
        return ([bundled].compactMap { $0 } + ["/opt/homebrew/bin/whisper-cli", "/usr/local/bin/whisper-cli"])
            .first { FileManager.default.isExecutableFile(atPath: $0) }
    }

    /// The dictionary as Whisper's prompt. It ends like a finished sentence: after a bare list Whisper may carry on
    /// with the list instead of the speech, which garbles the first words or leaves nothing but "and".
    static func prompt(_ vocabulary: [String]) -> String {
        let list = vocabulary.joined(separator: ", ")
        return list.isEmpty || list.hasSuffix(".") ? list : list + "."
    }

    static func transcribe(samples: [Float], model: WhisperModel, language: String, vocabulary: [String], cloud: CloudSpeech? = nil) async throws -> String {
        if let cloud {
            return try await cloud.transcribe(wav: AudioRecorder.wav(from: samples), language: language, prompt: prompt(vocabulary))
        }
        guard model.installed else { throw Failure.noModel(model.title) }
        if let v = model.parakeet {
            do { return try await ParakeetEngine.shared.transcribe(samples: samples, version: v) }
            catch { throw Failure.failed("Parakeet failed: \(error.localizedDescription)") }
        }
        let lang = model.multilingual ? language : "en"
        if WhisperServer.shared.serverPath != nil {
            WhisperServer.shared.ensure(model: model)
            if let text = try? await WhisperServer.shared.transcribe(samples: samples, language: lang, prompt: prompt(vocabulary)) {
                return text
            }
        }
        guard let engine = enginePath else { throw Failure.noEngine }
        let wav = FileManager.default.temporaryDirectory.appendingPathComponent("rattle-\(UUID().uuidString).wav")
        try AudioRecorder.wav(from: samples).write(to: wav)
        defer { try? FileManager.default.removeItem(at: wav) }

        var args = ["-m", model.localURL.path, "-f", wav.path, "-nt", "-np", "-t", "6"]
        args += ["-l", lang]
        if !vocabulary.isEmpty { args += ["--prompt", prompt(vocabulary)] }

        return try await Task.detached(priority: .userInitiated) {
            let p = Process()
            p.executableURL = URL(fileURLWithPath: engine)
            p.arguments = args
            let out = Pipe(), err = Pipe()
            p.standardOutput = out; p.standardError = err
            try p.run()
            let data = out.fileHandleForReading.readDataToEndOfFile()
            _ = err.fileHandleForReading.readDataToEndOfFile()
            p.waitUntilExit()
            guard p.terminationStatus == 0 else { throw Failure.failed("Whisper exited with code \(p.terminationStatus)") }
            return String(decoding: data, as: UTF8.self)
        }.value
    }
}
