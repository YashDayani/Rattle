import SwiftUI
import ServiceManagement

enum SettingsTab: String, CaseIterable, Identifiable {
    case general = "General", shortcuts = "Shortcuts", system = "System", notetaker = "Meetings", ai = "AI", chrome = "Chrome", mcp = "MCP", migration = "Migration", model = "Model", storage = "Storage", privacy = "Data and Privacy"
    var id: String { rawValue }
    var icon: String {
        switch self {
        case .general: return "slider.horizontal.3"
        case .shortcuts: return "keyboard"
        case .system: return "laptopcomputer"
        case .notetaker: return "record.circle"
        case .ai: return "sparkle"
        case .chrome: return "globe"
        case .mcp: return "powerplug"
        case .migration: return "square.and.arrow.down"
        case .model: return "cpu"
        case .storage: return "internaldrive"
        case .privacy: return "shield"
        }
    }
}

struct SettingsModal: View {
    var close: () -> Void
    @ObservedObject var router = Router.shared
    private var tab: SettingsTab { get { router.settingsTab } nonmutating set { router.settingsTab = newValue } }
    @ObservedObject var store = AppStore.shared

    var body: some View {
        HStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Settings").font(Theme.sans(20, .semibold)).foregroundStyle(Theme.ink).padding(.leading, 12).padding(.top, 6).padding(.bottom, 16)
                ForEach(SettingsTab.allCases) { t in
                    Button { tab = t } label: {
                        HStack(spacing: 10) {
                            Icon(t.icon, 20).frame(width: 20, height: 20)
                            Text(t.rawValue).font(Theme.sans(14, .medium))
                            Spacer()
                        }.foregroundStyle(Theme.ink).padding(.horizontal, 12).frame(height: 36)
                            .background(RoundedRectangle(cornerRadius: Theme.Radius.md).fill(tab == t ? Theme.selected : .clear))
                            .contentShape(Rectangle())
                    }.buttonStyle(.press).pointer()
                }
                Spacer()
                Text("Rattle v\(Updater.shared.currentVersion)").font(Theme.sans(11)).foregroundStyle(Theme.muted).padding(.leading, 12)
            }
            .padding(.horizontal, 10).padding(.vertical, 22).frame(width: 210).background(Theme.window)

            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    HStack {
                        Text(tab.rawValue).font(Theme.serif(28)).tracking(-1.1); Spacer()
                        Button(action: close) { Icon("xmark", 15) }.buttonStyle(.press).pointer().foregroundStyle(Theme.muted)
                    }
                    switch tab {
                    case .general: GeneralTab()
                    case .shortcuts: ShortcutsTab()
                    case .system: SystemTab()
                    case .notetaker: NotetakerTab()
                    case .ai: AITab()
                    case .chrome: ChromeTab()
                    case .mcp: MCPTab()
                    case .migration: MigrationTab()
                    case .model: ModelTab()
                    case .storage: StorageTab()
                    case .privacy: PrivacyTab()
                    }
                }.padding(.horizontal, 44).padding(.vertical, 40)
            }.background(Theme.panel)
        }
        .frame(width: 960, height: 640)
        .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.lg))
        .shadow(color: .black.opacity(0.25), radius: 30, y: 10)
    }
}

