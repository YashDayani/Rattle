import Foundation
import Cocoa
import Combine

// MARK: - Browser context

/// Where the user is typing in the browser, as reported by the Chrome extension.
struct BrowserContext: Equatable {
    struct Field: Equatable {
        var kind: String
        var label: String?
        var before: String
        var after: String
    }
    var url: String
    var title: String
    var host: String
    var field: Field?
    var selection: String?
    /// The site's favicon, shown in the Flow Bar while dictating into the page.
    var icon: NSImage?

    init(url: String, title: String, host: String, field: Field? = nil, selection: String? = nil, icon: NSImage? = nil) {
        self.url = url; self.title = title; self.host = host; self.field = field; self.selection = selection; self.icon = icon
    }

    /// Largest favicon accepted, as base64 text. Chrome's 32px favicons are a few KB.
    static let maxIconDataURL = 48_000

    /// Decodes a `data:image/...;base64,` favicon from the extension. Raster formats only (no SVG), small, and
    /// it must decode as an image; anything else is ignored.
    static func icon(fromDataURL s: String?) -> NSImage? {
        guard let s, s.count <= maxIconDataURL else { return nil }
        let allowed = ["png", "x-icon", "vnd.microsoft.icon", "jpeg", "gif", "webp", "bmp"]
        guard let comma = s.firstIndex(of: ","), allowed.contains(where: { s[..<comma] == "data:image/\($0);base64" }),
              let data = Data(base64Encoded: String(s[s.index(after: comma)...])),
              let image = NSImage(data: data), image.size.width > 0, image.size.height > 0 else { return nil }
        return image
    }

