import SwiftUI

/// Works out how much disk space Rattle uses and what it goes on.
enum Storage {
    struct Usage: Equatable, Sendable {
        /// Bytes by model id, for models that are on disk.
        var models: [String: Int64] = [:]
        var recordings: Int64 = 0
        var recordingCount = 0
        /// Saved dictation audio.
        var dictations: Int64 = 0
        var dictationCount = 0
        /// Dictations, meetings, notes, dictionary, snippets and settings.
        var data: Int64 = 0
        var app: Int64 = 0
        var caches: Int64 = 0
        /// Whatever else is in the data folder, such as backups and website icons.
        var other: Int64 = 0

        var modelTotal: Int64 { models.values.reduce(0, +) }
        var rest: Int64 { data + app + caches + other }
        var total: Int64 { modelTotal + recordings + dictations + rest }
    }

    private static let dataFiles = ["history", "history-deleted", "meetings", "notes", "folders", "dictionary", "snippets", "transforms",
                                    "learned-fixes", "settings", "bridge-activity"].map { $0 + ".json" } + ["scratchpad.txt"]

    /// Everything Rattle keeps on this Mac. Reads file sizes only; slow enough on a big folder to run off the main thread.
    static func measure() -> Usage {
        let library = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0]
        let id = Bundle.main.bundleIdentifier ?? "com.rattle.app"
        return measure(support: AppStore.supportDir,
                       models: Dictionary(uniqueKeysWithValues: WhisperModel.all.filter(\.installed).map { ($0.id, $0.storedAt) }),
                       app: Bundle.main.bundleURL,
                       caches: ["Caches", "HTTPStorages"].map { library.appendingPathComponent($0).appendingPathComponent(id) })
    }

    static func measure(support: URL, models: [String: URL], app: URL, caches: [URL]) -> Usage {
        var u = Usage()
        u.models = models.mapValues(ModelStore.size).filter { $0.value > 0 }
        let clips = recordings(in: support.appendingPathComponent("Recordings"))
        u.recordings = size(clips); u.recordingCount = clips.count
        let spoken = recordings(in: support.appendingPathComponent(DictationAudio.folder))
        u.dictations = size(spoken); u.dictationCount = spoken.count
        u.data = size(dataFiles.map { support.appendingPathComponent($0) })
        u.app = ModelStore.size(of: app)
        u.caches = size(caches)
        let modelsHere = models.filter { $0.value.path.hasPrefix(support.path + "/") }.keys.reduce(0) { $0 + (u.models[$1] ?? 0) }
        u.other = max(0, ModelStore.size(of: support) - modelsHere - u.recordings - u.dictations - u.data)
        return u
    }

    /// Saved meeting (or dictation) audio, leaving out meetings whose audio is still being written or read.
    static func recordings(in dir: URL = AppStore.recordingsDir, keeping busy: Set<UUID> = []) -> [URL] {
        let keep = Set(busy.map { $0.uuidString + ".m4a" })
        return ((try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? [])
            .filter { $0.pathExtension == "m4a" && !keep.contains($0.lastPathComponent) }
    }

    static func size(_ files: [URL]) -> Int64 { files.reduce(0) { $0 + ModelStore.size(of: $1) } }

    static func text(_ bytes: Int64) -> String { ByteCountFormatter.string(fromByteCount: bytes, countStyle: .file) }

    /// Space macOS says is available on the disk that holds Rattle's data.
    static func free() -> Int64? {
        try? AppStore.supportDir.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]).volumeAvailableCapacityForImportantUsage
    }
}