struct GeneralTab: View {
    @ObservedObject var store = AppStore.shared
    @LocalState private var mics = AudioDevices.inputs()
    var body: some View {
        Card {
            SettingRow(title: "Shortcuts", detail: "Hold \(store.settings.pushTitle) and speak. Change this and more shortcuts.") {
                PillButton(title: "Customize") { Router.shared.settingsTab = .shortcuts }
            }
            SettingRow(title: "Microphone", detail: store.settings.micUID == nil ? "Auto-detect (\(AudioDevices.defaultInputName()))" : (mics.first { $0.uid == store.settings.micUID }?.name ?? "Selected device")) {
                Dropdown(selection: Binding(get: { store.settings.micUID ?? "" }, set: { store.settings.micUID = $0.isEmpty ? nil : $0 }),
                         options: [("", "Auto-detect")] + mics.map { ($0.uid, $0.name) }, width: 200)
            }
            SettingRow(title: "Dictation language", detail: languageNote) {
                Dropdown(selection: $store.settings.language, options: Self.languages.map { ($0.0, $0.1) }, width: 160)
            }
            SettingRow(title: "Translate as you speak", detail: translateNote) {
                Toggle("", isOn: $store.settings.translateEnabled).toggleStyle(ThemeSwitchStyle()).labelsHidden()
            }
            if store.settings.translateEnabled {
                SettingRow(title: "Translate into", detail: "Your voice goes straight to Gemini, which writes what you meant in this language.") {
                    Dropdown(selection: $store.settings.translateTo, options: CloudLanguages.all.map { ($0.0, $0.1) }, width: 160)
                }
            }
            SettingRow(title: "Updates", detail: "Rattle \(Updater.shared.currentVersion). Look for a newer version on GitHub.") {
                PillButton(title: "Check now") { Router.shared.showSettings = false; Updater.shared.checkNow() }
            }
            SettingRow(title: "Check for updates at launch", detail: "Only asks GitHub for the latest release. Nothing else is sent.") {
                Toggle("", isOn: $store.settings.autoCheckUpdates).toggleStyle(ThemeSwitchStyle()).labelsHidden()
            }
            SettingRow(title: "Onboarding", detail: "Walk through setup again.", last: true) {
                PillButton(title: "Show again") {
                    store.settings.onboardingDone = false
                    Router.shared.showSettings = false
                    OnboardingWindowController.shared.show()
                }
            }
        }
        .onAppear { mics = AudioDevices.inputs() }
    }
    private var translateNote: String {
        if !GeminiAudio.supports(store.settings) { return "Needs Gemini as the AI server (Settings → AI). Audio is sent to Google, not a transcription service." }
        if store.settings.llmKey.isEmpty { return "Add your Gemini API key in Settings → AI." }
        return "Speak in any language. The AI listens to the audio and writes its meaning in another language."
    }
    private var languageNote: String {
        if let cloud = store.settings.cloudSpeech { return "\(cloud.service == .custom ? "Your server" : cloud.service.title) will transcribe in this language." }
        return (WhisperModel.all.first { $0.id == store.settings.model }?.multilingual ?? false) ? "Whisper will transcribe in this language." : "English-only model selected. Pick a multilingual model to change language."
    }
    static let languages = CloudLanguages.dictation
}

struct SystemTab: View {
    @ObservedObject var store = AppStore.shared
    var body: some View {
        Card {
            SettingRow(title: "Appearance", detail: "Follow macOS, or always use light or dark.") {
                Dropdown(selection: Binding(get: { store.settings.appearance }, set: { store.settings.appearance = $0; Theme.apply($0) }),
                         options: AppearanceMode.allCases.map { ($0, $0.title) }, width: 160)
            }
            SettingRow(title: "Launch Rattle at login", detail: "Start in the menu bar when you sign in.") {
                Toggle("", isOn: Binding(get: { store.settings.launchAtLogin }, set: { on in
                    store.settings.launchAtLogin = on
                    if on { try? SMAppService.mainApp.register() } else { try? SMAppService.mainApp.unregister() }
                })).toggleStyle(ThemeSwitchStyle()).labelsHidden()
            }
            SettingRow(title: "Show app in Dock", detail: "Otherwise Rattle lives only in the menu bar.") {
                Toggle("", isOn: Binding(get: { store.settings.showInDock }, set: {
                    store.settings.showInDock = $0
                    NSApp.setActivationPolicy($0 ? .regular : .accessory)
                })).toggleStyle(ThemeSwitchStyle()).labelsHidden()
            }
            SettingRow(title: "Show Flow Bar", detail: "The pill on the edge of your screen while dictating.") {
                Toggle("", isOn: $store.settings.showFlowBar).toggleStyle(ThemeSwitchStyle()).labelsHidden()
            }
            if store.settings.showFlowBar {
                SettingRow(title: "Flow Bar position", detail: "Pick an edge, or drag the bar to any side of your screen.") {
                    Dropdown(selection: $store.settings.flowBarEdge, options: FlowBarEdge.allCases.map { ($0, $0.title) }, width: 160)
                }
                SettingRow(title: "Always show Flow Bar", detail: "Turn off to hide it until you dictate. It appears while you speak and goes away after.") {
                    Toggle("", isOn: $store.settings.flowBarAlwaysShow).toggleStyle(ThemeSwitchStyle()).labelsHidden()
                }
            }
            SettingRow(title: "Learn from my corrections", detail: "When you fix a word Rattle typed, it is added to your dictionary. Nothing leaves this Mac.") {
                Toggle("", isOn: $store.settings.learnFromFixes).toggleStyle(ThemeSwitchStyle()).labelsHidden()
            }
            SettingRow(title: "Dictation sounds", detail: "Play a soft cue when dictation starts and stops.", last: true) {
                Toggle("", isOn: $store.settings.soundsEnabled).toggleStyle(ThemeSwitchStyle()).labelsHidden()
            }
        }
    }
}

