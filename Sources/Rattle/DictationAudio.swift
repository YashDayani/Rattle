import AVFoundation
import SwiftUI

/// How long dictation audio stays on this Mac. Off by default: Rattle keeps no audio until the user asks for it.
enum AudioKeep: String, Codable, CaseIterable, Identifiable {
    case off, week, month, all
    var id: String { rawValue }
    var title: String {
        switch self {
        case .off: return "Don't save"
        case .week: return "Last 7 days"
        case .month: return "Last 30 days"
        case .all: return "All"
        }
    }
    var days: Int? { self == .week ? 7 : self == .month ? 30 : nil }
}

/// The one-time clean-ups in Settings → Storage.
enum DictationCleanup: CaseIterable, Hashable {
    case all, month, week, threeDays
    var keepDays: Int? {
        switch self {
        case .all: return nil
        case .month: return 30
        case .week: return 7
        case .threeDays: return 3
        }
    }
    var title: String { keepDays.map { "Keep last \($0) days" } ?? "Delete all" }
}

/// Saved dictation audio, one small file per dictation, named after its history record.
@MainActor
final class DictationAudio: ObservableObject {
    static let shared = DictationAudio(dir: AppStore.supportDir.appendingPathComponent(folder))
    nonisolated static let folder = "Dictations"

    /// Dictations whose audio is on disk.
    @Published private(set) var ids: Set<UUID> = []
    private let dir: URL
    private var timer: Timer?

    init(dir: URL) {
        self.dir = dir
        ids = Set(files().compactMap(Self.id))
    }

    func url(_ id: UUID) -> URL { dir.appendingPathComponent("\(id.uuidString).m4a") }
    private static func id(_ u: URL) -> UUID? { UUID(uuidString: u.deletingPathExtension().lastPathComponent) }

    /// Clears old audio now and every hour, so the limit also holds on days without dictation.
    func start() {
        prune(AppStore.shared.settings.dictationAudio)
        timer = Timer.scheduledTimer(withTimeInterval: 3600, repeats: true) { _ in
            Task { @MainActor in DictationAudio.shared.prune(AppStore.shared.settings.dictationAudio) }
        }
    }

    /// Writes the audio off the main thread, then moves it into place so a half-written file is never used.
    func save(_ samples: [Float], for id: UUID) async -> Bool {
        let to = url(id), dir = dir
        let ok = await Task.detached(priority: .utility) { () -> Bool in
            let fm = FileManager.default
            let tmp = fm.temporaryDirectory.appendingPathComponent("rattle-\(id.uuidString).m4a")
            defer { try? fm.removeItem(at: tmp) }
            guard let w = MeetingAudioWriter(url: tmp) else { return false }
            w.append(mic: samples, system: []); w.close()
            guard let f = try? AVAudioFile(forReading: tmp), f.length > 0 else { return false }
            do {
                try fm.createDirectory(at: dir, withIntermediateDirectories: true)
                try fm.moveItem(at: tmp, to: to)
                return true
            } catch { return false }
        }.value
        if ok { ids.insert(id) } else { NSLog("Rattle: couldn't save dictation audio") }
        return ok
    }

    /// The saved audio as 16 kHz samples, ready for any transcriber.
    nonisolated static func read(_ url: URL) throws -> [Float] {
        let f = try AVAudioFile(forReading: url, commonFormat: .pcmFormatFloat32, interleaved: false)
        guard let buf = AVAudioPCMBuffer(pcmFormat: f.processingFormat, frameCapacity: 65_536) else { return [] }
        var out: [Float] = []; out.reserveCapacity(Int(f.length))
        while f.framePosition < f.length {
            try f.read(into: buf)
            guard buf.frameLength > 0, let ch = buf.floatChannelData?[0] else { break }
            out.append(contentsOf: UnsafeBufferPointer(start: ch, count: Int(buf.frameLength)))
        }
        return out
    }