struct StorageTab: View {
    @ObservedObject var store = AppStore.shared
    @ObservedObject var dl = ModelDownloader.shared
    @LocalState private var usage: Storage.Usage?
    @LocalState private var free: Int64?
    @LocalState private var modelToDelete: WhisperModel?
    @LocalState private var clips: [URL] = []
    @LocalState private var confirmRecordings = false
    @LocalState private var cleanup: DictationCleanup?
    @LocalState private var spoken: [URL] = []
    @LocalState private var nothingToClean: String?
    @LocalState private var error: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 28) {
            if let u = usage {
                overview(u)
                if !u.models.isEmpty { models(u) }
                if u.dictationCount > 0 { dictations(u) }
                if u.recordingCount > 0 { recordings(u) }
                rest(u)
                if let e = error ?? dl.error { Text(e).font(Theme.sans(13)).foregroundStyle(.red) }
            } else {
                Text("Calculating…").font(Theme.sans(15)).foregroundStyle(Theme.muted)
            }
        }
        // Measures when the page opens, and again whenever a model download starts or ends.
        .task(id: Set(dl.progress.keys)) { await measure() }
        .confirmModelDelete($modelToDelete) { await measure() }
        .alert("Delete all meeting recordings?", isPresented: $confirmRecordings) {
            Button("Delete", role: .destructive) { deleteRecordings() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("This frees \(Storage.text(Storage.size(clips))) on this Mac. Transcripts and summaries stay, but you won't be able to play these meetings again.")
        }
        .alert("Delete \(spoken.count) dictation \(spoken.count == 1 ? "recording" : "recordings")?", isPresented: Binding(get: { cleanup != nil }, set: { if !$0 { cleanup = nil } }), presenting: cleanup) { _ in
            Button("Delete", role: .destructive) {
                let failed = DictationAudio.shared.delete(spoken)
                if failed > 0 { error = "Couldn't delete \(failed) of the recordings." }
                Task { await measure() }
            }
            Button("Cancel", role: .cancel) {}
        } message: { c in
            Text("This frees \(Storage.text(Storage.size(spoken))) on this Mac\(c.keepDays.map { " and keeps the last \($0) days" } ?? ""). The text stays in your history, but you won't be able to transcribe these dictations again.")
        }
    }

    /// Finds what this clean-up would delete, and asks first.
    private func pick(_ c: DictationCleanup) {
        spoken = DictationAudio.shared.files(olderThan: c.keepDays)
        error = nil
        nothingToClean = spoken.isEmpty ? "Nothing to delete. All of them are from the last \(c.keepDays ?? 0) days." : nil
        if !spoken.isEmpty { cleanup = c }
    }

    private func measure() async {
        let found = await Task.detached(priority: .userInitiated) { (Storage.measure(), Storage.free()) }.value
        usage = found.0; free = found.1
    }

    private func deleteRecordings() {
        error = NotetakerController.shared.deleteRecordings()
        Task { await measure() }
    }

    // MARK: Overview

    private func overview(_ u: Storage.Usage) -> some View {
        let parts: [(String, Int64, Color)] = [("Speech models", u.modelTotal, Theme.ink), ("Recordings", u.recordings + u.dictations, Theme.muted), ("Everything else", u.rest, Theme.switchOff)]
            .filter { $0.1 > 0 }
        return VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .firstTextBaseline) {
                Text(Storage.text(u.total)).font(Theme.sans(28, .semibold)).foregroundStyle(Theme.ink)
                Text("used by Rattle").font(Theme.sans(15)).foregroundStyle(Theme.muted)
                Spacer()
                if let free { Text("\(Storage.text(free)) free on this Mac").font(Theme.sans(15)).foregroundStyle(Theme.muted) }
            }
            GeometryReader { g in
                let gaps = CGFloat(parts.count - 1) * 2, least: CGFloat = 4
                let room = g.size.width - gaps - least * CGFloat(parts.count)
                HStack(spacing: 2) {
                    ForEach(parts, id: \.0) { p in
                        Rectangle().fill(p.2).frame(width: least + max(0, room) * CGFloat(Double(p.1) / Double(max(u.total, 1))))
                    }
                }.clipShape(RoundedRectangle(cornerRadius: Theme.Radius.xs))
            }.frame(height: 12).accessibilityHidden(true)
            HStack(spacing: 20) {
                ForEach(parts, id: \.0) { p in
                    HStack(spacing: 7) {
                        Circle().fill(p.2).frame(width: 8, height: 8)
                        Text(p.0).foregroundStyle(Theme.ink)
                        Text(Storage.text(p.1)).foregroundStyle(Theme.muted)
                    }.font(Theme.sans(13)).accessibilityElement(children: .combine)
                }
            }
        }
        .padding(20)
        .background(RoundedRectangle(cornerRadius: Theme.Radius.lg).fill(Theme.card))
    }

    // MARK: What takes the space

    private func models(_ u: Storage.Usage) -> some View {
        let list = WhisperModel.all.filter { u.models[$0.id] != nil }.sorted { u.models[$0.id]! > u.models[$1.id]! }
        let inUse = store.settings.localModelsInUse
        return section("Speech models") {
            ForEach(Array(list.enumerated()), id: \.element.id) { i, m in
                let used = inUse.contains(m.id)
                row(m.title, use(m), u.models[m.id]!, last: i == list.count - 1) {
                    trash("Delete \(m.title)", disabled: used, why: "This model is in use. Switch to another one first.") { error = nil; modelToDelete = m }
                }
            }
        }
    }

    private func use(_ m: WhisperModel) -> String {
        let s = store.settings
        let dictation = s.speechEngine == .local && s.model == m.id, meetings = s.meetingSpeechModel == "local:" + m.id
        switch (dictation, meetings) {
        case (true, true): return "In use for dictation and meetings"
        case (true, false): return "In use for dictation"
        case (false, true): return "In use for meetings"
        default: return "Not in use"
        }
    }

    private func recordings(_ u: Storage.Usage) -> some View {
        section("Meeting recordings") {
            row("\(u.recordingCount) \(u.recordingCount == 1 ? "recording" : "recordings")", "Audio only. Transcripts and summaries are separate.", u.recordings, last: true) {
                trash("Delete all meeting recordings") {
                    error = nil
                    clips = NotetakerController.shared.deletableRecordings()
                    if clips.isEmpty { error = "This recording is still in use. Try again when the meeting is finished." } else { confirmRecordings = true }
                }
            }
        }
    }

    private func dictations(_ u: Storage.Usage) -> some View {
        section("Dictation recordings") {
            row("\(u.dictationCount) \(u.dictationCount == 1 ? "recording" : "recordings")", "Audio only. The text in your history is separate.", u.dictations) { EmptyView() }
            SettingRow(title: "Clean up", detail: nothingToClean ?? "Deletes older recordings now. You'll be asked first.", last: true) {
                Dropdown<DictationCleanup?>(selection: Binding(get: { nil }, set: { if let c = $0 { pick(c) } }),
                                            options: [(nil, "Choose…")] + DictationCleanup.allCases.map { ($0, $0.title) }, width: 180)
            }
        }
    }

    private func rest(_ u: Storage.Usage) -> some View {
        section("Everything else") {
            row("Rattle app", "Includes the speech engine", u.app) { EmptyView() }
            if u.caches > 0 { row("Temporary files", "macOS clears these when space runs low", u.caches) { EmptyView() } }
            row("Your data", "Dictations, meetings, notes, dictionary and settings", u.data, last: u.other == 0) { EmptyView() }
            if u.other > 0 { row("Other files", "Backups and website icons in Rattle's data folder", u.other, last: true) { EmptyView() } }
        }
    }

    private func section<C: View>(_ title: String, @ViewBuilder _ rows: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(Theme.sans(15, .semibold)).foregroundStyle(Theme.ink).padding(.horizontal, 4)
            Card { rows() }
        }
    }

    /// A row with its size, and a fixed slot after it so sizes line up whether or not the row can be deleted.
    private func row<A: View>(_ title: String, _ detail: String, _ bytes: Int64, last: Bool = false, @ViewBuilder action: () -> A) -> some View {
        SettingRow(title: title, detail: detail, last: last) {
            HStack(spacing: 14) {
                Text(Storage.text(bytes)).font(Theme.sans(15, .medium)).monospacedDigit().foregroundStyle(Theme.ink)
                ZStack { action() }.frame(width: 16, height: 16)
            }
        }
    }

    private func trash(_ label: String, disabled: Bool = false, why: String = "", action: @escaping () -> Void) -> some View {
        Button(action: action) { Icon("trash", 16) }
            .buttonStyle(.press).pointer().foregroundStyle(Theme.muted)
            .disabled(disabled).opacity(disabled ? 0.35 : 1)
            .help(disabled ? why : label).accessibilityLabel(label)
    }
}

extension View {
    /// Asks before deleting a downloaded model, then deletes it and runs `then`.
    func confirmModelDelete(_ model: Binding<WhisperModel?>, then: @escaping @MainActor () async -> Void = {}) -> some View {
        alert("Delete \(model.wrappedValue?.title ?? "model")?", isPresented: Binding(get: { model.wrappedValue != nil }, set: { if !$0 { model.wrappedValue = nil } }), presenting: model.wrappedValue) { m in
            Button("Delete", role: .destructive) {
                let deletion = ModelDownloader.shared.delete(m)
                Task { await deletion?.value; await then() }
            }
            Button("Cancel", role: .cancel) {}
        } message: { m in
            Text("This frees \(Storage.text(ModelStore.size(of: m.storedAt))) on this Mac. To use this model again you'll need to download it again.")
        }
    }
}