struct ModelTab: View {
    @ObservedObject var store = AppStore.shared
    @ObservedObject var dl = ModelDownloader.shared
    @LocalState private var toDelete: WhisperModel?
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                engineOption(.local, icon: "laptopcomputer", title: "Local", detail: "whisper.cpp on this Mac. Audio never leaves your device.")
                engineOption(.cloud, icon: "cloud", title: "Cloud", detail: "Groq's hosted Whisper. Faster, but audio is sent to Groq.")
                engineOption(.api, icon: "sparkle", title: "AI service", detail: "Gemini, OpenAI and more. Audio is sent to the one you pick.")
            }.fixedSize(horizontal: false, vertical: true)
            switch store.settings.speechEngine {
            case .local: localSettings
            case .cloud: cloudSettings
            case .api: apiSettings
            }
        }
        .confirmModelDelete($toDelete)
    }

    private func engineOption(_ engine: SpeechEngine, icon: String, title: String, detail: String) -> some View {
        let on = store.settings.speechEngine == engine
        return Button { select(engine) } label: {
            HStack(alignment: .top, spacing: 12) {
                Icon(icon, 20).foregroundStyle(Theme.ink).padding(.top, 1)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(Theme.sans(15, .medium)).foregroundStyle(Theme.ink)
                    Text(detail).font(Theme.sans(13.5)).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
                Icon(on ? "checkmark.circle.fill" : "circle", 18).foregroundStyle(on ? Theme.ink : Theme.switchOff)
            }
            .padding(16).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .background(RoundedRectangle(cornerRadius: Theme.Radius.lg).fill(Theme.card))
            .overlay(RoundedRectangle(cornerRadius: Theme.Radius.lg).strokeBorder(on ? Theme.ink : Theme.line, lineWidth: on ? 1.5 : 1))
            .contentShape(Rectangle())
        }.buttonStyle(.press).pointer()
    }

    private func select(_ engine: SpeechEngine) {
        guard store.settings.speechEngine != engine else { return }
        store.settings.speechEngine = engine
        // Only keep the local speech server running while it is the engine in use.
        if engine == .local, let m = WhisperModel.all.first(where: { $0.id == store.settings.model }) { WhisperServer.shared.ensure(model: m) }
        else { WhisperServer.shared.stop() }
    }

    private var cloudSettings: some View {
        VStack(alignment: .leading, spacing: 14) {
            Card {
                SettingRow(title: "Groq API key", detail: "Stored on this Mac. Create one at console.groq.com/keys.") {
                    SecureField("gsk_…", text: $store.settings.groqKey).textFieldStyle(.roundedBorder).frame(width: 260)
                }
                SettingRow(title: "Model", detail: "Turbo is faster; Large v3 is the most accurate.", last: true) {
                    Dropdown(selection: $store.settings.groqModel, options: CloudSpeech.models.map { ($0.id, $0.title) }, width: 260)
                }
            }
            if store.settings.groqKey.isEmpty {
                Text("Add a key to start using cloud transcription. Until then dictation will show an error.").font(Theme.sans(13)).foregroundStyle(Theme.muted)
            }
        }
    }

    private var apiSettings: some View {
        let s = store.settings, service = s.speechService, shared = s.sharesAIKey(service)
        return VStack(alignment: .leading, spacing: 14) {
            Card {
                SettingRow(title: "Service", detail: "Gets your audio and sends back the words. No summary, no rewriting.") {
                    Dropdown(selection: $store.settings.speechService, options: SpeechService.aiServices.map { ($0, $0.title) }, width: 260)
                }
                if service == .custom {
                    SettingRow(title: "Server address", detail: "Any server with an OpenAI-style audio/transcriptions address.") {
                        TextField("", text: $store.settings.speechURL, prompt: Text(verbatim: "https://example.com/v1")).textFieldStyle(.roundedBorder).frame(width: 260)
                    }
                }
                SettingRow(title: "API key", detail: service == .custom ? "Only if your server needs one. Stored on this Mac."
                           : shared ? "Uses your \(service.title) key from Settings → AI. Add one here to use a different key."
                           : "Stored on this Mac. Create one at \(service.keyPage).") {
                    SecureField(shared ? "Same as Settings → AI" : service == .custom ? "Optional" : "Paste your key", text: entry(\.speechKeys, service)).textFieldStyle(.roundedBorder).frame(width: 260)
                }
                SettingRow(title: "Model", detail: modelNote(service), last: true) {
                    if service.models.isEmpty {
                        TextField("whisper-1", text: entry(\.speechModels, service)).textFieldStyle(.roundedBorder).frame(width: 260)
                    } else if service.models.count == 1 {
                        Text(service.models[0].title).font(Theme.sans(14)).foregroundStyle(Theme.ink)
                    } else {
                        Dropdown(selection: Binding(get: { store.settings.speechModel(service) }, set: { store.settings.speechModels[service.rawValue] = $0 }),
                                 options: service.models.map { ($0.id, $0.title) }, width: 260)
                    }
                }
            }
            if !s.cloudSpeechReady {
                Text(service == .custom ? "Add the address and a model to start. Until then dictation will show an error."
                     : "Add a key to start using \(service.title). Until then dictation will show an error.").font(Theme.sans(13)).foregroundStyle(Theme.muted)
            }
        }
    }

    private func modelNote(_ s: SpeechService) -> String {
        switch s {
        case .gemini: return "Transcribe is made for speech to text. The others are general AI models."
        case .openrouter: return "One key for speech models from many companies."
        case .custom: return "The model name your server expects."
        default: return "Made for speech to text."
        }
    }

    /// One service's value in a per-service setting.
    private func entry(_ path: WritableKeyPath<Settings, [String: String]>, _ s: SpeechService) -> Binding<String> {
        Binding(get: { store.settings[keyPath: path][s.rawValue] ?? "" },
                set: { store.settings[keyPath: path][s.rawValue] = $0.isEmpty ? nil : $0 })
    }

    private var localSettings: some View {
        VStack(alignment: .leading, spacing: 22) {
            modelGroup("Whisper", "Runs on your Mac with whisper.cpp. Larger models are more accurate but slower.")
            modelGroup("Parakeet", "NVIDIA Parakeet on the Neural Engine. Very fast, lower battery use.")
            if let e = dl.error { Text(e).font(Theme.sans(12)).foregroundStyle(.red) }
            // The engine ships inside the app; only surface this if it's somehow missing.
            if Transcriber.enginePath == nil {
                Card {
                    SettingRow(title: "whisper.cpp engine not found", detail: "Reinstall Rattle, or run: brew install whisper-cpp", last: true) {
                        Icon("xmark.circle", 16).foregroundStyle(.red)
                    }
                }
            }
        }
    }

    private func modelGroup(_ family: String, _ blurb: String) -> some View {
        let models = WhisperModel.all.filter { $0.family == family }
        return VStack(alignment: .leading, spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text(family).font(Theme.sans(15, .semibold)).foregroundStyle(Theme.ink)
                Text(blurb).font(Theme.sans(13)).foregroundStyle(Theme.muted)
            }.padding(.horizontal, 4)
            Card {
                ForEach(Array(models.enumerated()), id: \.element.id) { i, m in
                    SettingRow(title: m.title, detail: m.blurb + " · " + m.size, last: i == models.count - 1) {
                        modelAction(m)
                    }
                }
            }
        }
    }

    @ViewBuilder private func modelAction(_ m: WhisperModel) -> some View {
        if let p = dl.progress[m.id] {
            HStack(spacing: 8) {
                ProgressView(value: p).frame(width: 90)
                if m.parakeet == nil { Text("\(Int(p * 100))%").font(Theme.sans(12.5)).foregroundStyle(Theme.muted).frame(width: 34, alignment: .trailing) }
            }
        } else if !m.installed {
            PillButton(title: "Download") { dl.download(m) }
        } else if store.settings.model == m.id {
            Label { Text("Active") } icon: { Icon("checkmark.circle.fill", 14) }.font(Theme.sans(12.5, .medium)).foregroundStyle(.green)
                .help("To delete this model, switch to another one first.")
        } else {
            HStack(spacing: 12) {
                PillButton(title: "Use") { store.settings.model = m.id }
                let inUse = store.settings.localModelsInUse.contains(m.id)
                Button { toDelete = m } label: { Icon("trash", 16) }
                    .buttonStyle(.press).pointer().foregroundStyle(Theme.muted)
                    .disabled(inUse).opacity(inUse ? 0.35 : 1)
                    .help(inUse ? "Meetings use this model. Change that in Settings → AI to delete it." : "Delete \(m.title)")
                    .accessibilityLabel("Delete \(m.title)")
            }
        }
    }
}

