import Foundation
import CoreAudio
import AudioToolbox
import AVFoundation

/// Captures everything the Mac is playing (the other side of a call) using a Core Audio process tap (macOS 14.4+).
/// Output is 16 kHz mono Float32, same as the microphone path.
final class SystemAudioTap {
    private var tapID = AudioObjectID(kAudioObjectUnknown)
    private var aggID = AudioObjectID(kAudioObjectUnknown)
    private var procID: AudioDeviceIOProcID?
    private let lock = NSLock()
    private var samples: [Float] = []
    private var format = AudioStreamBasicDescription()
    private let queue = DispatchQueue(label: "rattle.systemtap", qos: .userInitiated)
    private(set) var running = false

    struct TapError: LocalizedError { let message: String; var errorDescription: String? { message } }

    func start() throws {
        let desc = CATapDescription(stereoGlobalTapButExcludeProcesses: [])
        desc.name = "Rattle System Audio"
        desc.uuid = UUID()
        desc.isPrivate = true
        desc.muteBehavior = .unmuted

        var status = AudioHardwareCreateProcessTap(desc, &tapID)
        guard status == noErr else { throw TapError(message: "Couldn't start system audio capture (error \(status)). Allow System Audio Recording for Rattle in System Settings → Privacy & Security.") }

        var addr = AudioObjectPropertyAddress(mSelector: kAudioTapPropertyFormat, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        var size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
        status = AudioObjectGetPropertyData(tapID, &addr, 0, nil, &size, &format)
        guard status == noErr, format.mSampleRate > 0 else { stop(); throw TapError(message: "Couldn't read the system audio format (error \(status)).") }

        var agg: [String: Any] = [
            kAudioAggregateDeviceNameKey: "Rattle Aggregate",
            kAudioAggregateDeviceUIDKey: UUID().uuidString,
            kAudioAggregateDeviceIsPrivateKey: true,
            kAudioAggregateDeviceTapAutoStartKey: true,
            kAudioAggregateDeviceTapListKey: [[kAudioSubTapUIDKey: desc.uuid.uuidString, kAudioSubTapDriftCompensationKey: true]],
        ]
        if let uid = Self.defaultOutputUID() {
            agg[kAudioAggregateDeviceMainSubDeviceKey] = uid
            agg[kAudioAggregateDeviceSubDeviceListKey] = [[kAudioSubDeviceUIDKey: uid]]
        }
        status = AudioHardwareCreateAggregateDevice(agg as CFDictionary, &aggID)
        guard status == noErr else { stop(); throw TapError(message: "Couldn't create the capture device (error \(status)).") }

        let fmt = format
        status = AudioDeviceCreateIOProcIDWithBlock(&procID, aggID, queue) { [weak self] _, inData, _, _, _ in
            self?.process(inData, fmt)
        }
        guard status == noErr else { stop(); throw TapError(message: "Couldn't attach to system audio (error \(status)).") }
        status = AudioDeviceStart(aggID, procID)
        guard status == noErr else { stop(); throw TapError(message: "Couldn't start system audio (error \(status)).") }
        running = true
    }

    func stop() {
        if aggID != kAudioObjectUnknown {
            if let p = procID { AudioDeviceStop(aggID, p); AudioDeviceDestroyIOProcID(aggID, p) }
            AudioHardwareDestroyAggregateDevice(aggID)
        }
        if tapID != kAudioObjectUnknown { AudioHardwareDestroyProcessTap(tapID) }
        procID = nil; aggID = AudioObjectID(kAudioObjectUnknown); tapID = AudioObjectID(kAudioObjectUnknown)
        running = false
    }

    func drain() -> [Float] {
        lock.lock(); defer { lock.unlock() }
        let out = samples; samples = []; return out
    }

    private func process(_ input: UnsafePointer<AudioBufferList>, _ fmt: AudioStreamBasicDescription) {
        let list = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: input))
        let nonInterleaved = fmt.mFormatFlags & kAudioFormatFlagIsNonInterleaved != 0
        let channels = max(1, Int(fmt.mChannelsPerFrame))
        var mono: [Float] = []
        if nonInterleaved {
            guard let first = list.first, let base = first.mData else { return }
            let frames = Int(first.mDataByteSize) / MemoryLayout<Float>.size
            mono = [Float](repeating: 0, count: frames)
            var used = 0
            for b in list {
                guard let d = b.mData?.assumingMemoryBound(to: Float.self) else { continue }
                let n = min(frames, Int(b.mDataByteSize) / MemoryLayout<Float>.size)
                for i in 0..<n { mono[i] += d[i] }
                used += 1
            }
            _ = base
            if used > 1 { let k = 1 / Float(used); for i in 0..<frames { mono[i] *= k } }
        } else {
            guard let b = list.first, let d = b.mData?.assumingMemoryBound(to: Float.self) else { return }
            let frames = Int(b.mDataByteSize) / MemoryLayout<Float>.size / channels
            mono = [Float](repeating: 0, count: frames)
            for f in 0..<frames {
                var sum: Float = 0
                for c in 0..<channels { sum += d[f * channels + c] }
                mono[f] = sum / Float(channels)
            }
        }
        let out = Self.resample(mono, from: fmt.mSampleRate)
        lock.lock(); samples.append(contentsOf: out); lock.unlock()
    }

    /// Box-filter decimation to 16 kHz (cheap, good enough for speech recognition).
    private static func resample(_ x: [Float], from rate: Double) -> [Float] {
        if rate == 16000 { return x }
        let step = rate / 16000
        var out: [Float] = []
        out.reserveCapacity(Int(Double(x.count) / step) + 1)
        var pos = 0.0
        while Int(pos + step) <= x.count - 1 {
            let a = Int(pos), b = max(a + 1, Int(pos + step))
            var s: Float = 0
            for i in a..<b { s += x[i] }
            out.append(s / Float(b - a))
            pos += step
        }
        return out
    }

    private static func defaultOutputUID() -> String? {
        var addr = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultOutputDevice, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        var dev = AudioDeviceID(0)
        var size = UInt32(MemoryLayout<AudioDeviceID>.size)
        guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &size, &dev) == noErr else { return nil }
        var uidAddr = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyDeviceUID, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        var cf: Unmanaged<CFString>?
        var s2 = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
        guard AudioObjectGetPropertyData(dev, &uidAddr, 0, nil, &s2, &cf) == noErr, let u = cf else { return nil }
        return u.takeRetainedValue() as String
    }
}

