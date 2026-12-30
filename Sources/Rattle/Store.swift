import Foundation
import Combine

struct HistoryItem: Codable, Identifiable, Equatable {
    var id = UUID()
    var date: Date
    var raw: String
    var text: String
    var duration: Double
    var appName: String
    var bundleID: String? = nil
    var corrected: Int? = nil     // filler words / stutters removed
    var dictFixes: Int? = nil     // dictionary replacements applied
    /// The web page the text went into, when the Chrome extension said so.
    var web: WebSource? = nil
    // Sync with the Chrome extension (see HistorySync.swift). All optional so older files still read.
    /// Pinned in the extension's side panel.
    var pinned: Bool? = nil
    /// When the user last changed this record (pin), epoch ms. The newer side wins in a sync.
    var updatedAt: Int64? = nil
    /// Strictly increasing stamp set whenever this store adds or changes the record; the sync cursor.
    var rev: Int64? = nil
    /// The record's id in the extension, for dictation done in Chrome. Nil for records made here.
    var syncID: String? = nil
    /// "chrome" for dictation done in the browser; nil means this app.
    var source: String? = nil
    /// The extension's speech model and detected language, kept so they round-trip.
    var model: String? = nil
    var language: String? = nil
    /// The speech model that wrote this text, as `Settings.speech(for:)` reads it. Stays on this Mac.
    var speech: String? = nil
    var words: Int { text.split { $0.isWhitespace }.count }
    /// The id both sides agree on: the extension's id for Chrome dictation, else this record's UUID.
    var syncKey: String { syncID ?? id.uuidString }
}

/// A web page something in Rattle came from or went to, as the Chrome extension reported it.
struct WebSource: Codable, Equatable {
    var url: String
    var title: String
    var site: String
    /// The field's label ("Message Body"), when the page names it.
    var field: String? = nil
    /// The Style category used, e.g. "email".
    var style: String? = nil
    /// Whether the text around the cursor was given to the AI.
    var usedContext: Bool? = nil

    var link: URL? { URL(string: url) }
    var styleTitle: String? { style.flatMap(StyleCategory.init(rawValue:))?.shortTitle }
}

struct DictionaryEntry: Codable, Identifiable, Equatable {
    var id = UUID()
    var word: String
    var replacement: String?
    /// Added by Rattle from a correction the user made, not typed in by hand.
    var learned: Bool? = nil
}

struct Note: Codable, Identifiable, Equatable {
    var id = UUID()
    var text = ""
    var created = Date()
    var updated = Date()
    var pinned = false
    /// Optional explicit title. Empty falls back to the first line of the text.
    var customTitle: String? = nil
    var folderID: UUID? = nil
    /// The page a note was saved or summarized from, via the Chrome extension.
    var source: WebSource? = nil