struct PrivacyTab: View {
    @ObservedObject var store = AppStore.shared
    @ObservedObject var audio = DictationAudio.shared
    @LocalState private var confirm = false
    /// A shorter limit the user picked that would delete audio, waiting for their OK.
    @LocalState private var shorter: AudioKeep?
    @LocalState private var expired: [URL] = []

    private func keep(_ k: AudioKeep) {
        // Off keeps nothing. A timed choice drops what is already older.
        expired = k == .all ? [] : audio.files(olderThan: k.days)
        if expired.isEmpty { store.settings.dictationAudio = k } else { shorter = k }
    }

    var body: some View {
        Card {
            let meetings = store.settings.meetingSpeech.cloud?.service
            if let cloud = store.settings.cloudSpeech {
                SettingRow(title: "Cloud transcription", detail: "Audio is sent to \(cloud.service.name) to be transcribed. Switch to Local in Settings → Model to keep it on this Mac.") { Icon("cloud", 16).foregroundStyle(Theme.muted) }
            } else if let meetings {
                SettingRow(title: "Meetings use the cloud", detail: "Dictation runs on this Mac. Meeting audio is sent to \(meetings.name) to be transcribed. Change that in Settings → AI.") { Icon("cloud", 16).foregroundStyle(Theme.muted) }
            } else {
                SettingRow(title: "Local-only processing", detail: "Transcription runs on-device. No audio or text is sent anywhere.") { Icon("lock.fill", 16).foregroundStyle(Theme.muted) }
            }
            SettingRow(title: "Save dictation audio", detail: "Saved on this Mac, so you can transcribe a dictation again with another model.") {
                Dropdown(selection: Binding(get: { store.settings.dictationAudio }, set: keep), options: AudioKeep.allCases.map { ($0, $0.title) }, width: 160)
            }
            SettingRow(title: "Dictation history", detail: "\(store.history.count) saved on this Mac in Application Support/Rattle.") {
                PillButton(title: "Clear") { confirm = true }
            }
            SettingRow(title: "Open data folder", detail: "History, dictionary, snippets and models.", last: true) {
                PillButton(title: "Reveal") { NSWorkspace.shared.open(AppStore.supportDir) }
            }
        }
        .alert("Delete all dictation history?", isPresented: $confirm) {
            Button("Delete", role: .destructive) { store.history = [] }
            Button("Cancel", role: .cancel) {}
        } message: {
            if !audio.ids.isEmpty { Text("Saved dictation audio is deleted too.") }
        }
        .alert("Delete \(expired.count) saved \(expired.count == 1 ? "recording" : "recordings")?", isPresented: Binding(get: { shorter != nil }, set: { if !$0 { shorter = nil } }), presenting: shorter) { k in
            Button("Delete", role: .destructive) { audio.delete(expired); store.settings.dictationAudio = k }
            Button("Cancel", role: .cancel) {}
        } message: { k in
            Text((k.days.map { "They are older than \($0) days. " } ?? "Rattle will stop saving dictation audio. ") + "The text stays in your history, but you won't be able to transcribe these dictations again.")
        }
    }
}

