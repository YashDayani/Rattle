import Foundation
import Combine

/// One thing the app did for the Chrome extension, in words for the user. Shown in Settings → Chrome and,
/// through the `activity` event, in the extension's Activity tab.
struct BridgeActivityEntry: Codable, Identifiable, Equatable {
    enum Feature: String, Codable, CaseIterable {
        case connection, dictation, meeting, note, summary, ask, brief, followup
    }
    var id = UUID()
    var at = Date()
    var feature: Feature
    var title: String
    var detail: String? = nil
    var site: String? = nil
    var ok = true

    var json: [String: Any] {
        var d: [String: Any] = ["id": id.uuidString, "at": (at.timeIntervalSince1970 * 1000).rounded(), "feature": feature.rawValue, "title": title, "ok": ok]
        if let detail { d["detail"] = detail }
        if let site { d["site"] = site }
        return d
    }
}

/// The record of what the bridge has done, newest first, capped and saved between launches.
@MainActor
final class BridgeActivity: ObservableObject {
    static let shared = BridgeActivity()
    static let limit = 200

    @Published private(set) var entries: [BridgeActivityEntry] = []
    /// When the extension last used each feature, for "last used" labels.
    var lastUsed: [BridgeActivityEntry.Feature: Date] {
        var out: [BridgeActivityEntry.Feature: Date] = [:]
        for e in entries where e.ok && out[e.feature] == nil { out[e.feature] = e.at }
        return out
    }

    private let file: URL?

    init(file: URL? = AppStore.supportDir.appendingPathComponent("bridge-activity.json")) {
        self.file = file
        guard let file, let data = try? Data(contentsOf: file) else { return }
        let d = JSONDecoder(); d.dateDecodingStrategy = .iso8601
        entries = (try? d.decode([BridgeActivityEntry].self, from: data)) ?? []
    }

    func log(_ feature: BridgeActivityEntry.Feature, _ title: String, detail: String? = nil, site: String? = nil, ok: Bool = true) {
        let e = BridgeActivityEntry(feature: feature, title: title, detail: detail, site: site, ok: ok)
        entries.insert(e, at: 0)
        if entries.count > Self.limit { entries.removeLast(entries.count - Self.limit) }
        save()
        BridgeServer.shared.broadcast("activity", ["entry": e.json])
    }

    func recent(_ limit: Int) -> [BridgeActivityEntry] { Array(entries.prefix(max(1, min(Self.limit, limit)))) }

    func clear() { entries = []; save() }

    private func save() {
        guard let file else { return }
        let e = JSONEncoder(); e.dateEncodingStrategy = .iso8601
        try? e.encode(entries).write(to: file, options: .atomic)
    }
}

extension StyleCategory {
    /// The Style's short name for the extension ("email", "work"…).
    var bridgeName: String { rawValue }
    var shortTitle: String {
        switch self {
        case .personal: return "Personal"
        case .work: return "Work"
        case .email: return "Email"
        case .other: return "Other"
        }
    }
}