    private var lines: [Substring] { text.split(separator: "\n", omittingEmptySubsequences: true).filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty } }
    /// The first non-empty line.
    var title: String {
        if let t = customTitle?.trimmingCharacters(in: .whitespaces), !t.isEmpty { return t }
        return lines.first.map { Note.plain($0.trimmingCharacters(in: .whitespaces)) } ?? "New note"
    }
    /// Body shown on cards: everything after the first-line title (or all of it when there is a custom title), Markdown markers stripped.
    var preview: String {
        let hasTitle = !(customTitle?.trimmingCharacters(in: .whitespaces).isEmpty ?? true)
        return (hasTitle ? lines[...] : lines.dropFirst()).map { Note.plain($0.trimmingCharacters(in: .whitespaces)) }.joined(separator: "\n")
    }
    /// Strips leading Markdown markers (#, >, -, *, 1.) and inline emphasis for display.
    static func plain(_ s: String) -> String {
        var t = s.replacingOccurrences(of: #"^(#{1,6}\s+|>\s+|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)"#, with: "", options: .regularExpression)
        t = t.replacingOccurrences(of: #"(\*\*|__|`|\*)"#, with: "", options: .regularExpression)
        return t
    }
    /// True when pasted text looks like Markdown worth rendering.
    static func looksLikeMarkdown(_ s: String) -> Bool {
        s.range(of: #"(?m)^(#{1,6}\s|[-*+]\s|\d+[.)]\s|>\s|```|\|.*\|)"#, options: .regularExpression) != nil
            || s.contains("**") || s.range(of: #"\[[^\]]+\]\([^)]+\)"#, options: .regularExpression) != nil
    }
    var words: Int { text.split { $0 == " " || $0.isNewline }.count }
    /// Time for today, "Yesterday", otherwise the date.
    var updatedLabel: String {
        let cal = Calendar.current
        if cal.isDateInToday(updated) { return updated.formatted(date: .omitted, time: .shortened) }
        if cal.isDateInYesterday(updated) { return "Yesterday" }
        return updated.formatted(.dateTime.month(.abbreviated).day().year())
    }
}

struct Folder: Codable, Identifiable, Equatable {
    var id = UUID()
    var name: String
    var created = Date()
}

struct Snippet: Codable, Identifiable, Equatable {
    var id = UUID()
    var trigger: String
    var expansion: String
}

struct Transform: Codable, Identifiable, Equatable {
    var id: String
    var name: String
    var prompt: String
    var builtIn: Bool = false
}

struct TranscriptLine: Codable, Identifiable, Equatable {
    var id = UUID()
    var time: Double          // seconds from meeting start
    var speaker: String       // "You" / "Others"
    var text: String
}

struct Meeting: Codable, Identifiable, Equatable {
    var id = UUID()
    var title: String
    var date: Date
    var duration: Double
    var lines: [TranscriptLine]
    var summary: String = ""
    var summaryError: String? = nil
    var capturedSystemAudio: Bool = false
    /// File name of the meeting's recording inside `AppStore.recordingsDir`, if one was saved.
    var audioFile: String? = nil
    /// People in the call, as the Chrome extension read them from the meeting page.
    var participants: [String] = []
    /// The meeting page (Google Meet, Zoom, Teams) when the recording was started from the browser.
    var sourceURL: String? = nil

    var audioURL: URL? {
        guard let f = audioFile else { return nil }
        let u = AppStore.recordingsDir.appendingPathComponent(f)
        return FileManager.default.fileExists(atPath: u.path) ? u : nil
    }
}

enum Tone: String, Codable, CaseIterable, Identifiable {
    case formal, casual, veryCasual
    var id: String { rawValue }
    var title: String {
        switch self {
        case .formal: return "Formal"
        case .casual: return "Casual"
        case .veryCasual: return "Very casual"
        }
    }
    var example: String {
        switch self {
        case .formal: return "Caps + punctuation"
        case .casual: return "Caps + less punctuation"
        case .veryCasual: return "No caps + less punctuation"
        }
    }
}

enum StyleCategory: String, Codable, CaseIterable, Identifiable {
    case personal, work, email, other
    var id: String { rawValue }
    var title: String {
        switch self {
        case .personal: return "Personal messages"
        case .work: return "Work messages"
        case .email: return "Email"
        case .other: return "Other"
        }
    }
    var apps: String {
        switch self {
        case .personal: return "Messages, WhatsApp, Telegram, Discord"
        case .work: return "Slack, Teams, Zoom"
        case .email: return "Mail, Outlook, Superhuman, Spark"
        case .other: return "Applies to all apps not part of any styles."
        }
    }
    /// What the AI is told about this kind of place, so the text reads like it belongs there. Other gets none:
    /// it is everything Rattle can't place, so there is nothing to shape it toward.
    var aiGuide: String? {
        switch self {
        case .email:
            return "Style: this is an email. If the text is a whole message, lay it out as one: a greeting on its own line if the speaker addressed someone, short paragraphs, and a sign-off line only if the speaker said one. If the field already has text before the cursor, continue it in place instead of starting a new email. Never invent names, facts, a subject or a signature."
        case .work:
            return "Style: this is a work chat message. Keep it clear and direct, in short paragraphs; use a short list only if the speaker listed several items. No greeting or sign-off unless the speaker said one."
        case .personal:
            return "Style: this is a personal chat message. Keep it short and natural, the way the speaker said it. Do not add a greeting, a sign-off or formality."
        case .other:
            return nil
        }
    }

    static func forBundle(_ id: String?) -> StyleCategory {
        guard let id = id?.lowercased() else { return .other }
        let personal = ["com.apple.mobilesms", "net.whatsapp.whatsapp", "ru.keepcoder.telegram", "com.hnc.discord", "org.whispersystems.signal-desktop"]
        let work = ["com.tinyspeck.slackmacgap", "com.microsoft.teams2", "com.microsoft.teams", "us.zoom.xos"]
        let email = ["com.apple.mail", "com.microsoft.outlook", "com.superhuman.electron", "com.readdle.smartemail-mac"]
        if personal.contains(id) { return .personal }
        if work.contains(id) { return .work }
        if email.contains(id) { return .email }
        return .other
    }
}

enum Shortcut: String, Codable, CaseIterable, Identifiable {
    case fn, rightOption, rightCommand, rightControl
    var id: String { rawValue }
    var title: String {
        switch self {
        case .fn: return "fn"
        case .rightOption: return "Right ⌥"
        case .rightCommand: return "Right ⌘"
        case .rightControl: return "Right ⌃"
        }
    }
    var chord: KeyChord {
        switch self {
        case .fn: return .fn
        case .rightOption: return .rightOption
        case .rightCommand: return .rightCommand
        case .rightControl: return .rightControl
        }
    }
    init?(chord: KeyChord) {
        guard let match = Shortcut.allCases.first(where: { $0.chord == chord }) else { return nil }
        self = match
    }
}

enum CleanupLevel: String, Codable, CaseIterable, Identifiable {
    case none, light, high
    var id: String { rawValue }
    var title: String {
        switch self {
        case .none: return "None"
        case .light: return "Light"
        case .high: return "High"
        }
    }
    var detail: String {
        switch self {
        case .none: return "Exactly what Whisper heard."
        case .light: return "Removes filler words and fixes capitalization."
        case .high: return "Also resolves self-corrections and tidies punctuation."
        }
    }
}

/// Which edge of the screen the Flow Bar sits on.
enum FlowBarEdge: String, Codable, CaseIterable, Identifiable {
    case bottom, top, left, right
    var id: String { rawValue }
    var title: String { rawValue.capitalized }
}

enum AppearanceMode: String, Codable, CaseIterable, Identifiable {
    case system, light, dark
    var id: String { rawValue }
    var title: String {
        switch self {
        case .system: return "System"
        case .light: return "Light"
        case .dark: return "Dark"
        }
    }
}

/// Where speech is turned into text: a model on this Mac, Groq's hosted Whisper, or an AI service such as Gemini.
enum SpeechEngine: String, Codable, CaseIterable, Identifiable {
    case local, cloud, api
    var id: String { rawValue }
}

struct Settings: Codable, Equatable {
    /// Every keyboard shortcut, per action. The source of truth for `shortcut` below.
    var bindings = ShortcutBindings.default
    /// The push-to-talk key when it is one of the single keys onboarding offers; fn otherwise.
    var shortcut: Shortcut {
        get { bindings.pushToTalk.first.flatMap { Shortcut(chord: $0) } ?? .fn }
        set { bindings.pushToTalk = [newValue.chord]; bindings.handsFree = [KeyChord(newValue.chord.keys + [49])] }
    }
    /// Label for the first push-to-talk chord, e.g. "fn" or "⌃ Ctrl + ⌥ Opt".
    var pushTitle: String { bindings.pushToTalk.first?.title ?? "your shortcut" }
    /// Label for the first Command Mode chord, nil when none is set.
    var commandTitle: String? { bindings.commandMode.first?.title }
    var micUID: String? = nil
    var language: String = "en"
    /// Speak in any language and have Gemini listen to the audio and write what you meant in `translateTo`.
    var translateEnabled: Bool = false
    var translateTo: String = "hi"
    var model: String = "base.en"
    var speechEngine: SpeechEngine = .local
    var groqKey: String = ""
    var groqModel: String = "whisper-large-v3-turbo"
    /// The AI service used when `speechEngine` is `.api`. Each service keeps its own key and model, by `SpeechService.rawValue`.
    var speechService: SpeechService = .gemini
    var speechKeys: [String: String] = [:]
    var speechModels: [String: String] = [:]
    /// Address of the user's own OpenAI-compatible server, for `SpeechService.custom`.
    var speechURL: String = ""
    /// The hosted transcriber dictation uses, or nil when transcribing locally.
    var cloudSpeech: CloudSpeech? {
        switch speechEngine {
        case .local: return nil
        case .cloud: return speech(.groq)
        case .api: return speech(speechService)
        }
    }
    var cloudSpeechReady: Bool { cloudSpeech?.ready ?? false }
    /// Speech model for meeting transcripts: "" follows dictation, otherwise "local:<whisper id>", "cloud:<groq model>" or "api:<service>/<model>".
    var meetingSpeechModel: String = ""
    /// The speech model and cloud credentials meeting transcription uses.
    var meetingSpeech: (model: WhisperModel, cloud: CloudSpeech?) { speech(for: meetingSpeechModel) }
    /// The model and cloud credentials for a written choice; "" or anything unknown means what dictation uses.
    func speech(for choice: String) -> (model: WhisperModel, cloud: CloudSpeech?) {
        let dictation = WhisperModel.all.first { $0.id == model } ?? WhisperModel.all[0]
        let parts = choice.split(separator: ":", maxSplits: 1).map(String.init)
        guard parts.count == 2 else { return (dictation, cloudSpeech) }
        if parts[0] == "cloud" { return (dictation, speech(.groq, model: parts[1])) }
        if parts[0] == "api" {
            let api = parts[1].split(separator: "/", maxSplits: 1).map(String.init)
            guard api.count == 2, let service = SpeechService(rawValue: api[0]) else { return (dictation, cloudSpeech) }
            return (dictation, speech(service, model: api[1]))
        }
        return (WhisperModel.all.first { $0.id == parts[1] } ?? dictation, nil)
    }
    /// Models on this Mac that dictation or meetings need, so they can't be deleted.
    var localModelsInUse: Set<String> {
        var ids: Set<String> = speechEngine == .local ? [model] : []
        let meetings = meetingSpeech
        if meetings.cloud == nil { ids.insert(meetings.model.id) }
        return ids
    }
    /// How long dictation audio is kept, so a dictation can be transcribed again.
    var dictationAudio: AudioKeep = .off
    var soundsEnabled: Bool = true
    var cleanup: CleanupLevel = .light
    var tones: [String: Tone] = [
        StyleCategory.personal.rawValue: .veryCasual,
        StyleCategory.work.rawValue: .casual,
        StyleCategory.email.rawValue: .formal,
        StyleCategory.other.rawValue: .formal
    ]
    var appearance: AppearanceMode = .system
    var showInDock: Bool = true
    var showFlowBar: Bool = true
    /// Which screen edge the Flow Bar sits on. Set in Settings, or by dragging the bar.
    var flowBarEdge: FlowBarEdge = .bottom
    /// When off, the Flow Bar stays hidden until you dictate, and goes away again afterwards.
    var flowBarAlwaysShow: Bool = true
    var launchAtLogin: Bool = false
    /// Ask GitHub for a newer release each time Rattle starts.
    var autoCheckUpdates: Bool = true
    var userName: String = NSFullUserName().split(separator: " ").first.map(String.init) ?? "there"
    // AI (any OpenAI-compatible endpoint; defaults to a local LM Studio server)
    var llmBaseURL: String = "http://localhost:1234/v1"
    var llmModel: String = ""
    var llmKey: String = ""
    /// The user picked an AI model or gave a key; the default local address alone may point at nothing.
    var aiConfigured: Bool { !llmModel.isEmpty || !llmKey.isEmpty }
    /// Model for meeting summaries; "" uses llmModel.
    var summaryModel: String = ""
    /// Send the meeting recording (not the transcript) to the summary model when the AI server is Gemini.
    var summaryFromAudio: Bool = true
    // Transforms
    var autoTransformID: String? = nil
    var commandModeEnabled: Bool = true
    /// With an AI model set up, shape each dictation to its Style (emails laid out as emails, chat kept short).
    var styleWithAI: Bool = true
    /// Watch the field after a dictation and add the words the user corrects to the dictionary.
    var learnFromFixes: Bool = true
    // Notetaker
    var notetakerSummaries: Bool = true
    var notetakerCaptureSystemAudio: Bool = true
    var notetakerSaveAudio: Bool = true
    /// Offer to record when another app starts using the microphone (a call).
    var notetakerOfferWhenMicInUse: Bool = true
    // MCP (local server other apps launch via `Rattle --mcp`)
    var mcpEnabled: Bool = true
    var mcpNotes: Bool = true
    var mcpMeetings: Bool = true
    var mcpDictations: Bool = true
    var mcpSnippets: Bool = true
    /// Lets connected apps rename, edit and delete notes and meetings. Off until the user turns it on.
    var mcpAllowEdits: Bool = false
    /// False until the first-run onboarding is finished.
    var onboardingDone: Bool = false

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        let d = Settings()
        if let saved = try c.decodeIfPresent(ShortcutBindings.self, forKey: .bindings) {
            bindings = saved
        } else {
            // A settings file from before custom shortcuts: carry the single keys over.
            if let key = try c.decodeIfPresent(Shortcut.self, forKey: .shortcut) { shortcut = key }
            if let key = try c.decodeIfPresent(Shortcut.self, forKey: .commandShortcut) { bindings.commandMode = [key.chord] }
        }
        micUID = try c.decodeIfPresent(String.self, forKey: .micUID)
        language = try c.decodeIfPresent(String.self, forKey: .language) ?? d.language
        translateEnabled = try c.decodeIfPresent(Bool.self, forKey: .translateEnabled) ?? d.translateEnabled
        translateTo = try c.decodeIfPresent(String.self, forKey: .translateTo) ?? d.translateTo
        model = try c.decodeIfPresent(String.self, forKey: .model) ?? d.model
        speechEngine = try c.decodeIfPresent(SpeechEngine.self, forKey: .speechEngine) ?? d.speechEngine
        groqKey = try c.decodeIfPresent(String.self, forKey: .groqKey) ?? d.groqKey
        groqModel = try c.decodeIfPresent(String.self, forKey: .groqModel) ?? d.groqModel
        // A service this version doesn't know must not cost the user the rest of their settings.
        speechService = (try? c.decodeIfPresent(SpeechService.self, forKey: .speechService)) ?? d.speechService
        speechKeys = try c.decodeIfPresent([String: String].self, forKey: .speechKeys) ?? d.speechKeys
        speechModels = try c.decodeIfPresent([String: String].self, forKey: .speechModels) ?? d.speechModels
        speechURL = try c.decodeIfPresent(String.self, forKey: .speechURL) ?? d.speechURL
        dictationAudio = (try? c.decodeIfPresent(AudioKeep.self, forKey: .dictationAudio)) ?? d.dictationAudio
        soundsEnabled = try c.decodeIfPresent(Bool.self, forKey: .soundsEnabled) ?? d.soundsEnabled
        cleanup = try c.decodeIfPresent(CleanupLevel.self, forKey: .cleanup) ?? d.cleanup
        tones = try c.decodeIfPresent([String: Tone].self, forKey: .tones) ?? d.tones
        appearance = try c.decodeIfPresent(AppearanceMode.self, forKey: .appearance) ?? d.appearance
        showInDock = try c.decodeIfPresent(Bool.self, forKey: .showInDock) ?? d.showInDock
        showFlowBar = try c.decodeIfPresent(Bool.self, forKey: .showFlowBar) ?? d.showFlowBar
        flowBarEdge = try c.decodeIfPresent(FlowBarEdge.self, forKey: .flowBarEdge) ?? d.flowBarEdge
        flowBarAlwaysShow = try c.decodeIfPresent(Bool.self, forKey: .flowBarAlwaysShow) ?? d.flowBarAlwaysShow
        launchAtLogin = try c.decodeIfPresent(Bool.self, forKey: .launchAtLogin) ?? d.launchAtLogin
        autoCheckUpdates = try c.decodeIfPresent(Bool.self, forKey: .autoCheckUpdates) ?? d.autoCheckUpdates
        userName = try c.decodeIfPresent(String.self, forKey: .userName) ?? d.userName
        llmBaseURL = try c.decodeIfPresent(String.self, forKey: .llmBaseURL) ?? d.llmBaseURL
        llmModel = try c.decodeIfPresent(String.self, forKey: .llmModel) ?? d.llmModel
        llmKey = try c.decodeIfPresent(String.self, forKey: .llmKey) ?? d.llmKey
        summaryModel = try c.decodeIfPresent(String.self, forKey: .summaryModel) ?? d.summaryModel
        summaryFromAudio = try c.decodeIfPresent(Bool.self, forKey: .summaryFromAudio) ?? d.summaryFromAudio
        meetingSpeechModel = try c.decodeIfPresent(String.self, forKey: .meetingSpeechModel) ?? d.meetingSpeechModel
        autoTransformID = try c.decodeIfPresent(String.self, forKey: .autoTransformID)
        commandModeEnabled = try c.decodeIfPresent(Bool.self, forKey: .commandModeEnabled) ?? d.commandModeEnabled
        styleWithAI = try c.decodeIfPresent(Bool.self, forKey: .styleWithAI) ?? d.styleWithAI
        learnFromFixes = try c.decodeIfPresent(Bool.self, forKey: .learnFromFixes) ?? d.learnFromFixes
        notetakerSummaries = try c.decodeIfPresent(Bool.self, forKey: .notetakerSummaries) ?? d.notetakerSummaries
        notetakerCaptureSystemAudio = try c.decodeIfPresent(Bool.self, forKey: .notetakerCaptureSystemAudio) ?? d.notetakerCaptureSystemAudio
        notetakerSaveAudio = try c.decodeIfPresent(Bool.self, forKey: .notetakerSaveAudio) ?? d.notetakerSaveAudio
        notetakerOfferWhenMicInUse = try c.decodeIfPresent(Bool.self, forKey: .notetakerOfferWhenMicInUse) ?? d.notetakerOfferWhenMicInUse
        mcpEnabled = try c.decodeIfPresent(Bool.self, forKey: .mcpEnabled) ?? d.mcpEnabled
        mcpNotes = try c.decodeIfPresent(Bool.self, forKey: .mcpNotes) ?? d.mcpNotes
        mcpMeetings = try c.decodeIfPresent(Bool.self, forKey: .mcpMeetings) ?? d.mcpMeetings
        mcpDictations = try c.decodeIfPresent(Bool.self, forKey: .mcpDictations) ?? d.mcpDictations
        mcpSnippets = try c.decodeIfPresent(Bool.self, forKey: .mcpSnippets) ?? d.mcpSnippets
        mcpAllowEdits = try c.decodeIfPresent(Bool.self, forKey: .mcpAllowEdits) ?? d.mcpAllowEdits
        // A settings file from before onboarding existed belongs to someone already using Rattle.
        onboardingDone = try c.decodeIfPresent(Bool.self, forKey: .onboardingDone) ?? true
    }

    enum Keys: String, CodingKey {
        case translateEnabled, translateTo, bindings, shortcut, commandShortcut, micUID, language, model, soundsEnabled, cleanup, tones, appearance, showInDock, showFlowBar, launchAtLogin, autoCheckUpdates, userName
        case speechEngine, speechService, speechKeys, speechModels, speechURL, groqKey, groqModel, meetingSpeechModel, summaryModel, summaryFromAudio
        case llmBaseURL, llmModel, llmKey, autoTransformID, commandModeEnabled, styleWithAI, notetakerSummaries, notetakerCaptureSystemAudio, notetakerSaveAudio, notetakerOfferWhenMicInUse
        case mcpEnabled, mcpNotes, mcpMeetings, mcpDictations, mcpSnippets, mcpAllowEdits, onboardingDone
        case flowBarEdge, flowBarAlwaysShow, learnFromFixes, dictationAudio
    }
}

@MainActor
final class AppStore: ObservableObject {
    static let shared = AppStore()

    @Published var history: [HistoryItem] = [] { didSet { historyDidChange(from: oldValue) } }
    /// Records deleted from history, so a sync with the extension never brings them back.
    @Published private(set) var historyTombstones: [HistoryTombstone] = [] { didSet { save(historyTombstones, "history-deleted") } }
    @Published var dictionary: [DictionaryEntry] = [] { didSet { persist(dictionary, "dictionary") { [unowned self] in self.dictionary = $0 } } }
    /// Corrections seen so far and how often (see CorrectionLearner.swift).
    @Published var seenFixes: [SeenFix] = [] { didSet { save(seenFixes, "learned-fixes") } }
    @Published var snippets: [Snippet] = [] { didSet { persist(snippets, "snippets") { [unowned self] in self.snippets = $0 } } }
    @Published var settings = Settings() { didSet { save(settings, "settings") } }
    @Published var customTransforms: [Transform] = [] { didSet { persist(customTransforms, "transforms") } }
    @Published var meetings: [Meeting] = [] { didSet { persist(meetings, "meetings") { [unowned self] in self.meetings = $0 } } }
    @Published var notes: [Note] = [] { didSet { persist(notes, "notes") { [unowned self] in self.notes = $0 } } }
    @Published var folders: [Folder] = [] { didSet { persist(folders, "folders") { [unowned self] in self.folders = $0 } } }

    /// Files that couldn't be read at launch. Each was copied aside (the URL) before Rattle started over with it empty.
    private(set) var unreadableFiles: [URL] = []

    nonisolated static let supportDir: URL = {
        let d = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Rattle")
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }()

    nonisolated static let recordingsDir: URL = {
        let d = supportDir.appendingPathComponent("Recordings")
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }()

    private var loading = true

    /// Whether Rattle has been used from this folder before: any saved data, or a downloaded speech model.
    nonisolated static func hasPriorUse(in dir: URL) -> Bool {
        let fm = FileManager.default
        if ["history", "notes", "meetings", "dictionary", "snippets"].contains(where: { fm.fileExists(atPath: dir.appendingPathComponent("\($0).json").path) }) { return true }
        let models = (try? fm.contentsOfDirectory(atPath: dir.appendingPathComponent("models").path)) ?? []
        return models.contains { $0.hasSuffix(".bin") }
    }

    private init() {
        history = loadRecords("history") ?? []
        historyTombstones = loadRecords("history-deleted") ?? []
        lastRev = HistorySync.maxRev(history, historyTombstones)
        dictionary = loadRecords("dictionary") ?? []
        snippets = loadRecords("snippets") ?? []
        seenFixes = load("learned-fixes") ?? []
        if let saved: Settings = load("settings") { settings = saved }
        else if FileManager.default.fileExists(atPath: url("settings.json").path) {
            // The settings file exists but can't be read: keep a copy, then carry on with defaults.
            if let copy = StoreFiles.backUp("settings", in: Self.supportDir) { unreadableFiles.append(copy) }
            settings = Settings()
        } else {
            // No settings file yet. Someone who kept every default still has history or a model on disk.
            var fresh = Settings(); fresh.onboardingDone = Self.hasPriorUse(in: Self.supportDir); settings = fresh
        }
        customTransforms = loadRecords("transforms") ?? []
        meetings = loadRecords("meetings") ?? []
        folders = loadRecords("folders") ?? []
        if let saved: [Note] = loadRecords("notes") {
            notes = saved
        } else if let old = try? String(contentsOf: url("scratchpad.txt"), encoding: .utf8), !old.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            // First launch with Notes: carry the old Scratchpad text over as a note. scratchpad.txt is left in place.
            notes = [Note(text: old)]
        }
        synced = ["meetings": meetings, "notes": notes, "folders": folders, "snippets": snippets, "dictionary": dictionary]
        loading = false
        for n in Self.watched { seen[n] = modified(n) }
        NotetakerController.recoverInterruptedMeetings(into: self)
        Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in Task { @MainActor in self?.reloadExternalChanges() } }
    }

    // Other processes (the MCP server) can edit these files. Pick those edits up, and never save while applying them.
    private static let watched = ["meetings", "notes", "folders", "snippets", "dictionary"]
    private var seen: [String: Date] = [:]
    private func modified(_ name: String) -> Date? {
        (try? FileManager.default.attributesOfItem(atPath: url(name + ".json").path))?[.modificationDate] as? Date
    }
    /// Each watched file as this process last read or wrote it: the base for merging in another process's edits.
    private var synced: [String: Any] = [:]

    private func reloadExternalChanges() {
        for n in Self.watched {
            let m = modified(n)
            guard m != seen[n] else { continue }
            seen[n] = m
            loading = true; defer { loading = false }
            switch n {
            case "meetings": reload(n) { self.meetings = $0 }
            case "notes": reload(n) { self.notes = $0 }
            case "folders": reload(n) { self.folders = $0 }
            case "snippets": reload(n) { self.snippets = $0 }
            default: reload(n) { self.dictionary = $0 }
            }
        }
    }

    /// Picks up another process's edit. An unreadable file is left alone here; the next save copies it aside.
    private func reload<T: StoredRecord>(_ name: String, apply: ([T]) -> Void) {
        guard let v: [T] = try? StoreFiles.read(name, in: Self.supportDir) else { return }
        synced[name] = v
        apply(v)
    }

    private func url(_ name: String) -> URL { Self.supportDir.appendingPathComponent(name) }

    private func load<T: Decodable>(_ name: String) -> T? {
        guard let data = try? Data(contentsOf: url(name + ".json")) else { return nil }
        let d = JSONDecoder(); d.dateDecodingStrategy = .iso8601
        return try? d.decode(T.self, from: data)
    }

    /// Records from `name`.json; nil when there is no file. A file that can't be read is copied aside first,
    /// so starting over with an empty list never loses what was in it.
    private func loadRecords<T: StoredRecord>(_ name: String) -> [T]? {
        do { return try StoreFiles.read(name, in: Self.supportDir) }
        catch {
            if let copy = StoreFiles.backUp(name, in: Self.supportDir) { unreadableFiles.append(copy) }
            return nil
        }
    }

    private func save<T: Encodable>(_ value: T, _ name: String) {
        if loading { return }
        do { try StoreFiles.withLock(in: Self.supportDir) { try StoreFiles.write(value, name, in: Self.supportDir) } }
        catch { NSLog("Rattle: couldn't save \(name).json: \(error)") }
    }

    /// Saves a list. For files another process may also write (the MCP server), this happens under the shared lock,
    /// and any edit made there since we last looked is merged in rather than overwritten; `apply` receives the merged list.
    private func persist<T: StoredRecord>(_ value: [T], _ name: String, apply: (([T]) -> Void)? = nil) {
        if loading { return }
        guard Self.watched.contains(name) else { save(value, name); return }
        let dir = Self.supportDir
        StoreFiles.withLock(in: dir) {
            var out = value
            if modified(name) != seen[name] {
                do {
                    if let theirs: [T] = try StoreFiles.read(name, in: dir) {
                        out = StoreFiles.merge(base: synced[name] as? [T] ?? [], mine: value, theirs: theirs)
                    }
                } catch {
                    // Someone left a file we can't read. Keep a copy of it before writing ours.
                    StoreFiles.backUp(name, in: dir)
                }
            }
            do { try StoreFiles.write(out, name, in: dir) } catch { NSLog("Rattle: couldn't save \(name).json: \(error)"); return }
            synced[name] = out
            seen[name] = modified(name)
            if out != value, let apply { loading = true; apply(out); loading = false }
        }
    }

    // MARK: History sync

    /// The highest change stamp handed out; the extension's pull cursor never passes it.
    private(set) var lastRev: Int64 = 0
    private var stampingHistory = false

    /// A change stamp later than every earlier one, based on the clock in ms.
    func nextRev() -> Int64 {
        lastRev = max(Int64((Date().timeIntervalSince1970 * 1000).rounded()), lastRev + 1)
        return lastRev
    }

    /// Stamps added and changed records with a new rev and leaves a tombstone for removed ones, then saves.
    private func historyDidChange(from old: [HistoryItem]) {
        if loading || stampingHistory { persist(history, "history"); return }
        let before = Dictionary(old.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        var stamped = history
        var touched = false
        for i in stamped.indices where before[stamped[i].id] != stamped[i] {
            stamped[i].rev = nextRev(); touched = true
        }
        DictationAudio.shared.forget(Set(before.keys).subtracting(stamped.map(\.id)))
        let keep = Set(stamped.map(\.syncKey))
        let gone = old.map(\.syncKey).filter { !keep.contains($0) }
        if !gone.isEmpty { addTombstones(gone.map { ($0, Int64((Date().timeIntervalSince1970 * 1000).rounded())) }) }
        if touched { stampingHistory = true; history = stamped; stampingHistory = false }
        else { persist(history, "history") }
    }

    private func addTombstones(_ deleted: [(id: String, at: Int64)]) {
        let known = Set(historyTombstones.map(\.id))
        var seen = Set<String>()
        let fresh = deleted.filter { !known.contains($0.id) && seen.insert($0.id).inserted }
        guard !fresh.isEmpty else { return }
        historyTombstones += fresh.map { HistoryTombstone(id: $0.id, at: $0.at, rev: nextRev()) }
    }

    /// Applies what the extension sent: deletes first (they always win), then new and changed records.
    func applyBrowserHistory(records: [SyncRecord], deleted: [(id: String, at: Int64)]) {
        addTombstones(deleted)
        let next = HistorySync.apply(records, to: history, tombstoned: Set(historyTombstones.map(\.id)))
        if next != history { history = next }
    }

    var allTransforms: [Transform] { Transforms.builtIns + customTransforms }
    func transform(id: String?) -> Transform? { id.flatMap { i in allTransforms.first { $0.id == i } } }

    // MARK: Stats
    var totalWords: Int { history.reduce(0) { $0 + $1.words } }
    var totalDictations: Int { history.count }
    var averageWPM: Int {
        let secs = history.reduce(0) { $0 + $1.duration }
        guard secs > 5 else { return 0 }
        return Int(Double(totalWords) / (secs / 60))
    }
    var streak: Int {
        let cal = Calendar.current
        let days = Set(history.map { cal.startOfDay(for: $0.date) })
        var day = cal.startOfDay(for: Date())
        if !days.contains(day) { day = cal.date(byAdding: .day, value: -1, to: day)! }
        var n = 0
        while days.contains(day) { n += 1; day = cal.date(byAdding: .day, value: -1, to: day)! }
        return n
    }
    var longestStreak: Int {
        let cal = Calendar.current
        let days = Set(history.map { cal.startOfDay(for: $0.date) }).sorted()
        var best = 0, run = 0
        var prev: Date?
        for d in days {
            if let p = prev, cal.date(byAdding: .day, value: 1, to: p) == d { run += 1 } else { run = 1 }
            best = max(best, run); prev = d
        }
        return best
    }
    var totalCorrected: Int { history.reduce(0) { $0 + ($1.corrected ?? 0) } }
    var totalDictFixes: Int { history.reduce(0) { $0 + ($1.dictFixes ?? 0) } }
    func wordsPerDay(last n: Int) -> [(Date, Int)] {
        let cal = Calendar.current
        return (0..<n).reversed().map { off in
            let day = cal.date(byAdding: .day, value: -off, to: cal.startOfDay(for: Date()))!
            let w = history.filter { cal.isDate($0.date, inSameDayAs: day) }.reduce(0) { $0 + $1.words }
            return (day, w)
        }
    }
    var minutesSaved: Int {
        // Typing at ~40 wpm vs. speaking time.
        let typing = Double(totalWords) / 40.0
        let speaking = history.reduce(0) { $0 + $1.duration } / 60
        return max(0, Int(typing - speaking))
    }
}