    /// Saved audio older than `days`, or all of it. Only files Rattle named itself.
    func files(olderThan days: Int? = nil, now: Date = Date()) -> [URL] {
        let all = ((try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.contentModificationDateKey])) ?? [])
            .filter { $0.pathExtension == "m4a" && Self.id($0) != nil }
        guard let days else { return all }
        let limit = now.addingTimeInterval(-Double(days) * 86_400)
        return all.filter { ((try? $0.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate).map { $0 < limit } ?? false }
    }

    /// Deletes these files and returns how many couldn't be deleted. The text in the history stays.
    @discardableResult func delete(_ files: [URL]) -> Int {
        var failed = 0
        for f in files {
            do { try FileManager.default.removeItem(at: f) } catch { failed += 1; continue }
            if let id = Self.id(f) { ids.remove(id) }
        }
        return failed
    }

    /// Called when dictations leave the history: their audio goes with them.
    func forget(_ removed: Set<UUID>) { delete(removed.intersection(ids).map(url)) }

    /// Applies the setting. Only the timed choices delete anything: Off just stops saving, because Off is also what
    /// a damaged settings file falls back to.
    func prune(_ keep: AudioKeep, now: Date = Date()) {
        if let days = keep.days { delete(files(olderThan: days, now: now)) }
    }
}

/// Transcribes a saved dictation again with a model the user picks.
@MainActor
final class DictationRetry: ObservableObject {
    static let shared = DictationRetry()

    enum Note { case done(model: String, before: HistoryItem), failed(String) }
    /// One at a time, so two models never compete for this Mac.
    @Published private(set) var running: UUID?
    @Published private(set) var notes: [UUID: Note] = [:]

    func run(_ id: UUID, with choice: String) {
        let store = AppStore.shared, settings = store.settings
        guard running == nil, let item = store.history.first(where: { $0.id == id }) else { return }
        let (model, cloud) = settings.speech(for: choice), name = cloud?.title ?? model.title
        let audio = DictationAudio.shared.url(id)
        let category = item.web?.style.flatMap(StyleCategory.init(rawValue:)) ?? StyleCategory.forBundle(item.bundleID)
        running = id; notes[id] = nil
        Task {
            do {
                let samples = try await Task.detached { try DictationAudio.read(audio) }.value
                let raw = try await Transcriber.transcribe(samples: samples, model: model, language: settings.language,
                                                           vocabulary: store.dictionary.map { $0.replacement ?? $0.word }, cloud: cloud)
                let out = await DictationText.finish(raw: raw, settings: settings, dictionary: store.dictionary, snippets: store.snippets, category: category)
                if out.text.isEmpty { throw Transcriber.Failure.failed("\(name) didn't hear any words. Your text wasn't changed.") }
                if let i = store.history.firstIndex(where: { $0.id == id }) {
                    let before = store.history[i]
                    store.history[i] = Self.replacing(before, raw: raw, text: out.text, corrected: out.corrected, dictFixes: out.dictFixes, speech: choice)
                    notes[id] = .done(model: name, before: before)
                }
            } catch { notes[id] = .failed(error.localizedDescription) }
            running = nil
            // A local retry may have loaded another model. Put the one dictation uses back, so the next dictation is quick.
            if cloud == nil { Self.restoreDictationModel() }
        }
    }

    func undo(_ id: UUID) {
        guard case .done(_, let old)? = notes[id], let i = AppStore.shared.history.firstIndex(where: { $0.id == id }) else { return }
        AppStore.shared.history[i] = Self.replacing(AppStore.shared.history[i], raw: old.raw, text: old.text, corrected: old.corrected, dictFixes: old.dictFixes, speech: old.speech)
        notes[id] = nil
    }

    func fail(_ id: UUID, _ message: String) { notes[id] = .failed(message) }

    /// The record with new words. `updatedAt` makes the linked Chrome extension take them too.
    nonisolated static func replacing(_ h: HistoryItem, raw: String, text: String, corrected: Int?, dictFixes: Int?, speech: String?, now: Date = Date()) -> HistoryItem {
        var h = h
        h.raw = raw; h.text = text; h.corrected = corrected; h.dictFixes = dictFixes; h.speech = speech
        h.updatedAt = HistorySync.ms(now)
        return h
    }

    private static func restoreDictationModel() {
        let s = AppStore.shared.settings
        if s.speechEngine == .local, let m = WhisperModel.all.first(where: { $0.id == s.model }) { WhisperServer.shared.ensure(model: m) }
        else { WhisperServer.shared.stop() }
    }
}

