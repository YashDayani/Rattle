import XCTest
@testable import Rattle

@MainActor
final class BridgeActivityTests: XCTestCase {
    func testLogIsNewestFirstCappedAndTracksLastUse() {
        let a = BridgeActivity(file: nil)
        for i in 0..<(BridgeActivity.limit + 5) { a.log(.note, "Note \(i)") }
        XCTAssertEqual(a.entries.count, BridgeActivity.limit)
        XCTAssertEqual(a.entries.first?.title, "Note \(BridgeActivity.limit + 4)")
        a.log(.ask, "Failed", ok: false)
        XCTAssertNil(a.lastUsed[.ask], "failures don't count as use")
        XCTAssertNotNil(a.lastUsed[.note])
        XCTAssertEqual(a.recent(3).count, 3)
    }

    func testEntriesSurviveRelaunch() throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("activity-\(UUID().uuidString).json")
        defer { try? FileManager.default.removeItem(at: file) }
        BridgeActivity(file: file).log(.dictation, "Dictated into mail.google.com", detail: "Email style · 3 words", site: "mail.google.com")
        let again = BridgeActivity(file: file)
        XCTAssertEqual(again.entries.first?.site, "mail.google.com")
    }

    func testEntryJSONMatchesProtocol() {
        let e = BridgeActivityEntry(at: Date(timeIntervalSince1970: 2), feature: .meeting, title: "Saved Sync", detail: nil, site: "meet.google.com", ok: true)
        let j = e.json
        XCTAssertEqual(j["at"] as? Double, 2000)
        XCTAssertEqual(j["feature"] as? String, "meeting")
        XCTAssertEqual(j["site"] as? String, "meet.google.com")
        XCTAssertNil(j["detail"])
    }

    func testContextReplyCarriesStyleAndActivityList() async {
        let style = await BridgeRouter.shared.handle(["id": "1", "type": "context", "url": "https://mail.google.com/mail/u/0/", "title": "Inbox"])
        XCTAssertEqual((style["result"] as? [String: Any])?["style"] as? String, "email")
        let other = await BridgeRouter.shared.handle(["id": "2", "type": "context", "url": "https://example.com/", "title": "Ex"])
        XCTAssertEqual((other["result"] as? [String: Any])?["style"] as? String, "other")
        let list = await BridgeRouter.shared.handle(["id": "3", "type": "activity.list", "limit": 5])
        XCTAssertNotNil((list["result"] as? [String: Any])?["entries"] as? [[String: Any]])
    }

    func testAgoLabels() {
        let now = Date()
        XCTAssertEqual(ChromeTab.ago(now.addingTimeInterval(-20), now: now), "just now")
        XCTAssertEqual(ChromeTab.ago(now.addingTimeInterval(-300), now: now), "5m ago")
        XCTAssertEqual(ChromeTab.ago(now.addingTimeInterval(-7200), now: now), "2h ago")
        XCTAssertEqual(ChromeTab.ago(now.addingTimeInterval(-3 * 86400), now: now), "3d ago")
    }

    func testNameLists() {
        XCTAssertEqual(BridgeRouter.list(["Ana"]), "Ana")
        XCTAssertEqual(BridgeRouter.list(["Ana", "Ben"]), "Ana and Ben")
        XCTAssertEqual(BridgeRouter.list(["Ana", "Ben", "Cy", "Di"]), "Ana, Ben and 2 more")
    }
}

@MainActor
final class WebSourceTests: XCTestCase {
    func testOldHistoryWithoutWebStillDecodes() throws {
        let old = #"[{"id":"7D3C0B2C-3B9E-4D7A-9C8B-1A2B3C4D5E6F","date":"2026-01-01T00:00:00Z","raw":"hi","text":"Hi","duration":1,"appName":"Slack"}]"#
        let items: [HistoryItem] = try StoreFiles.decode(Data(old.utf8))
        XCTAssertEqual(items.first?.text, "Hi")
        XCTAssertNil(items.first?.web)
    }

    func testWebSourceRoundTripsAndLabels() throws {
        var h = HistoryItem(date: Date(), raw: "a", text: "Thanks Sam", duration: 1, appName: "Chrome · mail.google.com")
        h.web = WebSource(url: "https://mail.google.com/x", title: "Inbox", site: "mail.google.com", field: "Message Body", style: "email", usedContext: true)
        let back = try JSONDecoder.iso.decode(HistoryItem.self, from: JSONEncoder.iso.encode(h))
        XCTAssertEqual(back.web, h.web)
        XCTAssertEqual(WebSourceChip.label(h.web!), "mail.google.com · Email style · Message Body")
    }

    func testTopSitesCountsAndOrders() {
        func item(_ site: String, _ text: String) -> HistoryItem {
            var h = HistoryItem(date: Date(), raw: text, text: text, duration: 1, appName: "Chrome")
            h.web = WebSource(url: "https://\(site)/", title: "", site: site, style: site == "mail.google.com" ? "email" : "work")
            return h
        }
        let history = [item("slack.com", "one two"), item("mail.google.com", "a b c"), item("mail.google.com", "d"),
                       HistoryItem(date: Date(), raw: "x", text: "x", duration: 1, appName: "Notes")]
        let top = ChromeTab.topSites(history)
        XCTAssertEqual(top.map(\.site), ["mail.google.com", "slack.com"])
        XCTAssertEqual(top.first, ChromeTab.SiteUse(site: "mail.google.com", dictations: 2, words: 4, style: "Email"))
    }

    func testMeetingPlatform() {
        var m = Meeting(title: "Sync", date: Date(), duration: 60, lines: [])
        XCTAssertNil(m.webSource)
        m.sourceURL = "https://meet.google.com/abc-defg-hij"
        XCTAssertEqual(m.webSource?.site, "Google Meet")
        XCTAssertEqual(Meeting.platform(host: "us02web.zoom.us"), "Zoom")
        XCTAssertEqual(Meeting.platform(host: "teams.microsoft.com"), "Microsoft Teams")
        XCTAssertNil(Meeting.platform(host: "example.com"))
    }
}

private extension JSONDecoder { static var iso: JSONDecoder { let d = JSONDecoder(); d.dateDecodingStrategy = .iso8601; return d } }
private extension JSONEncoder { static var iso: JSONEncoder { let e = JSONEncoder(); e.dateEncodingStrategy = .iso8601; return e } }
