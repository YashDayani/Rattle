import Foundation

/// A history record deleted in the app or the extension. Kept so a sync never brings the record back.
struct HistoryTombstone: Codable, Identifiable, Equatable {
    /// The record's `syncKey`.
    var id: String
    /// When it was deleted, epoch ms.
    var at: Int64
    /// The store's change stamp for the deletion; the sync cursor.
    var rev: Int64
}

extension HistoryTombstone: StoredRecord { static var blank: HistoryTombstone { HistoryTombstone(id: "", at: 0, rev: 0) } }

/// A dictation record as it crosses the bridge (`history.push` / `history.pull`). Mirrors the extension's
/// `TranscriptRecord`. Only the hostname of a page travels, never a full URL or title.
struct SyncRecord: Equatable {
    var id: String
    var createdAt: Int64
    var updatedAt: Int64
    var rawText: String
    var finalText: String
    var durationMs: Double
    var language: String?
    var origin: String?
    var pinned: Bool
    /// "chrome" or "mac": where the dictation happened.
    var source: String
    var model: String?
    var app: String?

    static let maxText = 100_000

    init(id: String, createdAt: Int64, updatedAt: Int64, rawText: String, finalText: String, durationMs: Double,
         language: String? = nil, origin: String? = nil, pinned: Bool = false, source: String = "chrome", model: String? = nil, app: String? = nil) {
        self.id = id; self.createdAt = createdAt; self.updatedAt = updatedAt; self.rawText = rawText; self.finalText = finalText
        self.durationMs = durationMs; self.language = language; self.origin = origin; self.pinned = pinned; self.source = source
        self.model = model; self.app = app
    }

    /// Parses one record from the extension; nil when it is malformed.
    init?(_ d: [String: Any]) {
        guard let id = d["id"] as? String, !id.isEmpty, id.count <= 64,
              let created = (d["createdAt"] as? NSNumber)?.int64Value, created > 0,
              let text = d["finalText"] as? String, text.count <= Self.maxText else { return nil }
        let raw = (d["rawText"] as? String).map { String($0.prefix(Self.maxText)) } ?? text
        self.init(id: id, createdAt: created, updatedAt: (d["updatedAt"] as? NSNumber)?.int64Value ?? created,
                  rawText: raw, finalText: text, durationMs: max(0, (d["durationMs"] as? NSNumber)?.doubleValue ?? 0),
                  language: (d["language"] as? String).map { String($0.prefix(16)) },
                  origin: HistorySync.hostname(d["origin"] as? String),
                  pinned: d["pinned"] as? Bool ?? false,
                  source: (d["source"] as? String) == "mac" ? "mac" : "chrome",
                  model: (d["model"] as? String).map { String($0.prefix(64)) },
                  app: (d["app"] as? String).map { String($0.prefix(80)) })
    }

    var json: [String: Any] {
        var d: [String: Any] = ["id": id, "createdAt": createdAt, "updatedAt": updatedAt, "rawText": rawText, "finalText": finalText,
                                "durationMs": durationMs.rounded(), "wordCount": finalText.split { $0.isWhitespace }.count,
                                "pinned": pinned, "source": source, "insertedOk": true,
                                "language": language ?? NSNull(), "origin": origin ?? NSNull()]
        if let model { d["model"] = model }
        if let app { d["app"] = app }
        return d
    }
}

/// Two-way sync of dictation history between the app (the copy on disk) and the Chrome extension
/// (a copy in the browser that keeps working while the app is closed).
///
/// - Records are matched by `syncKey`, so a record sent twice is updated, never added twice.
/// - A delete leaves a tombstone on both sides and always wins: a deleted record is never re-added.
/// - When both sides changed a record, the later `updatedAt` wins.
/// - The extension pulls with a cursor on `rev`, a stamp this store sets on every change, so records
///   pushed by another browser with older timestamps are still picked up.
enum HistorySync {
    static func ms(_ d: Date) -> Int64 { Int64((d.timeIntervalSince1970 * 1000).rounded()) }

    /// A record's change stamp. Records saved before sync existed use their date.
    static func rev(_ h: HistoryItem) -> Int64 { h.rev ?? ms(h.date) }

    static func maxRev(_ history: [HistoryItem], _ tombstones: [HistoryTombstone]) -> Int64 {
        max(history.map(rev).max() ?? 0, tombstones.map(\.rev).max() ?? 0)
    }

    /// "Mail.Google.com" -> "mail.google.com"; a URL gives its host; anything else is dropped.
    static func hostname(_ s: String?) -> String? {
        guard let s = s?.trimmingCharacters(in: .whitespaces), !s.isEmpty else { return nil }
        if s.contains("://") { return URL(string: s)?.host?.lowercased() }
        guard s.count <= 253, !s.contains("/"), !s.contains("?"), !s.contains("#"), !s.contains(" ") else { return nil }
        return s.lowercased()
    }

