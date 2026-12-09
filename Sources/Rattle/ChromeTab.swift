import SwiftUI

/// Settings → Chrome: whether the Rattle Chrome extension is linked, what it adds, and what it has done.
struct ChromeTab: View {
    @ObservedObject var server = BridgeServer.shared
    @ObservedObject var activity = BridgeActivity.shared
    @LocalState private var browsers = BridgeInstaller.registeredBrowsers()

    var body: some View {
        VStack(alignment: .leading, spacing: 22) {
            Text("The Rattle Chrome extension links to this app. Dictation in the browser knows the site you're on, meetings in Google Meet, Zoom and Teams can be recorded from the call page, and you can save, summarize and ask from any tab. Everything stays on this Mac.")
                .font(Theme.sans(13.5)).foregroundStyle(Theme.muted)
            status
            section("In your library") { library }
            section("What it adds") { features }
            section("Activity", trailing: activity.entries.isEmpty ? nil : AnyView(PillButton(title: "Clear") { activity.clear() })) { log }
        }
        .onAppear { browsers = BridgeInstaller.registeredBrowsers() }
    }

    // MARK: Link status

    private var status: some View {
        let linked = server.isLinked
        return Card {
            HStack(spacing: 12) {
                Circle().fill(linked ? Color.green : Theme.switchOff).frame(width: 9, height: 9)
                VStack(alignment: .leading, spacing: 2) {
                    Text(linked ? "Linked with the Chrome extension" : "Not linked").font(Theme.sans(15, .medium)).foregroundStyle(Theme.ink)
                    Text(linkDetail).font(Theme.sans(13.5)).foregroundStyle(Theme.muted)
                }
                Spacer()
            }
            .padding(.horizontal, 20).padding(.vertical, 16)
            if !linked {
                Divider().overlay(Theme.line).padding(.horizontal, 20)
                VStack(alignment: .leading, spacing: 8) {
                    step(1, "Install the Rattle extension in Chrome, Arc, Brave or Edge.")
                    step(2, "Open its Settings, go to Rattle for Mac and click Connect.")
                    step(3, "This page turns green and the extension shows “Linked to Rattle for Mac”.")
                }
                .padding(.horizontal, 20).padding(.vertical, 16)
            }
        }
    }

    private var linkDetail: String {
        if let v = server.extensionVersion {
            let since = server.linkedSince.map { " · since \($0.formatted(date: .omitted, time: .shortened))" } ?? ""
            return "Rattle for Chrome \(v.isEmpty ? "" : v)\(since)"
        }
        if browsers.isEmpty { return "No Chromium browser found on this Mac." }
        return "Ready for \(browsers.joined(separator: ", ")). Connect from the extension."
    }