    init?(_ d: [String: Any]?) {
        guard let d, let url = d["url"] as? String else { return nil }
        let host = (d["host"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? URL(string: url)?.host ?? ""
        var field: Field?
        if let f = d["field"] as? [String: Any] {
            field = Field(kind: f["kind"] as? String ?? "input", label: (f["label"] as? String).flatMap { $0.isEmpty ? nil : $0 },
                          before: String((f["before"] as? String ?? "").suffix(1000)), after: String((f["after"] as? String ?? "").prefix(300)))
        }
        let sel = (d["selection"] as? String).flatMap { $0.isEmpty ? nil : String($0.prefix(4000)) }
        self.init(url: url, title: d["title"] as? String ?? "", host: host.lowercased(), field: field, selection: sel,
                  icon: Self.icon(fromDataURL: d["favicon"] as? String))
    }

    /// The site, for history and labels: "mail.google.com" -> "mail.google.com", "www.x.com" -> "x.com".
    var site: String { host.hasPrefix("www.") ? String(host.dropFirst(4)) : host }

    /// A paragraph telling the AI where the text is going.
    var promptNote: String {
        var s = "The text will be typed into a web page: \"\(title)\" (\(site))."
        if let f = field {
            if let label = f.label { s += " The field is labelled \"\(label)\"." }
            if !f.before.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { s += "\nText already in the field before the cursor:\n\"\"\"\n\(f.before)\n\"\"\"" }
            if !f.after.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { s += "\nText after the cursor:\n\"\"\"\n\(f.after)\n\"\"\"" }
        }
        s += "\nUse this only to match the tone, language and format of the place and to continue naturally. Never repeat that existing text in your output."
        return s
    }
}

extension StyleCategory {
    /// The Style category for a website, or nil when the site isn't a known kind.
    static func forHost(_ host: String) -> StyleCategory? {
        let h = host.lowercased()
        func on(_ domains: [String]) -> Bool { domains.contains { h == $0 || h.hasSuffix("." + $0) } }
        if on(["mail.google.com", "outlook.live.com", "outlook.office.com", "outlook.office365.com", "mail.yahoo.com", "app.fastmail.com", "mail.proton.me", "app.hey.com", "mail.superhuman.com"]) { return .email }
        if on(["web.whatsapp.com", "messenger.com", "discord.com", "web.telegram.org", "instagram.com", "signal.org"]) { return .personal }
        if on(["slack.com", "teams.microsoft.com", "teams.live.com", "linear.app", "notion.so", "github.com", "gitlab.com", "atlassian.net", "asana.com", "basecamp.com", "3.basecamp.com", "clickup.com", "linkedin.com", "figma.com", "docs.google.com", "chat.google.com", "zoom.us"]) { return .work }
        return nil
    }
}

/// The latest context from the extension. Only used while a Chromium browser is in front and the context is recent.
@MainActor
final class BrowserContextStore: ObservableObject {
    static let shared = BrowserContextStore()
    /// Published so the Flow Bar can show the site's icon as soon as the extension answers.
    @Published private(set) var latest: (context: BrowserContext, at: Date)?

    static let browsers: Set<String> = ["com.google.chrome", "com.google.chrome.beta", "com.google.chrome.canary", "com.google.chrome.dev",
                                        "org.chromium.chromium", "com.brave.browser", "com.microsoft.edgemac", "company.thebrowser.browser", "com.vivaldi.vivaldi"]

    static func isBrowser(_ bundleID: String?) -> Bool { bundleID.map { browsers.contains($0.lowercased()) } ?? false }

    func update(_ c: BrowserContext, at date: Date = Date()) { latest = (c, date) }

    /// The context for a dictation into `bundleID` that started at `since`: only from a browser, and only if
    /// the extension sent it around or after that moment.
    func context(for bundleID: String?, since: Date) -> BrowserContext? {
        guard Self.isBrowser(bundleID), let l = latest else { return nil }
        return l.at >= since.addingTimeInterval(-10) ? l.context : nil
    }
}

// MARK: - Requests from the extension

struct BridgeError: Error {
    let code: String
    let message: String
}

@MainActor
final class BridgeRouter {
    static let shared = BridgeRouter()
    private var store: AppStore { .shared }
    private var cancellables = Set<AnyCancellable>()

    /// Starts forwarding app state changes to connected extensions.
    func startEvents() {
        guard cancellables.isEmpty else { return }
        DictationController.shared.$phase
            .map { Self.dictationState($0) }
            .removeDuplicates()
            .dropFirst()
            .sink { state in
                MainActor.assumeIsolated {
                    BridgeServer.shared.broadcast("dictation.state", ["dictation": state])
                    // Only ask Chrome for the page when a browser is in front; dictating into Slack shouldn't light up a tab.
                    if state == "listening", BrowserContextStore.isBrowser(NSWorkspace.shared.frontmostApplication?.bundleIdentifier) {
                        BridgeServer.shared.broadcast("context.request")
                    }
                }
            }
            .store(in: &cancellables)
        NotetakerController.shared.$state
            .removeDuplicates()
            .dropFirst()
            .sink { _ in
                // $state fires before the value changes, so read the new state on the next turn.
                DispatchQueue.main.async { MainActor.assumeIsolated { BridgeServer.shared.broadcast("meeting.state", BridgeRouter.shared.meetingState()) } }
            }
            .store(in: &cancellables)
        // Tell connected extensions to pull when history changes; a burst of changes sends one event.
        store.$history
            .dropFirst()
            .debounce(for: .milliseconds(300), scheduler: DispatchQueue.main)
            .sink { _ in
                MainActor.assumeIsolated { BridgeServer.shared.broadcast("history.changed", ["rev": AppStore.shared.lastRev]) }
            }
            .store(in: &cancellables)
    }

    func handle(_ msg: [String: Any], from client: Int32? = nil) async -> [String: Any] {
        let id = msg["id"] ?? NSNull()
        guard let type = msg["type"] as? String else { return Self.failure(id, BridgeError(code: "bad_request", message: "Missing type.")) }
        do {
            let result = try await route(type, msg, client: client)
            return ["id": id, "ok": true, "result": result]
        } catch let e as BridgeError {
            return Self.failure(id, e)
        } catch {
            return Self.failure(id, BridgeError(code: "failed", message: error.localizedDescription))
        }
    }

    private static func failure(_ id: Any, _ e: BridgeError) -> [String: Any] { ["id": id, "ok": false, "code": e.code, "error": e.message] }

    private func route(_ type: String, _ m: [String: Any], client: Int32?) async throws -> [String: Any] {
        switch type {
        case "hello":
            if let client { BridgeServer.shared.markLinked(client, version: m["extensionVersion"] as? String ?? "") }
            return ["appVersion": Updater.shared.currentVersion, "dictation": Self.dictationState(DictationController.shared.phase), "meeting": meetingState()]
        case "context":
            guard let c = BrowserContext(m) else { throw BridgeError(code: "bad_request", message: "A context needs a url.") }
            BrowserContextStore.shared.update(c)
            return ["style": (StyleCategory.forHost(c.host) ?? .other).bridgeName]
        case "dictation.toggle":
            if let c = BrowserContext(m["context"] as? [String: Any]) { BrowserContextStore.shared.update(c) }
            DictationController.shared.toggleFromUI()
            return ["dictation": Self.dictationState(DictationController.shared.phase)]
        case "dictation.cancel":
            if DictationController.shared.isRecording { DictationController.shared.cancel() }
            return [:]
        case "meeting.start": return try startMeeting(m)
        case "meeting.update":
            let nt = NotetakerController.shared
            guard nt.state == .recording else { throw BridgeError(code: "not_recording", message: "No meeting is being recorded.") }
            let speaking = (m["speaking"] as? [[String: Any]] ?? []).compactMap { e -> (String, Date)? in
                guard let name = e["name"] as? String, let at = (e["at"] as? NSNumber)?.doubleValue else { return nil }
                return (name, Date(timeIntervalSince1970: at / 1000))
            }
            nt.updateFromBrowser(title: m["title"] as? String, participants: m["participants"] as? [String], speaking: speaking)
            return [:]
        case "meeting.stop":
            let nt = NotetakerController.shared
            guard nt.state == .recording else { throw BridgeError(code: "not_recording", message: "No meeting is being recorded.") }
            let id = nt.currentMeetingID
            Task { await nt.stop() }
            return ["id": id.uuidString]
        case "meeting.status": return meetingState()
        case "note.create": return try createNote(m)
        case "page.summarize": return try await summarizePage(m)
        case "ask": return try await ask(m)
        case "people.brief": return try await peopleBrief(m)
        case "followup.draft": return try await followUp(m)
        case "history.push":
            let raw = m["records"] as? [[String: Any]] ?? []
            let gone = m["deleted"] as? [[String: Any]] ?? []
            guard raw.count <= Self.maxSyncBatch, gone.count <= Self.maxSyncBatch * 10 else {
                throw BridgeError(code: "bad_request", message: "Send at most \(Self.maxSyncBatch) records at a time.")
            }
            let deleted = gone.compactMap { d -> (id: String, at: Int64)? in
                guard let id = d["id"] as? String, !id.isEmpty, id.count <= 64 else { return nil }
                return (id, (d["at"] as? NSNumber)?.int64Value ?? HistorySync.ms(Date()))
            }
            let records = raw.compactMap(SyncRecord.init)
            store.applyBrowserHistory(records: records, deleted: deleted)
            return ["accepted": records.count, "deleted": deleted.count, "rev": store.lastRev]
        case "history.pull":
            let since = (m["since"] as? NSNumber)?.int64Value ?? 0
            let limit = min(Self.maxSyncBatch, max(1, (m["limit"] as? NSNumber)?.intValue ?? Self.maxSyncBatch))
            return HistorySync.changes(since: since, limit: limit, history: store.history, tombstones: store.historyTombstones).json
        case "prefs":
            if let client, let offers = m["offersMeetings"] as? Bool { BridgeServer.shared.setOffersMeetings(client, offers) }
            return [:]
        case "dictionary.merge":
            guard let words = m["words"] as? [String], words.count <= Self.maxMergeWords else {
                throw BridgeError(code: "bad_request", message: "dictionary.merge needs up to \(Self.maxMergeWords) words.")
            }
            let merged = Self.merge(words, into: store.dictionary)
            if merged.added > 0 { store.dictionary = merged.entries }
            if merged.added > 0 {
                BridgeActivity.shared.log(.connection, "Added Chrome's vocabulary to the dictionary", detail: "\(merged.added) word\(merged.added == 1 ? "" : "s")")
            }
            return ["added": merged.added]
        case "activity.list":
            let limit = (m["limit"] as? NSNumber)?.intValue ?? 50
            return ["entries": BridgeActivity.shared.recent(limit).map(\.json)]
        case "app.open":
            Self.open(target: m["target"] as? String)
            return [:]
        default:
            throw BridgeError(code: "unknown_type", message: "Unknown request \(type).")
        }
    }

    /// Brings Rattle forward on the page the extension asked for. While linked, the app owns how dictation sounds and
    /// reads, so the extension's settings page sends people here instead of keeping its own copies of these settings.
    static func open(target: String?) {
        (NSApp.delegate as? AppDelegate)?.showHub()
        NSApp.activate(ignoringOtherApps: true)
        let router = Router.shared
        switch target {
        case "dictionary": router.showSettings = false; router.page = .dictionary
        case "style": router.showSettings = false; router.page = .style
        case "model": router.openSettings(.model)
        default: router.openSettings(.general)
        }
    }

    static let maxMergeWords = 500

    /// The extension's vocabulary added to the dictionary as plain words (no replacement). Words already there, in any
    /// case, are skipped; blank, multi-line or over-long entries are dropped.
    static func merge(_ words: [String], into dictionary: [DictionaryEntry]) -> (entries: [DictionaryEntry], added: Int) {
        var entries = dictionary
        var known = Set(dictionary.map { $0.word.lowercased() })
        for raw in words {
            let w = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !w.isEmpty, w.count <= 100, !w.contains(where: \.isNewline), known.insert(w.lowercased()).inserted else { continue }
            entries.append(DictionaryEntry(word: w, replacement: nil))
        }
        return (entries, entries.count - dictionary.count)
    }

    /// Most history records in one push or pull, well under the bridge's 8 MiB message cap.
    static let maxSyncBatch = 300

    static func dictationState(_ p: DictationPhase) -> String {
        switch p {
        case .listening: return "listening"
        case .processing: return "processing"
        default: return "idle"
        }
    }

    func meetingState() -> [String: Any] {
        let nt = NotetakerController.shared
        guard nt.state != .idle else { return ["recording": false] }
        return ["recording": nt.state == .recording, "id": nt.currentMeetingID.uuidString, "title": nt.currentTitle,
                "startedAt": (nt.startedAtDate.timeIntervalSince1970 * 1000).rounded(), "participants": nt.participants]
    }

    // MARK: Meetings

    private func startMeeting(_ m: [String: Any]) throws -> [String: Any] {
        let nt = NotetakerController.shared
        guard nt.state == .idle else { throw BridgeError(code: "already_recording", message: "A meeting is already being recorded.") }
        let url = m["url"] as? String
        nt.start(title: m["title"] as? String, url: url, participants: m["participants"] as? [String] ?? [])
        guard nt.state == .recording else {
            let why = nt.warning ?? "Rattle couldn't start recording."
            BridgeActivity.shared.log(.meeting, "Couldn't start recording", detail: why, site: Self.site(url), ok: false)
            throw BridgeError(code: "failed", message: why)
        }
        let platform = (m["platform"] as? String).map(Self.platformName) ?? "the browser"
        BridgeActivity.shared.log(.meeting, "Recording \(nt.currentTitle)", detail: "Started from \(platform)" + (nt.participants.isEmpty ? "" : " · \(nt.participants.count) people"), site: Self.site(url))
        return meetingState()
    }

    // MARK: Notes

    private func createNote(_ m: [String: Any]) throws -> [String: Any] {
        let text = (m["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { throw BridgeError(code: "bad_request", message: "There's no text to save.") }
        var body = text
        if let url = m["url"] as? String, !url.isEmpty {
            let label = (m["pageTitle"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? url
            body += "\n\nFrom [\(Self.markdownSafe(label))](\(url))"
        }
        var note = Note(text: body)
        if let t = (m["title"] as? String)?.trimmingCharacters(in: .whitespaces), !t.isEmpty { note.customTitle = t }
        if let url = m["url"] as? String, !url.isEmpty {
            note.source = WebSource(url: url, title: m["pageTitle"] as? String ?? "", site: Self.site(url) ?? url)
        }
        store.notes.insert(note, at: 0)
        BridgeActivity.shared.log(.note, "Saved to Notes", detail: note.title, site: Self.site(m["url"] as? String))
        return ["id": note.id.uuidString, "title": note.title]
    }

    private func summarizePage(_ m: [String: Any]) async throws -> [String: Any] {
        guard let url = m["url"] as? String, let text = m["text"] as? String, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            throw BridgeError(code: "bad_request", message: "There's no page text to summarize.")
        }
        let title = m["title"] as? String ?? url
        let sys = """
        Summarize the web page the user is reading into a note they can come back to. Write Markdown.
        The very first line must be `# <short title, max 8 words>`. Then the key points as bullet points, then any facts, figures, names or links worth keeping.
        Use only what is on the page. No preface or closing remarks.
        """
        let out: String
        do { out = try await aiChat(system: sys, user: "Page: \(title)\nURL: \(url)\n\n\(text.prefix(30000))", maxTokens: 1200) }
        catch { BridgeActivity.shared.log(.summary, "Couldn't summarize the page", detail: (error as? BridgeError)?.message, site: Self.site(url), ok: false); throw error }
        var note = Note(text: out.trimmingCharacters(in: .whitespacesAndNewlines) + "\n\nFrom [\(Self.markdownSafe(title))](\(url))")
        note.source = WebSource(url: url, title: title, site: Self.site(url) ?? url)
        if let first = out.split(separator: "\n").first, first.hasPrefix("# ") {
            note.customTitle = String(first.dropFirst(2)).trimmingCharacters(in: .whitespaces)
            note.text = out.split(separator: "\n", maxSplits: 1).dropFirst().first.map { String($0).trimmingCharacters(in: .whitespacesAndNewlines) } ?? ""
            note.text += "\n\nFrom [\(Self.markdownSafe(title))](\(url))"
        }
        store.notes.insert(note, at: 0)
        BridgeActivity.shared.log(.summary, "Summarized a page into Notes", detail: note.title, site: Self.site(url))
        return ["id": note.id.uuidString, "title": note.title]
    }

    // MARK: Ask

    private func ask(_ m: [String: Any]) async throws -> [String: Any] {
        let q = (m["question"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { throw BridgeError(code: "bad_request", message: "Ask a question.") }
        let df = DateFormatter(); df.dateStyle = .medium; df.timeStyle = .short
        var context = ""
        for meeting in Self.relevant(store.meetings, to: q).prefix(10) {
            let body = meeting.summary.isEmpty ? String(NotetakerController.transcriptText(meeting.lines).prefix(3000)) : meeting.summary
            let with = meeting.participants.isEmpty ? "" : " with \(meeting.participants.joined(separator: ", "))"
            context += "### Meeting: \(meeting.title)\(with) (\(df.string(from: meeting.date)))\n\(body)\n\n"
        }
        for note in Self.relevant(store.notes, to: q).prefix(10) {
            context += "### Note: \(note.title) (\(df.string(from: note.updated)))\n\(note.text.prefix(3000))\n\n"
        }
        var page = ""
        if let p = m["page"] as? [String: Any], let text = p["text"] as? String, !text.isEmpty {
            page = "\n\nThe page the user has open: \(p["title"] as? String ?? "") (\(p["url"] as? String ?? ""))\n\(text.prefix(12000))"
        }
        let sys = "You answer questions using the user's own meeting notes and notes from Rattle, and the web page they have open if one is given. Today is \(df.string(from: Date())). Answer briefly. Say which meeting or note an answer comes from. If the answer isn't in what you were given, say so."
        do {
            let answer = try await aiChat(system: sys, user: "Notes:\n\(context.prefix(24000))\(page)\n\nQuestion: \(q)", maxTokens: 700)
            BridgeActivity.shared.log(.ask, "Answered a question", detail: Self.clip(q, 90) + (page.isEmpty ? "" : " · with this page"))
            return ["answer": answer]
        } catch {
            BridgeActivity.shared.log(.ask, "Couldn't answer a question", detail: (error as? BridgeError)?.message, ok: false)
            throw error
        }
    }

    /// Records that mention the question's words most, newest first among ties. Falls back to the newest.
    static func relevant<T>(_ items: [T], to question: String, text: (T) -> String, date: (T) -> Date) -> [T] {
        let words = Set(question.lowercased().split { !$0.isLetter && !$0.isNumber }.map(String.init).filter { $0.count > 3 })
        let scored = items.map { item -> (T, Int) in
            let t = text(item).lowercased()
            return (item, words.reduce(0) { $0 + (t.contains($1) ? 1 : 0) })
        }
        return scored.sorted { $0.1 != $1.1 ? $0.1 > $1.1 : date($0.0) > date($1.0) }.map(\.0)
    }
    static func relevant(_ ms: [Meeting], to q: String) -> [Meeting] {
        relevant(ms, to: q, text: { $0.title + " " + $0.participants.joined(separator: " ") + " " + $0.summary }, date: \.date)
    }
    static func relevant(_ ns: [Note], to q: String) -> [Note] { relevant(ns, to: q, text: { $0.text }, date: \.updated) }

    // MARK: People

    /// Meetings a person was in (by the participant list) or was mentioned in, newest first.
    static func meetings(with name: String, in all: [Meeting]) -> [Meeting] {
        let n = name.trimmingCharacters(in: .whitespaces).lowercased()
        guard n.count >= 2 else { return [] }
        return all.filter { m in
            m.participants.contains { $0.lowercased() == n || $0.lowercased().hasPrefix(n + " ") || n.hasPrefix($0.lowercased() + " ") }
                || mentions(m.summary, n) || m.lines.contains { $0.speaker.lowercased() == n }
        }.sorted { $0.date > $1.date }
    }

    /// Whether `text` mentions `name` as whole words ("Ana" matches "Ana said", not "banana").
    static func mentions(_ text: String, _ name: String) -> Bool {
        let pattern = "\\b" + NSRegularExpression.escapedPattern(for: name) + "\\b"
        return text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil
    }

    private func peopleBrief(_ m: [String: Any]) async throws -> [String: Any] {
        let names = (m["names"] as? [String] ?? []).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        guard !names.isEmpty else { throw BridgeError(code: "bad_request", message: "No names were given.") }
        var people: [[String: Any]] = []
        var notes = ""
        let df = DateFormatter(); df.dateStyle = .medium
        for name in names.prefix(20) {
            let ms = Self.meetings(with: name, in: store.meetings).prefix(5)
            people.append(["name": name, "meetings": ms.map { ["id": $0.id.uuidString, "title": $0.title, "date": ($0.date.timeIntervalSince1970 * 1000).rounded(),
                                                               "snippet": Self.snippet($0.summary)] }])
            for meeting in ms where !notes.contains("## \(meeting.title) (") {
                notes += "## \(meeting.title) (\(df.string(from: meeting.date))) with \(meeting.participants.joined(separator: ", "))\n\(meeting.summary.isEmpty ? String(NotetakerController.transcriptText(meeting.lines).prefix(2000)) : meeting.summary)\n\n"
            }
        }
        var result: [String: Any] = ["people": people]
        let found = people.reduce(0) { $0 + (($1["meetings"] as? [Any])?.count ?? 0) }
        BridgeActivity.shared.log(.brief, "Briefed you on \(Self.list(names))", detail: found == 0 ? "No past meetings with them yet" : "\(found) past meeting\(found == 1 ? "" : "s") found")
        if !notes.isEmpty {
            let sys = "Write a short pre-meeting brief. For each person listed, in 2 to 4 bullet points: what you last discussed with them, and anything still open or promised. Use only the notes given. Skip people the notes say nothing about. Markdown, a `###` heading per person."
            if let brief = try? await aiChat(system: sys, user: "People: \(names.joined(separator: ", "))\n\nPast meeting notes:\n\(notes.prefix(16000))", maxTokens: 900) {
                result["brief"] = brief
            }
        }
        return result
    }

    // MARK: Follow-ups

    private func followUp(_ m: [String: Any]) async throws -> [String: Any] {
        let meeting: Meeting?
        if let id = (m["meetingId"] as? String).flatMap(UUID.init(uuidString:)) { meeting = store.meetings.first { $0.id == id } }
        else { meeting = store.meetings.max { $0.date < $1.date } }
        guard let meeting else { throw BridgeError(code: "bad_request", message: "There's no meeting to follow up on yet.") }
        let notes = meeting.summary.isEmpty ? String(NotetakerController.transcriptText(meeting.lines).prefix(16000)) : meeting.summary
        let sys = """
        Write the follow-up email the user (who recorded this meeting) sends to the other attendees afterwards.
        Output exactly this shape and nothing else:
        Subject: <subject line>

        <email body: a short thank-you line, a recap of decisions, then action items with owners where the notes name them, then a short sign-off without a name>
        Use only what is in the notes. Do not invent names, dates, figures or commitments. Plain text, no Markdown symbols except "- " for list items.
        """
        let with = meeting.participants.isEmpty ? "" : "\nAttendees: \(meeting.participants.joined(separator: ", "))"
        let out = try await aiChat(system: sys, user: "Meeting: \(meeting.title)\(with)\n\nNotes:\n\(notes)", maxTokens: 900)
        let (subject, body) = Self.splitEmail(out, fallbackSubject: "Follow-up: \(meeting.title)")
        BridgeActivity.shared.log(.followup, "Drafted a follow-up email", detail: meeting.title)
        return ["meetingId": meeting.id.uuidString, "subject": subject, "body": body]
    }

    /// Splits "Subject: …\n\n<body>" into its parts.
    static func splitEmail(_ text: String, fallbackSubject: String) -> (String, String) {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let lines = t.split(separator: "\n", maxSplits: 1, omittingEmptySubsequences: false)
        if let first = lines.first, first.lowercased().hasPrefix("subject:") {
            let subject = first.dropFirst("subject:".count).trimmingCharacters(in: .whitespaces)
            let body = lines.count > 1 ? String(lines[1]).trimmingCharacters(in: .whitespacesAndNewlines) : ""
            return (subject.isEmpty ? fallbackSubject : subject, body)
        }
        return (fallbackSubject, t)
    }

    // MARK: Helpers

    private func aiChat(system: String, user: String, maxTokens: Int) async throws -> String {
        do { return try await LLM.chat(system: system, user: user, settings: store.settings, maxTokens: maxTokens, timeout: 120) }
        catch { throw BridgeError(code: "no_ai", message: "Your AI model didn't answer: \(error.localizedDescription) Check Settings → AI in Rattle.") }
    }

    static func site(_ url: String?) -> String? {
        guard let h = url.flatMap({ URL(string: $0)?.host }) else { return nil }
        return h.hasPrefix("www.") ? String(h.dropFirst(4)) : h
    }

    static func platformName(_ p: String) -> String {
        switch p { case "meet": return "Google Meet"; case "zoom": return "Zoom"; case "teams": return "Microsoft Teams"; default: return "the browser" }
    }

    static func list(_ names: [String]) -> String {
        switch names.count {
        case 0: return "nobody"
        case 1: return names[0]
        case 2: return "\(names[0]) and \(names[1])"
        default: return "\(names[0]), \(names[1]) and \(names.count - 2) more"
        }
    }

    private static func clip(_ s: String, _ n: Int) -> String { s.count > n ? String(s.prefix(n)) + "…" : s }

    private static func snippet(_ s: String) -> String {
        let flat = s.replacingOccurrences(of: #"[#*`>]"#, with: "", options: .regularExpression).replacingOccurrences(of: "\n", with: " ")
            .trimmingCharacters(in: .whitespaces)
        return flat.count > 200 ? String(flat.prefix(200)) + "…" : flat
    }

    private static func markdownSafe(_ s: String) -> String { s.replacingOccurrences(of: "[", with: "(").replacingOccurrences(of: "]", with: ")") }
}