struct NotetakerTab: View {
    @ObservedObject var store = AppStore.shared
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Card {
                SettingRow(title: "Offer to record calls", detail: "When another app starts using your microphone, like Zoom, Meet, Teams or FaceTime, Rattle asks whether to record it. Nothing records until you click Record.") {
                    Toggle("", isOn: $store.settings.notetakerOfferWhenMicInUse).toggleStyle(ThemeSwitchStyle()).labelsHidden()
                }
                SettingRow(title: "Record call audio", detail: "Capture what your Mac is playing so the other side of a call is transcribed too. macOS asks for System Audio Recording permission the first time.") {
                    Toggle("", isOn: $store.settings.notetakerCaptureSystemAudio).toggleStyle(ThemeSwitchStyle()).labelsHidden()
                }
                SettingRow(title: "Keep the recording", detail: "Save each meeting's audio on this Mac so you can listen back or download it later.") {
                    Toggle("", isOn: $store.settings.notetakerSaveAudio).toggleStyle(ThemeSwitchStyle()).labelsHidden()
                }
                SettingRow(title: "Write notes automatically", detail: "When a recording ends, summarize it with your AI model (title, summary, decisions, action items).", last: true) {
                    Toggle("", isOn: $store.settings.notetakerSummaries).toggleStyle(ThemeSwitchStyle()).labelsHidden()
                }
            }
            Text("Choose the transcription and summary models in Settings → AI. Only the transcript text is sent to your AI model, and with a local model it never leaves this Mac.")
                .font(Theme.sans(12.5)).foregroundStyle(Theme.muted)
        }
    }
}