/// Writes the meeting's mic + call audio, mixed to one track, to an AAC file as it's recorded.
final class MeetingAudioWriter {
    private var file: AVAudioFile?
    private let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16000, channels: 1, interleaved: false)!

    init?(url: URL) {
        let settings: [String: Any] = [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 16000, AVNumberOfChannelsKey: 1]
        guard let f = try? AVAudioFile(forWriting: url, settings: settings, commonFormat: .pcmFormatFloat32, interleaved: false) else { return nil }
        file = f
    }

    func append(mic: [Float], system: [Float]) {
        let n = max(mic.count, system.count)
        guard n > 0, let file, let buf = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(n)), let ch = buf.floatChannelData?[0] else { return }
        for i in 0..<n { ch[i] = max(-1, min(1, (i < mic.count ? mic[i] : 0) + (i < system.count ? system[i] : 0))) }
        buf.frameLength = AVAudioFrameCount(n)
        try? file.write(from: buf)
    }

    /// AVAudioFile finalizes the file when released.
    func close() { file = nil }
}

/// Plays back a saved meeting recording.
@MainActor
final class MeetingPlayer: ObservableObject {
    static let shared = MeetingPlayer()
    @Published private(set) var meetingID: UUID?
    @Published private(set) var playing = false
    @Published private(set) var time: TimeInterval = 0
    @Published private(set) var duration: TimeInterval = 0
    private var player: AVAudioPlayer?
    private var ticker: Timer?

    func toggle(_ m: Meeting) {
        if meetingID == m.id, let player {
            if player.isPlaying { pause() } else { resume() }
        } else { play(m, from: 0) }
    }