/// Turns heard words into the text the user gets: cleanup, dictionary, snippets, Style and the automatic Transform.
@MainActor
enum DictationText {
    static func finish(raw: String, settings: Settings, dictionary: [DictionaryEntry], snippets: [Snippet], category: StyleCategory,
                       context: String? = nil) async -> (text: String, corrected: Int, dictFixes: Int) {
        let r = TextProcessor.processDetailed(raw: raw, settings: settings, dictionary: dictionary, snippets: snippets, category: category)
        var text = r.text
        guard !text.isEmpty else { return ("", r.corrected, r.dictFixes) }
        // The Style's guide joins the page context, so one AI call both transforms and shapes the text.
        let guide = r.snippet || !settings.styleWithAI ? nil : category.aiGuide
        let aiContext = [context, guide].compactMap { $0 }.joined(separator: "\n\n")
        if let t = AppStore.shared.transform(id: settings.autoTransformID) {
            // Never lose a dictation because the AI server is slow or offline.
            if let out = try? await Transforms.run(t, on: text, settings: settings, context: aiContext.isEmpty ? nil : aiContext, timeout: 12), !out.isEmpty { text = out }
        } else if let guide, settings.aiConfigured {
            if let out = try? await Transforms.style(text, guide: guide, settings: settings, context: context, timeout: 10), !out.isEmpty { text = out }
        }
        // The AI writes in sentence case; put the Style's capitals and punctuation back on top.
        if guide != nil { text = TextProcessor.applyTone(text, settings.tones[category.rawValue] ?? .formal) }
        return (text, r.corrected, r.dictFixes)
    }
}

extension Settings {
    /// The speech model dictation uses now, written the way `speech(for:)` reads it.
    var speechChoice: String {
        switch speechEngine {
        case .local: return "local:\(model)"
        case .cloud: return "cloud:\(groqModel)"
        case .api: return "api:\(speechService.rawValue)/\(speechModel(speechService))"
        }
    }

    /// Models of the AI services that are set up.
    var apiSpeechChoices: [(value: String, title: String)] {
        SpeechService.aiServices.filter { speech($0).ready }.flatMap { service in
            (service.models.isEmpty ? [speechModel(service)] : service.models.map(\.id))
                .map { (id: String) in (value: "api:\(service.rawValue)/\(id)", title: speech(service, model: id).title) }
        }
    }

    /// Every speech model that can run right now: downloaded, or with a key.
    func speechChoices(installed: [WhisperModel] = WhisperModel.all.filter(\.installed)) -> [(value: String, title: String)] {
        installed.map { ("local:\($0.id)", "Local · \($0.title)") }
            + (groqKey.isEmpty ? [] : CloudSpeech.models.map { ("cloud:\($0.id)", "Groq · \($0.title)") })
            + apiSpeechChoices
    }
}

/// Transcribe-again button for one history row. Opens a menu of the models that can run now.
struct RetryButton: View {
    let item: HistoryItem
    @ObservedObject private var retry = DictationRetry.shared
    @StateObject private var menu = DropdownMenuController()

    var body: some View {
        Button { menu.open ? menu.close() : show() } label: { Icon("arrow.clockwise", 16) }
            .background(DropdownAnchor(controller: menu))
            .disabled(retry.running != nil).opacity(retry.running == nil ? 1 : 0.35)
            .help("Transcribe again with another model").accessibilityLabel("Transcribe again with another model")
            .onDisappear { menu.close() }
    }

    private func show() {
        let choices = AppStore.shared.settings.speechChoices()
        guard !choices.isEmpty else { retry.fail(item.id, "Download a model or add a key in Settings → Model first."); return }
        // The tick marks the model that wrote the current text.
        menu.show(titles: choices.map(\.title), selected: choices.firstIndex { $0.value == item.speech }, width: 310) { i in
            retry.run(item.id, with: choices[i].value)
        }
    }
}

/// What the last retry did, under the row's text.
struct RetryNote: View {
    let id: UUID
    @ObservedObject private var retry = DictationRetry.shared

    var body: some View {
        if retry.running == id {
            Text("Transcribing again…").font(Theme.sans(13)).foregroundStyle(Theme.muted)
        } else if let note = retry.notes[id] {
            switch note {
            case .done(let model, _):
                HStack(spacing: 8) {
                    Text("Transcribed again with \(model)").foregroundStyle(Theme.muted)
                    Button("Undo") { retry.undo(id) }.buttonStyle(.press).pointer().foregroundStyle(Theme.ink)
                }.font(Theme.sans(13, .medium))
            case .failed(let why):
                Text(why).font(Theme.sans(13)).foregroundStyle(.red.opacity(0.8))
            }
        }
    }
}