    static func record(_ h: HistoryItem) -> SyncRecord {
        SyncRecord(id: h.syncKey, createdAt: ms(h.date), updatedAt: h.updatedAt ?? ms(h.date), rawText: h.raw, finalText: h.text,
                   durationMs: h.duration * 1000, language: h.language, origin: h.web?.site, pinned: h.pinned ?? false,
                   source: h.source ?? "mac", model: h.model, app: h.source == "chrome" ? nil : h.appName)
    }

    /// A new history item for a record that came from the extension.
    static func item(_ r: SyncRecord) -> HistoryItem {
        let site = r.origin.map { $0.hasPrefix("www.") ? String($0.dropFirst(4)) : $0 }
        var h = HistoryItem(date: Date(timeIntervalSince1970: Double(r.createdAt) / 1000), raw: r.rawText, text: r.finalText,
                            duration: r.durationMs / 1000, appName: r.app ?? "Chrome", bundleID: r.app == nil ? "com.google.Chrome" : nil,
                            web: site.map { WebSource(url: "https://\($0)", title: "", site: $0) })
        // A record that began here (and was lost from this file) keeps its UUID, so its key stays the same.
        if let u = UUID(uuidString: r.id), u.uuidString == r.id { h.id = u } else { h.syncID = r.id }
        h.pinned = r.pinned ? true : nil
        h.updatedAt = r.updatedAt
        h.source = r.source == "mac" ? nil : "chrome"
        h.model = r.model
        h.language = r.language
        return h
    }

    /// History with the extension's records merged in: new ones inserted by date (newest first), newer edits applied,
    /// tombstoned ones skipped and removed. Duplicate ids in `records` collapse to the newest.
    static func apply(_ records: [SyncRecord], to history: [HistoryItem], tombstoned: Set<String>) -> [HistoryItem] {
        var out = history.filter { !tombstoned.contains($0.syncKey) }
        var index = Dictionary(out.enumerated().map { ($1.syncKey, $0) }, uniquingKeysWith: { a, _ in a })
        for r in records where !tombstoned.contains(r.id) {
            if let i = index[r.id] {
                let mine = out[i].updatedAt ?? ms(out[i].date)
                guard r.updatedAt > mine else { continue }
                out[i].pinned = r.pinned ? true : nil
                out[i].text = r.finalText
                out[i].updatedAt = r.updatedAt
            } else {
                let h = item(r)
                let at = out.firstIndex { $0.date < h.date } ?? out.endIndex
                out.insert(h, at: at)
                index = Dictionary(out.enumerated().map { ($1.syncKey, $0) }, uniquingKeysWith: { a, _ in a })
            }
        }
        return out
    }

    struct Page {
        var records: [SyncRecord]
        var deleted: [HistoryTombstone]
        /// The cursor for the next pull.
        var next: Int64
        var more: Bool
        /// The store's latest stamp. Lower than a client's cursor means this history was reset: the client sends everything again.
        var rev: Int64

        var json: [String: Any] {
            ["records": records.map(\.json), "deleted": deleted.map { ["id": $0.id, "at": $0.at] }, "next": next, "more": more, "rev": rev]
        }
    }

    /// Everything that changed after `since`, oldest change first, at most `limit` records and deletions together.
    static func changes(since: Int64, limit: Int, history: [HistoryItem], tombstones: [HistoryTombstone]) -> Page {
        enum Change { case record(HistoryItem, Int64), deleted(HistoryTombstone) }
        var all: [Change] = history.compactMap { h in let r = rev(h); return r > since ? .record(h, r) : nil }
        all += tombstones.filter { $0.rev > since }.map { .deleted($0) }
        func stamp(_ c: Change) -> Int64 { switch c { case .record(_, let r): return r; case .deleted(let t): return t.rev } }
        all.sort { stamp($0) < stamp($1) }
        // Never split changes that share a stamp (old records saved with whole-second dates can) across pages.
        var end = min(all.count, max(1, limit))
        while end > 0, end < all.count, stamp(all[end]) == stamp(all[end - 1]) { end += 1 }
        let page = all.prefix(end)
        var records: [SyncRecord] = [], deleted: [HistoryTombstone] = []
        for c in page { switch c { case .record(let h, _): records.append(record(h)); case .deleted(let t): deleted.append(t) } }
        return Page(records: records, deleted: deleted, next: page.last.map(stamp) ?? since, more: all.count > page.count,
                    rev: maxRev(history, tombstones))
    }
}