    func play(_ m: Meeting, from t: TimeInterval) {
        if meetingID != m.id {
            stop()
            guard let url = m.audioURL, let p = try? AVAudioPlayer(contentsOf: url) else { return }
            p.prepareToPlay()
            player = p; meetingID = m.id; duration = p.duration
        }
        seek(to: t)
        resume()
    }

    func seek(to t: TimeInterval) {
        guard let player else { return }
        player.currentTime = max(0, min(t, player.duration))
        time = player.currentTime
    }

    func stop() {
        pause()
        player = nil; meetingID = nil; time = 0; duration = 0
    }

    private func resume() {
        guard let player else { return }
        player.play(); playing = true
        ticker?.invalidate()
        ticker = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
            Task { @MainActor in
                guard let self, let p = self.player else { return }
                self.time = p.currentTime
                if !p.isPlaying { self.playing = false; self.ticker?.invalidate() }
            }
        }
    }

    private func pause() {
        player?.pause(); playing = false
        ticker?.invalidate(); ticker = nil
    }
}

@MainActor
final class NotetakerController: ObservableObject {
    static let shared = NotetakerController()
    enum State: Equatable { case idle, recording, finishing }

    @Published var state: State = .idle
    @Published var elapsed: TimeInterval = 0
    @Published var liveLines: [TranscriptLine] = []
    @Published var warning: String?
    @Published var selectedID: UUID?
    @Published var summarizingID: UUID?
    @Published var answer: String?
    @Published var asking = false

    private let mic = AudioRecorder()
    private let tap = SystemAudioTap()
    private var recording: MeetingAudioWriter?
    private var meetingID = UUID()
    private var startedAt = Date()
    private var lastFlushOffset: TimeInterval = 0
    private var ticker: Timer?
    private var chunker: Timer?
    private var chain: Task<Void, Never>?
    private var usingSystemAudio = false
    private var store: AppStore { .shared }
    /// Set when the meeting was started from the browser extension.
    @Published private(set) var participants: [String] = []
    private var sourceTitle: String?
    private var sourceURL: String?
    /// Who the meeting page showed speaking, and when. Names the "Others" lines.
    private var speakerEvents: [(name: String, at: Date)] = []

    var currentMeetingID: UUID { meetingID }
    var startedAtDate: Date { startedAt }
    var currentTitle: String { sourceTitle ?? Self.defaultTitle(startedAt) }

    private let chunkSeconds: TimeInterval = 20

    var tapNote: String { usingSystemAudio ? "Mic + call audio" : "Mic only" }

    func toggle() {
        if state == .recording { Task { await stop() } } else if state == .idle { start() }
    }

