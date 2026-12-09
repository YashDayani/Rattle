import Foundation

/// A record Rattle keeps as a JSON array in its support folder (notes, meetings, history and so on).
protocol StoredRecord: Codable, Identifiable, Equatable where ID: Hashable {
    /// A record with every field at its default. Fills in fields that a file written by an older version lacks,
    /// so adding a field never makes an old file unreadable.
    static var blank: Self { get }
}

/// Reading and writing Rattle's JSON files safely. Shared by the app and the headless MCP server, which can both
/// write the same files: every read-modify-write happens under one file lock, and a file that can't be read is
/// copied aside before anything is written over it.
enum StoreFiles {
    struct Unreadable: Error, CustomStringConvertible {
        let name: String
        var description: String { "\(name).json could not be read" }
    }

    static func url(_ name: String, in dir: URL) -> URL { dir.appendingPathComponent(name + ".json") }

    /// The records in `name`.json, or nil when there is no such file. Throws when the file exists but can't be read.
    static func read<T: StoredRecord>(_ name: String, in dir: URL) throws -> [T]? {
        guard let data = try? Data(contentsOf: url(name, in: dir)) else { return nil }
        do { return try decode(data) } catch { throw Unreadable(name: name) }
    }

    /// Decodes an array of records, filling any field missing from a record with its default from `T.blank`.
    static func decode<T: StoredRecord>(_ data: Data) throws -> [T] {
        let decoder = JSONDecoder(); decoder.dateDecodingStrategy = .iso8601
        if let all = try? decoder.decode([T].self, from: data) { return all }
        guard let items = try JSONSerialization.jsonObject(with: data) as? [Any] else { throw Unreadable(name: "") }
        let blank = try JSONSerialization.jsonObject(with: encoder(pretty: false).encode(T.blank)) as? [String: Any] ?? [:]
        return try items.map { item in
            guard let saved = item as? [String: Any] else { throw Unreadable(name: "") }
            let filled = blank.merging(saved) { _, kept in kept }
            return try decoder.decode(T.self, from: JSONSerialization.data(withJSONObject: filled))
        }
    }

    static func encoder(pretty: Bool = true) -> JSONEncoder {
        let e = JSONEncoder(); e.dateEncodingStrategy = .iso8601
        if pretty { e.outputFormatting = .prettyPrinted }
        return e
    }

    static func write<T: Encodable>(_ value: T, _ name: String, in dir: URL) throws {
        try encoder().encode(value).write(to: url(name, in: dir), options: .atomic)
    }

    /// Copies `name`.json to `name`.unreadable-<date>.json so its contents survive the next save. Returns the copy.
    @discardableResult
    static func backUp(_ name: String, in dir: URL) -> URL? {
        let src = url(name, in: dir)
        guard FileManager.default.fileExists(atPath: src.path) else { return nil }
        let stamp = ISO8601DateFormatter().string(from: Date()).replacingOccurrences(of: ":", with: "-")
        let dest = dir.appendingPathComponent("\(name).unreadable-\(stamp).json")
        do { try FileManager.default.copyItem(at: src, to: dest) } catch { return nil }
        NSLog("Rattle: \(name).json could not be read; a copy was saved as \(dest.lastPathComponent)")
        return dest
    }

    /// Runs `body` while holding Rattle's data lock, shared by every Rattle process (the app and MCP servers).
    static func withLock<R>(in dir: URL, _ body: () throws -> R) rethrows -> R {
        let fd = open(dir.appendingPathComponent(".lock").path, O_CREAT | O_RDWR, 0o644)
        if fd >= 0 { flock(fd, LOCK_EX) }
        defer { if fd >= 0 { flock(fd, LOCK_UN); close(fd) } }
        return try body()
    }

    /// Three-way merge by id. `base` is the file as this process last saw it, `mine` is what it wants to save,
    /// `theirs` is what another process has written since. Changes on either side are kept; when both sides
    /// changed the same record, `mine` wins. An edit wins over a delete.
    static func merge<T: StoredRecord>(base: [T], mine: [T], theirs: [T]) -> [T] {
        let b = Dictionary(base.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        let t = Dictionary(theirs.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        let mineIDs = Set(mine.map(\.id))
        var out: [T] = []
        for m in mine {
            guard let old = b[m.id] else { out.append(m); continue }      // added here
            if m != old { out.append(m) }                                // changed here
            else if let other = t[m.id] { out.append(other) }            // unchanged here: take theirs
            // else: deleted there
        }
        // Records only on their side: added there, or deleted here but edited there. Keep their place in the list.
        for (i, other) in theirs.enumerated() where !mineIDs.contains(other.id) {
            let addedThere = b[other.id] == nil
            let editedThere = b[other.id].map { $0 != other } ?? false
            guard addedThere || editedThere else { continue }
            let before = theirs[..<i].last { prev in out.contains { $0.id == prev.id } }
            let at = before.flatMap { prev in out.firstIndex { $0.id == prev.id } }.map { $0 + 1 } ?? 0
            out.insert(other, at: at)
        }
        return out
    }
}

extension HistoryItem: StoredRecord { static var blank: HistoryItem { HistoryItem(date: Date(), raw: "", text: "", duration: 0, appName: "") } }
extension DictionaryEntry: StoredRecord { static var blank: DictionaryEntry { DictionaryEntry(word: "", replacement: nil) } }
extension Note: StoredRecord { static var blank: Note { Note() } }
extension Folder: StoredRecord { static var blank: Folder { Folder(name: "") } }
extension Snippet: StoredRecord { static var blank: Snippet { Snippet(trigger: "", expansion: "") } }
extension Transform: StoredRecord { static var blank: Transform { Transform(id: "", name: "", prompt: "") } }
extension Meeting: StoredRecord { static var blank: Meeting { Meeting(title: "Meeting", date: Date(), duration: 0, lines: []) } }