struct AITab: View {
    @ObservedObject var store = AppStore.shared
    @LocalState private var models: [String] = []
    @LocalState private var status: String = ""
    @LocalState private var testing = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Meeting summaries and Transforms use any OpenAI-compatible server. Rattle defaults to LM Studio running on this Mac.")
                .font(Theme.sans(13.5)).foregroundStyle(Theme.muted)
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    preset("LM Studio", "http://localhost:1234/v1")
                    preset("Ollama", "http://localhost:11434/v1")
                    preset("OpenAI", "https://api.openai.com/v1")
                    preset("Gemini", "https://generativelanguage.googleapis.com/v1beta/openai")
                }
                HStack(spacing: 8) {
                    preset("Groq", "https://api.groq.com/openai/v1")
                    preset("Mistral", "https://api.mistral.ai/v1")
                    preset("OpenRouter", "https://openrouter.ai/api/v1")
                }
            }
            Card {
                SettingRow(title: "Server URL", detail: "OpenAI-compatible base URL.") {
                    TextField("http://localhost:1234/v1", text: $store.settings.llmBaseURL).textFieldStyle(.roundedBorder).frame(width: 260)
                }
                SettingRow(title: "Model", detail: store.settings.llmModel.isEmpty ? "Automatic: uses the first model the server offers." : store.settings.llmModel) {
                    Dropdown(selection: $store.settings.llmModel,
                             options: [("", "Automatic")]
                                + (!store.settings.llmModel.isEmpty && !models.contains(store.settings.llmModel) ? [(store.settings.llmModel, store.settings.llmModel)] : [])
                                + models.map { ($0, $0) },
                             width: 260)
                }
                SettingRow(title: "API key", detail: "Only needed for hosted services. Stored on this Mac.", last: true) {
                    SecureField("Optional", text: $store.settings.llmKey).textFieldStyle(.roundedBorder).frame(width: 260)
                }
            }
            HStack(spacing: 12) {
                PillButton(title: testing ? "Testing…" : "Test connection", prominent: true) { test() }.disabled(testing)
                Text(status).font(Theme.sans(13)).foregroundStyle(status.hasPrefix("Connected") ? .green : Theme.muted)
            }
            Text("Meetings").font(Theme.sans(15, .medium)).foregroundStyle(Theme.ink).padding(.top, 6)
            Card {
                SettingRow(title: "Transcription model", detail: "Speech model that writes meeting transcripts. Hosted models use the key you added in Settings → Model.") {
                    Dropdown(selection: $store.settings.meetingSpeechModel, options: speechOptions, width: 260)
                }
                SettingRow(title: "Summary model", detail: store.settings.summaryModel.isEmpty ? "Uses the model above." : "Writes meeting notes. Transforms keep using the model above.") {
                    Dropdown(selection: $store.settings.summaryModel,
                             options: [("", "Same as AI model")]
                                + (!store.settings.summaryModel.isEmpty && !models.contains(store.settings.summaryModel) ? [(store.settings.summaryModel, store.settings.summaryModel)] : [])
                                + models.map { ($0, $0) },
                             width: 260)
                }
                SettingRow(title: "Summarize from audio", detail: GeminiAudio.supports(store.settings)
                           ? "Sends the meeting recording to Gemini instead of the transcript. Needs Keep the recording on in Settings → Meetings; meetings without a recording use the transcript."
                           : "Only works with Gemini. Other AI servers summarize the transcript.", last: true) {
                    Toggle("", isOn: $store.settings.summaryFromAudio).toggleStyle(ThemeSwitchStyle()).labelsHidden()
                }
            }
            Text("Running LM Studio? Start its server from the Developer tab or with: lms server start")
                .font(Theme.sans(12.5)).foregroundStyle(Theme.muted)
        }
        .onAppear { test() }
    }

    private var speechOptions: [(value: String, title: String)] {
        let s = store.settings
        let dictation = s.cloudSpeech.map { c in c.service.models.first { $0.id == c.model }?.title ?? c.model }
            ?? WhisperModel.all.first { $0.id == s.model }?.title ?? s.model
        // Only the AI services that are set up, plus the one in use even if its key was removed.
        var api = s.apiSpeechChoices
        if s.meetingSpeechModel.hasPrefix("api:"), !api.contains(where: { $0.value == s.meetingSpeechModel }), let c = s.meetingSpeech.cloud { api.append((s.meetingSpeechModel, c.title)) }
        return [("", "Same as dictation (\(dictation))")]
            + WhisperModel.all.map { ("local:\($0.id)", "Local · \($0.title)" + ($0.installed ? "" : " (not downloaded)")) }
            + CloudSpeech.models.map { ("cloud:\($0.id)", "Groq · \($0.title)") }
            + api
    }

    private func preset(_ name: String, _ url: String) -> some View {
        PillButton(title: name) { store.settings.llmBaseURL = url; store.settings.llmModel = ""; test() }
    }

    private func test() {
        testing = true; status = ""
        Task {
            do {
                let m = try await LLM.models(LLM.Config(store.settings))
                models = m
                status = m.isEmpty ? "Connected, but no model is loaded." : "Connected · \(m.count) model\(m.count == 1 ? "" : "s") available"
            } catch { status = error.localizedDescription }
            testing = false
        }
    }
}