    func start(title: String? = nil, url: String? = nil, participants: [String] = []) {
        guard state == .idle else { return }
        guard Permissions.micGranted else {
            Permissions.requestMic { _ in }
            warning = "Allow microphone access, then start the meeting again."
            return
        }
        warning = nil; answer = nil
        liveLines = []; elapsed = 0; lastFlushOffset = 0
        do { try mic.start(deviceUID: store.settings.micUID) } catch { warning = error.localizedDescription; return }
        usingSystemAudio = false
        if store.settings.notetakerCaptureSystemAudio {
            do { try tap.start(); usingSystemAudio = true }
            catch { warning = "Recording your microphone only. \(error.localizedDescription)" }
        }
        meetingID = UUID()
        sourceTitle = Self.meetingTitle(fromPage: title)
        sourceURL = url
        self.participants = Self.cleanNames(participants)
        speakerEvents = []
        recording = store.settings.notetakerSaveAudio ? MeetingAudioWriter(url: AppStore.recordingsDir.appendingPathComponent("\(meetingID.uuidString).m4a")) : nil
        startedAt = Date()
        state = .recording
        ticker = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
            Task { @MainActor in guard let self else { return }; self.elapsed = Date().timeIntervalSince(self.startedAt) }
        }
        chunker = Timer.scheduledTimer(withTimeInterval: chunkSeconds, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.enqueueFlush() }
        }
    }

    private func enqueueFlush() {
        let m = mic.drain()
        let s = usingSystemAudio ? tap.drain() : []
        recording?.append(mic: m, system: s)
        let offset = lastFlushOffset
        lastFlushOffset = Date().timeIntervalSince(startedAt)
        let previous = chain
        chain = Task { [weak self] in
            await previous?.value
            await self?.transcribe(mic: m, system: s, offset: offset)
        }
    }

    /// New details from the meeting page while recording.
    func updateFromBrowser(title: String?, participants: [String]?, speaking: [(String, Date)]) {
        guard state == .recording else { return }
        if let t = Self.meetingTitle(fromPage: title) { sourceTitle = t }
        if let p = participants {
            // Keep everyone who was ever in the call, in the order they first appeared.
            for name in Self.cleanNames(p) where !self.participants.contains(name) { self.participants.append(name) }
        }
        speakerEvents += speaking.map { (name: $0.0, at: $0.1) }
    }

    /// The name heard speaking most in a window of the call, if anyone was.
    static func dominantSpeaker(_ events: [(name: String, at: Date)], from start: Date, to end: Date) -> String? {
        var counts: [String: Int] = [:]
        for e in events where e.at >= start && e.at < end { counts[e.name, default: 0] += 1 }
        return counts.max { $0.value != $1.value ? $0.value < $1.value : $0.key > $1.key }?.key
    }

    /// A page title worth keeping as the meeting title. Drops what Meet, Zoom and Teams show when there's no real name.
    static func meetingTitle(fromPage raw: String?) -> String? {
        guard var t = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty else { return nil }
        for prefix in ["Meet - ", "Meet – ", "Google Meet - "] where t.hasPrefix(prefix) { t = String(t.dropFirst(prefix.count)) }
        for suffix in [" | Microsoft Teams", " - Zoom", " | Zoom"] where t.hasSuffix(suffix) { t = String(t.dropLast(suffix.count)) }
        t = t.trimmingCharacters(in: .whitespaces)
        let junk = #"^([a-z]{3}-[a-z]{4}-[a-z]{3}|google meet|meet|zoom|microsoft teams|teams|meeting|calls?|chat)$"#
        if t.isEmpty || t.range(of: junk, options: [.regularExpression, .caseInsensitive]) != nil { return nil }
        return t
    }

    static func cleanNames(_ names: [String]) -> [String] {
        var out: [String] = []
        for n in names {
            let t = n.replacingOccurrences(of: #"\s*\((you|host|me|presenting)\)\s*$"#, with: "", options: [.regularExpression, .caseInsensitive])
                .trimmingCharacters(in: .whitespacesAndNewlines)
            if !t.isEmpty, t.count <= 80, !out.contains(t) { out.append(t) }
        }
        return out
    }

    private func transcribe(mic m: [Float], system s: [Float], offset: TimeInterval) async {
        let window = startedAt.addingTimeInterval(offset)
        let others = Self.dominantSpeaker(speakerEvents, from: window, to: window.addingTimeInterval(chunkSeconds + 2)) ?? "Others"
        for (samples, speaker) in [(m, "You"), (s, others)] {
            guard samples.count > 16000, Self.rms(samples) > 0.004 else { continue }
            let settings = store.settings
            let speech = settings.meetingSpeech
            guard let raw = try? await Transcriber.transcribe(samples: samples, model: speech.model, language: settings.language, vocabulary: store.dictionary.map { $0.replacement ?? $0.word }, cloud: speech.cloud) else {
                warning = speech.cloud.map { "Transcription failed. Check your \($0.service == .custom ? "server" : $0.service.title + " key") and connection in Settings → Model." } ?? "Transcription failed. Check the meeting transcription model in Settings → AI."
                continue
            }
            let text = Self.clean(raw)
            if !text.isEmpty { liveLines.append(TranscriptLine(time: offset, speaker: speaker, text: text)) }
        }
        liveLines.sort { $0.time < $1.time }
        if state == .recording { writeJournal() }
    }

    // MARK: Crash safety
    // While recording, the transcript so far is kept in Recordings/<id>.inprogress.json, rewritten after each chunk.
    // If Rattle quits or crashes before the meeting is stopped, the next launch turns that file into a meeting.

    private static let journalSuffix = ".inprogress.json"
    private var journalURL: URL { AppStore.recordingsDir.appendingPathComponent(meetingID.uuidString + Self.journalSuffix) }
    private var audioFileName: String? { recording == nil ? nil : "\(meetingID.uuidString).m4a" }

    private func writeJournal() {
        guard !liveLines.isEmpty else { return }
        let m = Meeting(id: meetingID, title: currentTitle, date: startedAt, duration: Date().timeIntervalSince(startedAt),
                        lines: liveLines, capturedSystemAudio: usingSystemAudio, audioFile: audioFileName, participants: participants, sourceURL: sourceURL)
        try? StoreFiles.encoder(pretty: false).encode(m).write(to: journalURL, options: .atomic)
    }

    /// Turns transcripts left behind by a meeting that never stopped into saved meetings. Called once at launch.
    static func recoverInterruptedMeetings(into store: AppStore) {
        let fm = FileManager.default
        let dir = AppStore.recordingsDir
        let files = ((try? fm.contentsOfDirectory(atPath: dir.path)) ?? []).filter { $0.hasSuffix(journalSuffix) }
        var recovered: [Meeting] = []
        for name in files {
            let url = dir.appendingPathComponent(name)
            let decoder = JSONDecoder(); decoder.dateDecodingStrategy = .iso8601
            guard let data = try? Data(contentsOf: url), var m = try? decoder.decode(Meeting.self, from: data) else { continue }
            if !m.lines.isEmpty, !store.meetings.contains(where: { $0.id == m.id }) {
                // An AAC file that was never closed can't be played, so only keep the recording if it opens.
                if let a = m.audioFile {
                    let audio = dir.appendingPathComponent(a)
                    if (try? AVAudioFile(forReading: audio)) == nil { try? fm.removeItem(at: audio); m.audioFile = nil }
                }
                m.title += " (recovered)"
                m.summaryError = "Rattle closed before this meeting was stopped. The transcript up to that point was recovered."
                recovered.append(m)
            }
            try? fm.removeItem(at: url)
        }
        guard !recovered.isEmpty else { return }
        store.meetings = (store.meetings + recovered).sorted { $0.date > $1.date }
    }

    func stop() async {
        guard state == .recording else { return }
        state = .finishing
        ticker?.invalidate(); chunker?.invalidate()
        let duration = Date().timeIntervalSince(startedAt)
        let m = mic.stop()
        let s = usingSystemAudio ? tap.drain() : []
        tap.stop()
        recording?.append(mic: m, system: s)
        recording?.close()
        let audioFile = audioFileName
        recording = nil
        let offset = lastFlushOffset
        let previous = chain
        await previous?.value
        await transcribe(mic: m, system: s, offset: offset)

        var meeting = Meeting(id: meetingID, title: currentTitle, date: startedAt, duration: duration, lines: liveLines, capturedSystemAudio: usingSystemAudio, audioFile: audioFile, participants: participants, sourceURL: sourceURL)
        liveLines = []
        state = .idle
        defer { try? FileManager.default.removeItem(at: journalURL) }
        guard !meeting.lines.isEmpty else {
            if let a = audioFile { try? FileManager.default.removeItem(at: AppStore.recordingsDir.appendingPathComponent(a)) }
            warning = "No speech was picked up, so nothing was saved."; return
        }
        store.meetings.insert(meeting, at: 0)
        if let src = meeting.sourceURL {
            let people = meeting.participants.count
            BridgeActivity.shared.log(.meeting, "Saved \(meeting.title)", detail: "\(Int((duration / 60).rounded(.up))) min" + (people > 0 ? " · \(people) people" : "") + " · \(meeting.lines.count) lines",
                                      site: BridgeRouter.site(src))
        }
        selectedID = meeting.id
        if store.settings.notetakerSummaries { await summarize(meeting.id) }
        meeting = store.meetings.first { $0.id == meeting.id } ?? meeting
    }

    func delete(_ id: UUID) {
        if MeetingPlayer.shared.meetingID == id { MeetingPlayer.shared.stop() }
        if let url = store.meetings.first(where: { $0.id == id })?.audioURL { try? FileManager.default.removeItem(at: url) }
        store.meetings.removeAll { $0.id == id }
        if selectedID == id { selectedID = nil }
    }

    /// Saved audio that nothing is writing or reading right now.
    func deletableRecordings() -> [URL] {
        var busy = Set<UUID>()
        if state != .idle { busy.insert(meetingID) }
        if let s = summarizingID { busy.insert(s) }
        return Storage.recordings(keeping: busy)
    }

    /// Deletes meeting audio and keeps the transcripts. Returns what went wrong, if anything did.
    func deleteRecordings() -> String? {
        MeetingPlayer.shared.stop()
        var failed = 0
        for url in deletableRecordings() { do { try FileManager.default.removeItem(at: url) } catch { failed += 1 } }
        objectWillChange.send()
        return failed == 0 ? nil : "Couldn't delete \(failed) of the recordings."
    }

    /// Copies the meeting's recording into ~/Downloads, named after the meeting. Returns the new file.
    @discardableResult
    func downloadAudio(_ m: Meeting) -> URL? {
        guard let src = m.audioURL else { return nil }
        let fm = FileManager.default
        let downloads = fm.urls(for: .downloadsDirectory, in: .userDomainMask)[0]
        var base = m.title.replacingOccurrences(of: #"[/:\\]"#, with: "-", options: .regularExpression).trimmingCharacters(in: .whitespaces)
        if base.isEmpty { base = "Meeting" }
        var dest = downloads.appendingPathComponent("\(base).m4a")
        var n = 2
        while fm.fileExists(atPath: dest.path) { dest = downloads.appendingPathComponent("\(base) \(n).m4a"); n += 1 }
        do { try fm.copyItem(at: src, to: dest); return dest }
        catch { warning = "Couldn't save the recording to Downloads. \(error.localizedDescription)"; return nil }
    }

    func summarize(_ id: UUID) async {
        guard let idx = store.meetings.firstIndex(where: { $0.id == id }) else { return }
        summarizingID = id
        defer { summarizingID = nil }
        let settings = store.settings
        // Gemini can listen to the recording itself; otherwise summarize the transcript.
        let audio = settings.summaryFromAudio && GeminiAudio.supports(settings) ? store.meetings[idx].audioURL.flatMap { FileManager.default.fileExists(atPath: $0.path) ? $0 : nil } : nil
        let source = audio == nil ? "meeting transcript" : "meeting recording"
        let meeting = store.meetings[idx]
        let named = meeting.lines.contains { $0.speaker != "You" && $0.speaker != "Others" }
        let attendees = meeting.participants.isEmpty ? "" : " The attendees were: \(meeting.participants.joined(separator: ", "))."
        let speakers = (audio == nil
            ? (named ? " \"You\" is the person who recorded. Other speakers are named from the meeting app's speaking indicator, which can be off by a few seconds; \"Others\" means nobody was shown speaking."
                     : " \"You\" is the person who recorded; \"Others\" are the remote participants (not separated by person).")
            : " Tell speakers apart by voice where you can, and use names only when they are said aloud.") + attendees
        let system = """
        Act as an expert technical project manager and generate a comprehensive, categorized summary of the provided \(source).\(speakers)
        Follow these strict formatting and style guidelines:
        * Title: The very first line must be `# <short title, max 8 words>`. Nothing comes before it.
        * Categorized Headings: Group the discussion points under 3 to 5 relevant thematic Markdown headings (`##`) based on the meeting's content (e.g., System Architecture, Workflow Decisions, Client Updates, Marketing Strategy).
        * Bullet Points: Use bullet points for all insights and updates under each heading.
        * Concrete & Direct Content: Write concise, high-density sentences. Explicitly state specific client names, exact financial figures, technical tools, UI/UX changes, and explicit decisions made. Do not use florid adjectives or vague, high-level summaries.
        * Zero Fluff: Do not include any introductory setups, greetings, or summary conclusions (e.g., do not start with "Here is the summary of the meeting"). After the title, lead immediately with the first heading.
        * Complete Coverage: Ensure all technical blockers, system rules, business metrics, and workflow optimizations discussed are thoroughly captured without padding.
        Use only what is in the \(source). Do not invent names, figures, dates or commitments. If little was discussed, keep the summary short.
        """
        do {
            let out: String
            if let audio {
                out = try await GeminiAudio.summarize(audio: audio, system: system, prompt: "Summarize this meeting recording.", settings: settings, model: settings.summaryModel, maxTokens: 2000, timeout: 600)
            } else {
                let transcript = Self.transcriptText(store.meetings[idx].lines)
                out = try await LLM.chat(system: system, user: String(transcript.prefix(24000)), settings: settings, model: settings.summaryModel, maxTokens: 2000, timeout: 240)
            }
            guard let i = store.meetings.firstIndex(where: { $0.id == id }) else { return }
            var body = out
            if let first = out.split(separator: "\n", maxSplits: 1, omittingEmptySubsequences: true).first, first.hasPrefix("# ") {
                // Keep a title that came from the meeting page or that the user typed; replace only the placeholder.
                if store.meetings[i].title == Self.defaultTitle(store.meetings[i].date) {
                    store.meetings[i].title = String(first.dropFirst(2)).trimmingCharacters(in: .whitespaces)
                }
                body = out.split(separator: "\n", maxSplits: 1, omittingEmptySubsequences: true).dropFirst().first.map(String.init) ?? ""
            }
            store.meetings[i].summary = body.trimmingCharacters(in: .whitespacesAndNewlines)
            store.meetings[i].summaryError = nil
        } catch {
            if let i = store.meetings.firstIndex(where: { $0.id == id }) { store.meetings[i].summaryError = error.localizedDescription }
        }
    }

    /// "What are my action items this week?" across recent notes.
    func ask(_ question: String) async {
        let q = question.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return }
        asking = true; answer = nil
        defer { asking = false }
        let cutoff = Calendar.current.date(byAdding: .day, value: -30, to: Date())!
        let recent = store.meetings.filter { $0.date > cutoff }.prefix(12)
        guard !recent.isEmpty else { answer = "You don't have any notes from the last 30 days yet."; return }
        let df = DateFormatter(); df.dateStyle = .medium; df.timeStyle = .short
        var context = ""
        for m in recent {
            let body = m.summary.isEmpty ? Self.transcriptText(m.lines).prefix(3000) : Substring(m.summary)
            context += "### \(m.title) (\(df.string(from: m.date)))\n\(body)\n\n"
        }
        let sys = "You answer questions about the user's meeting notes. Today is \(df.string(from: Date())). Answer briefly using only the notes provided; if the answer isn't there, say so."
        do { answer = try await LLM.chat(system: sys, user: "Notes:\n\(String(context.prefix(24000)))\n\nQuestion: \(q)", settings: store.settings, maxTokens: 600) }
        catch { answer = error.localizedDescription }
    }

    // MARK: Helpers
    static func rms(_ x: [Float]) -> Float {
        guard !x.isEmpty else { return 0 }
        var s: Float = 0; for v in x { s += v * v }
        return sqrt(s / Float(x.count))
    }

    static func clean(_ raw: String) -> String {
        var t = raw.replacingOccurrences(of: #"\[[^\]]*\]|\([^)]*\)"#, with: " ", options: .regularExpression)
        t = t.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
        // Whisper hallucinates these on near-silence.
        let junk = #"^(thank you\.?|thanks for watching\.?|thanks\.?|you\.?|bye\.?|\.+)$"#
        if t.range(of: junk, options: [.regularExpression, .caseInsensitive]) != nil { return "" }
        return t
    }

    static func defaultTitle(_ d: Date) -> String {
        let f = DateFormatter(); f.dateFormat = "'Meeting' · MMM d, h:mm a"
        return f.string(from: d)
    }

    static func timestamp(_ t: TimeInterval) -> String {
        let s = Int(t); return s >= 3600 ? String(format: "%d:%02d:%02d", s / 3600, (s % 3600) / 60, s % 60) : String(format: "%d:%02d", s / 60, s % 60)
    }

    static func transcriptText(_ lines: [TranscriptLine]) -> String {
        lines.map { "[\(timestamp($0.time))] \($0.speaker): \($0.text)" }.joined(separator: "\n")
    }
}