    private func step(_ n: Int, _ text: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text("\(n)").font(Theme.sans(12, .semibold)).foregroundStyle(Theme.ink)
                .frame(width: 20, height: 20).background(Circle().fill(Theme.button))
            Text(text).font(Theme.sans(13.5)).foregroundStyle(Theme.ink)
        }
    }

    // MARK: Library

    @ObservedObject private var store = AppStore.shared

    struct SiteUse: Equatable { let site: String; let dictations: Int; let words: Int; let style: String? }

    /// Sites you dictate into most, from history the extension labelled.
    static func topSites(_ history: [HistoryItem], limit: Int = 6) -> [SiteUse] {
        var by: [String: (n: Int, w: Int, style: String?)] = [:]
        for h in history { if let w = h.web { let c = by[w.site] ?? (0, 0, w.styleTitle); by[w.site] = (c.n + 1, c.w + h.words, c.style ?? w.styleTitle) } }
        return by.map { SiteUse(site: $0.key, dictations: $0.value.n, words: $0.value.w, style: $0.value.style) }
            .sorted { $0.dictations != $1.dictations ? $0.dictations > $1.dictations : $0.site < $1.site }.prefix(limit).map { $0 }
    }

    private var library: some View {
        let sites = Self.topSites(store.history)
        let webDictations = store.history.filter { $0.web != nil }.count
        let notes = store.notes.filter { $0.source != nil }.count
        let meetings = store.meetings.filter { $0.webSource != nil }.count
        return Card {
            HStack(spacing: 0) {
                stat("\(webDictations)", "dictations in Chrome", page: .dictation)
                stat("\(notes)", "notes from the web", page: .notes)
                stat("\(meetings)", "meetings from the browser", page: .notetaker)
            }
            .padding(.vertical, 6)
            Divider().overlay(Theme.line).padding(.horizontal, 20)
            if sites.isEmpty {
                Text("Sites you dictate into show up here, with the Style Rattle used for each.")
                    .font(Theme.sans(13.5)).foregroundStyle(Theme.muted)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 20).padding(.vertical, 14)
            } else {
                ForEach(Array(sites.enumerated()), id: \.offset) { i, s in
                    HStack(spacing: 12) {
                        Icon("globe", 15).foregroundStyle(Theme.muted).frame(width: 20)
                        Text(s.site).font(Theme.sans(14, .medium)).foregroundStyle(Theme.ink).lineLimit(1)
                        if let st = s.style { chip("\(st) style", on: true) }
                        Spacer(minLength: 12)
                        Text("\(s.dictations) dictation\(s.dictations == 1 ? "" : "s") · \(s.words) words").font(Theme.sans(13)).foregroundStyle(Theme.muted).fixedSize()
                    }
                    .padding(.horizontal, 20).padding(.vertical, 11)
                    if i < sites.count - 1 { Divider().overlay(Theme.line).padding(.horizontal, 20) }
                }
            }
        }
    }

    private func stat(_ value: String, _ label: String, page: HubPage) -> some View {
        Button { Router.shared.showSettings = false; Router.shared.page = page } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(value).font(Theme.sans(22, .semibold)).foregroundStyle(Theme.ink)
                Text(label).font(Theme.sans(12.5)).foregroundStyle(Theme.muted)
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 20).padding(.vertical, 10).contentShape(Rectangle())
        }.buttonStyle(.press).pointer()
    }

    // MARK: Features

    private struct Feature {
        let key: BridgeActivityEntry.Feature
        let icon: String
        let title: String
        let detail: String
        let tryIt: String
    }

    private static let all: [Feature] = [
        Feature(key: .dictation, icon: "mic", title: "Context-aware dictation",
                detail: "Picks your Style from the site (Gmail is Email, Slack is Work) and gives your transforms and Command Mode the text around the cursor.",
                tryIt: "Open a Gmail reply and dictate."),
        Feature(key: .meeting, icon: "record.circle", title: "Meetings from the browser",
                detail: "Offers to record Google Meet, Zoom and Teams calls, lists who attended and names who was speaking.",
                tryIt: "Join a Google Meet call."),
        Feature(key: .note, icon: "note.text", title: "Save from the web",
                detail: "Right-click a selection to keep it as a note, with a link back to the page.",
                tryIt: "Select text, right-click, Save selection to Rattle."),
        Feature(key: .summary, icon: "doc.text", title: "Summarize pages",
                detail: "Turns the page you're reading into a short note with your AI model.",
                tryIt: "Right-click a page, Summarize this page."),
        Feature(key: .ask, icon: "sparkle", title: "Ask Rattle",
                detail: "Ask about your meetings and notes from the extension's side panel, with the open page if you like.",
                tryIt: "Open the side panel, Ask tab."),
        Feature(key: .brief, icon: "person.2", title: "People briefs",
                detail: "Before a call, see past meetings with each attendee and what's still open.",
                tryIt: "Side panel, Meeting tab, Brief me on attendees."),
        Feature(key: .followup, icon: "envelope", title: "Follow-up emails",
                detail: "Writes the recap email from your meeting notes and opens it as a Gmail draft.",
                tryIt: "Side panel, Meeting tab, Draft follow-up email."),
    ]

    private var features: some View {
        let used = activity.lastUsed
        return Card {
            ForEach(Array(Self.all.enumerated()), id: \.offset) { i, f in
                VStack(spacing: 0) {
                    HStack(alignment: .top, spacing: 14) {
                        Icon(f.icon, 18).foregroundStyle(Theme.ink).frame(width: 22).padding(.top, 2)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(f.title).font(Theme.sans(15, .medium)).foregroundStyle(Theme.ink)
                            Text(f.detail).font(Theme.sans(13.5)).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
                            Text("Try it: \(f.tryIt)").font(Theme.sans(12.5)).foregroundStyle(Theme.muted).padding(.top, 2)
                        }
                        Spacer(minLength: 12)
                        chip(used[f.key].map { "Used \(Self.ago($0))" } ?? "Not used yet", on: used[f.key] != nil)
                    }
                    .padding(.horizontal, 20).padding(.vertical, 14)
                    if i < Self.all.count - 1 { Divider().overlay(Theme.line).padding(.horizontal, 20) }
                }
            }
        }
    }

    private func chip(_ text: String, on: Bool) -> some View {
        Text(text).font(Theme.sans(12, .medium)).foregroundStyle(on ? Theme.ink : Theme.muted).lineLimit(1).fixedSize()
            .padding(.horizontal, 8).frame(height: 22)
            .background(RoundedRectangle(cornerRadius: Theme.Radius.xs).fill(Theme.button))
    }

    // MARK: Activity

    @ViewBuilder private var log: some View {
        if activity.entries.isEmpty {
            Card {
                Text("Nothing yet. When the extension dictates, records, saves or asks through Rattle, it shows up here.")
                    .font(Theme.sans(13.5)).foregroundStyle(Theme.muted)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 20).padding(.vertical, 16)
            }
        } else {
            let rows = activity.recent(40)
            Card {
                ForEach(Array(rows.enumerated()), id: \.element.id) { i, e in
                    VStack(spacing: 0) {
                        HStack(alignment: .top, spacing: 12) {
                            Icon(Self.icon(e.feature), 15).foregroundStyle(e.ok ? Theme.ink : Theme.warn).frame(width: 20).padding(.top, 2)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(e.title).font(Theme.sans(14, .medium)).foregroundStyle(e.ok ? Theme.ink : Theme.warn).lineLimit(1)
                                if let d = e.detail { Text(d).font(Theme.sans(13)).foregroundStyle(Theme.muted).lineLimit(2) }
                            }
                            Spacer(minLength: 12)
                            Text(Self.ago(e.at)).font(Theme.sans(12.5)).foregroundStyle(Theme.muted).fixedSize()
                        }
                        .padding(.horizontal, 20).padding(.vertical, 11)
                        if i < rows.count - 1 { Divider().overlay(Theme.line).padding(.horizontal, 20) }
                    }
                }
            }
        }
    }

    static func icon(_ f: BridgeActivityEntry.Feature) -> String {
        switch f {
        case .connection: return "link"
        case .dictation: return "mic"
        case .meeting: return "record.circle"
        case .note: return "note.text"
        case .summary: return "doc.text"
        case .ask: return "sparkle"
        case .brief: return "person.2"
        case .followup: return "envelope"
        }
    }

    static func ago(_ d: Date, now: Date = Date()) -> String {
        let s = Int(now.timeIntervalSince(d))
        if s < 60 { return "just now" }
        if s < 3600 { return "\(s / 60)m ago" }
        if s < 86400 { return "\(s / 3600)h ago" }
        if s < 7 * 86400 { return "\(s / 86400)d ago" }
        return d.formatted(.dateTime.month(.abbreviated).day())
    }

    private func section<C: View>(_ title: String, trailing: AnyView? = nil, @ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(title).font(Theme.sans(15, .semibold)).foregroundStyle(Theme.ink)
                Spacer()
                if let trailing { trailing }
            }
            content()
        }
    }
}
