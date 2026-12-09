import XCTest
@testable import Rattle

final class HistorySyncTests: XCTestCase {

    private func chrome(_ id: String, at ms: Int64, pinned: Bool = false, updated: Int64? = nil) -> SyncRecord {
        SyncRecord(id: id, createdAt: ms, updatedAt: updated ?? ms, rawText: "raw", finalText: "text \(id)", durationMs: 2500,
                   language: "en", origin: "mail.google.com", pinned: pinned, source: "chrome", model: "whisper-large-v3")
    }

    private func macItem(_ seconds: Double, rev: Int64? = nil) -> HistoryItem {
        var h = HistoryItem(date: Date(timeIntervalSince1970: seconds), raw: "r", text: "mac", duration: 1, appName: "Slack")
        h.rev = rev
        return h
    }

    func testParsesARecordAndKeepsOnlyTheHostname() throws {
        let r = try XCTUnwrap(SyncRecord(["id": "01ABC", "createdAt": 1_700_000_000_000, "finalText": "hello",
                                          "origin": "https://x.com/private/path", "pinned": true]))
        XCTAssertEqual(r.origin, "x.com")
        XCTAssertEqual(r.updatedAt, 1_700_000_000_000)
        XCTAssertEqual(r.rawText, "hello")
        XCTAssertNil(SyncRecord(["id": "", "createdAt": 1, "finalText": "x"]))
        XCTAssertNil(SyncRecord(["id": "a", "finalText": "x"]))
        XCTAssertNil(HistorySync.hostname("a/b"))
    }

    func testAddsBrowserRecordsOnceInDateOrder() {
        let history = [macItem(300), macItem(100)]
        let once = HistorySync.apply([chrome("01B", at: 200_000)], to: history, tombstoned: [])
        XCTAssertEqual(once.map { $0.date.timeIntervalSince1970 }, [300, 200, 100])
        XCTAssertEqual(once[1].syncKey, "01B")
        XCTAssertEqual(once[1].source, "chrome")
        XCTAssertEqual(once[1].web?.site, "mail.google.com")
        XCTAssertEqual(once[1].duration, 2.5)

        let twice = HistorySync.apply([chrome("01B", at: 200_000), chrome("01B", at: 200_000)], to: once, tombstoned: [])
        XCTAssertEqual(twice, once, "sending a record again must not add it again")
    }

    func testMatchesAppRecordsByTheirUUID() {
        let mine = macItem(300)
        var echo = HistorySync.record(mine)
        echo.pinned = true; echo.updatedAt += 10
        let out = HistorySync.apply([echo], to: [mine], tombstoned: [])
        XCTAssertEqual(out.count, 1)
        XCTAssertEqual(out[0].id, mine.id)
        XCTAssertEqual(out[0].pinned, true)
    }

    func testNewerEditWinsAndOlderIsIgnored() {
        let start = HistorySync.apply([chrome("01A", at: 1000)], to: [], tombstoned: [])
        let pinned = HistorySync.apply([chrome("01A", at: 1000, pinned: true, updated: 2000)], to: start, tombstoned: [])
        XCTAssertEqual(pinned[0].pinned, true)
        let stale = HistorySync.apply([chrome("01A", at: 1000, pinned: false, updated: 1500)], to: pinned, tombstoned: [])
        XCTAssertEqual(stale[0].pinned, true)
    }

    func testDeletedRecordsNeverComeBack() {
        let start = HistorySync.apply([chrome("01A", at: 1000)], to: [], tombstoned: [])
        XCTAssertTrue(HistorySync.apply([], to: start, tombstoned: ["01A"]).isEmpty)
        XCTAssertTrue(HistorySync.apply([chrome("01A", at: 1000, updated: 9999)], to: [], tombstoned: ["01A"]).isEmpty)
    }

    func testChangesPageInStampOrderWithoutSplittingTies() {
        let history = [macItem(4, rev: 40), macItem(3, rev: 30), macItem(2, rev: 20), macItem(1, rev: 20)]
        let tombstones = [HistoryTombstone(id: "gone", at: 1, rev: 35)]

        let first = HistorySync.changes(since: 0, limit: 1, history: history, tombstones: tombstones)
        XCTAssertEqual(first.records.count, 2, "two changes share stamp 20; both come in one page")
        XCTAssertEqual(first.next, 20)
        XCTAssertTrue(first.more)
        XCTAssertEqual(first.rev, 40)

        let second = HistorySync.changes(since: first.next, limit: 10, history: history, tombstones: tombstones)
        XCTAssertEqual(second.records.count, 2)
        XCTAssertEqual(second.deleted.map(\.id), ["gone"])
        XCTAssertEqual(second.next, 40)
        XCTAssertFalse(second.more)

        let none = HistorySync.changes(since: 40, limit: 10, history: history, tombstones: tombstones)
        XCTAssertTrue(none.records.isEmpty && none.deleted.isEmpty)
        XCTAssertEqual(none.next, 40)
    }

    func testRecordsSavedBeforeSyncUseTheirDateAsStamp() {
        let old = macItem(5)
        XCTAssertEqual(HistorySync.rev(old), 5000)
        XCTAssertEqual(HistorySync.changes(since: 0, limit: 10, history: [old], tombstones: []).records.first?.source, "mac")
    }

    func testOldHistoryFilesStillRead() throws {
        let json = #"[{"id":"7D1C2E2A-1111-4C3B-9A55-000000000001","date":"2025-01-01T00:00:00Z","raw":"r","text":"t","duration":1,"appName":"Mail"}]"#
        let items: [HistoryItem] = try StoreFiles.decode(Data(json.utf8))
        XCTAssertEqual(items.count, 1)
        XCTAssertNil(items[0].rev)
        XCTAssertEqual(items[0].syncKey, "7D1C2E2A-1111-4C3B-9A55-000000000001")
    }
}
