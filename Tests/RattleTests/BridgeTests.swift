import XCTest
@testable import Rattle

@MainActor
final class BridgeTests: XCTestCase {

    // MARK: Framing

    func testFrameRoundTripsAndKeepsPartialFrames() {
        let a = Data(#"{"id":"1","type":"hello"}"#.utf8), b = Data(#"{"id":"2"}"#.utf8)
        var buffer = NativeFraming.frame(a) + NativeFraming.frame(b)
        let partial = NativeFraming.frame(Data(#"{"id":"3"}"#.utf8))
        buffer += partial.prefix(6)
        XCTAssertEqual(NativeFraming.takeFrames(&buffer), [a, b])
        XCTAssertEqual(buffer.count, 6)
        buffer += partial.dropFirst(6)
        XCTAssertEqual(NativeFraming.takeFrames(&buffer), [Data(#"{"id":"3"}"#.utf8)])
        XCTAssertTrue(buffer.isEmpty)
    }

    func testFrameLengthIsLittleEndian() {
        let f = NativeFraming.frame(Data(repeating: 0x61, count: 258))
        XCTAssertEqual([UInt8](f.prefix(4)), [2, 1, 0, 0])
    }

    func testLinesSplitAndCompactRemovesNewlines() throws {
        var buffer = Data("{\"a\":1}\n{\"b\":2}\n{\"c\"".utf8)
        XCTAssertEqual(NativeFraming.takeLines(&buffer).count, 2)
        XCTAssertEqual(String(decoding: buffer, as: UTF8.self), "{\"c\"")
        let pretty = Data("{\n  \"text\" : \"line one\\nline two\"\n}".utf8)
        let compact = try XCTUnwrap(NativeFraming.compact(pretty))
        XCTAssertFalse(compact.contains(0x0A))
        XCTAssertNil(NativeFraming.compact(Data("[1,2]".utf8)))
    }

    // MARK: Context

    func testContextParsesAndTrims() throws {
        let c = try XCTUnwrap(BrowserContext([
            "url": "https://mail.google.com/mail/u/0/#inbox", "title": "Inbox", "host": "",
            "field": ["kind": "contenteditable", "label": "Message Body", "before": String(repeating: "a", count: 1500), "after": "bye"],
            "selection": ""
        ]))
        XCTAssertEqual(c.host, "mail.google.com")
        XCTAssertEqual(c.field?.before.count, 1000)
        XCTAssertNil(c.selection)
        XCTAssertTrue(c.promptNote.contains("Message Body"))
        XCTAssertNil(BrowserContext(["title": "no url"]))
    }

    func testStyleCategoryFromHost() {
        XCTAssertEqual(StyleCategory.forHost("mail.google.com"), .email)
        XCTAssertEqual(StyleCategory.forHost("app.slack.com"), .work)
        XCTAssertEqual(StyleCategory.forHost("www.linkedin.com"), .work)
        XCTAssertEqual(StyleCategory.forHost("web.whatsapp.com"), .personal)
        XCTAssertNil(StyleCategory.forHost("example.com"))
        XCTAssertNil(StyleCategory.forHost("notslack.com"))
    }

    @MainActor
    func testContextOnlyForBrowsersAndOnlyWhenFresh() {
        let store = BrowserContextStore()
        let start = Date()
        store.update(BrowserContext(url: "https://x.com", title: "X", host: "x.com"), at: start.addingTimeInterval(-60))
        XCTAssertNil(store.context(for: "com.google.Chrome", since: start), "context from before the dictation is stale")
        store.update(BrowserContext(url: "https://x.com", title: "X", host: "x.com"), at: start.addingTimeInterval(1))
        XCTAssertNotNil(store.context(for: "com.google.Chrome", since: start))
        XCTAssertNil(store.context(for: "com.apple.mail", since: start))
    }

    // MARK: Meetings

    func testDominantSpeakerInWindow() {
        let t0 = Date()
        let events = [("Ana", 1.0), ("Ben", 2.0), ("Ben", 3.0), ("Ana", 30.0)].map { (name: $0.0, at: t0.addingTimeInterval($0.1)) }
        XCTAssertEqual(NotetakerController.dominantSpeaker(events, from: t0, to: t0.addingTimeInterval(20)), "Ben")
        XCTAssertEqual(NotetakerController.dominantSpeaker(events, from: t0.addingTimeInterval(20), to: t0.addingTimeInterval(40)), "Ana")
        XCTAssertNil(NotetakerController.dominantSpeaker(events, from: t0.addingTimeInterval(40), to: t0.addingTimeInterval(60)))
    }

    func testMeetingTitleDropsPlaceholders() {
        XCTAssertNil(NotetakerController.meetingTitle(fromPage: "Meet - abc-defg-hij"))
        XCTAssertNil(NotetakerController.meetingTitle(fromPage: "Google Meet"))
        XCTAssertNil(NotetakerController.meetingTitle(fromPage: "  "))
        XCTAssertEqual(NotetakerController.meetingTitle(fromPage: "Meet - Weekly sync"), "Weekly sync")
        XCTAssertEqual(NotetakerController.meetingTitle(fromPage: "Design review | Microsoft Teams"), "Design review")
    }

    func testCleanNames() {
        XCTAssertEqual(NotetakerController.cleanNames(["Ana Lopez (You)", "Ben", "Ben", " ", "Cara (Host)"]), ["Ana Lopez", "Ben", "Cara"])
    }

    func testMeetingsWithPerson() {
        let a = Meeting(title: "Sync", date: Date(timeIntervalSince1970: 100), duration: 60, lines: [], participants: ["Ana Lopez", "Ben"])
        let b = Meeting(title: "Retro", date: Date(timeIntervalSince1970: 200), duration: 60, lines: [], summary: "Ana Lopez owns the launch.")
        let c = Meeting(title: "Other", date: Date(timeIntervalSince1970: 300), duration: 60, lines: [])
        XCTAssertEqual(BridgeRouter.meetings(with: "ana lopez", in: [a, b, c]).map(\.title), ["Retro", "Sync"])
        XCTAssertEqual(BridgeRouter.meetings(with: "Ana", in: [a, b, c]).map(\.title), ["Retro", "Sync"], "a first name matches the participant list and mentions")
        let banana = Meeting(title: "Fruit", date: Date(), duration: 0, lines: [], summary: "We ordered bananas.")
        XCTAssertTrue(BridgeRouter.meetings(with: "Ana", in: [banana]).isEmpty, "only whole words match")
        XCTAssertTrue(BridgeRouter.meetings(with: "Z", in: [a, b, c]).isEmpty)
    }

    func testRelevantRanksByMatchingWords() {
        let old = Meeting(title: "Pricing review", date: Date(timeIntervalSince1970: 1), duration: 0, lines: [], summary: "pricing tiers")
        let new = Meeting(title: "Standup", date: Date(timeIntervalSince1970: 2), duration: 0, lines: [])
        XCTAssertEqual(BridgeRouter.relevant([new, old], to: "what did we decide on pricing?").first?.title, "Pricing review")
        XCTAssertEqual(BridgeRouter.relevant([old, new], to: "hi").first?.title, "Standup", "no matches: newest first")
    }

    func testSplitEmail() {
        let (s, b) = BridgeRouter.splitEmail("Subject: Thanks for today\n\nHi all,\n- Ship it", fallbackSubject: "x")
        XCTAssertEqual(s, "Thanks for today")
        XCTAssertEqual(b, "Hi all,\n- Ship it")
        XCTAssertEqual(BridgeRouter.splitEmail("Just a body", fallbackSubject: "Follow-up").0, "Follow-up")
    }

    func testOldMeetingWithoutParticipantsStillLoads() throws {
        let json = #"[{"id":"\#(UUID().uuidString)","title":"T","date":"2026-01-02T03:04:05Z","duration":1,"lines":[],"summary":"","capturedSystemAudio":false}]"#
        let ms: [Meeting] = try StoreFiles.decode(Data(json.utf8))
        XCTAssertEqual(ms.first?.participants, [])
        XCTAssertNil(ms.first?.sourceURL)
    }

    // MARK: Router

    @MainActor
    func testRouterRejectsUnknownAndBadRequests() async {
        let r = BridgeRouter.shared
        let unknown = await r.handle(["id": "1", "type": "nope"])
        XCTAssertEqual(unknown["ok"] as? Bool, false)
        XCTAssertEqual(unknown["code"] as? String, "unknown_type")
        XCTAssertEqual(unknown["id"] as? String, "1")
        let missing = await r.handle(["id": "2"])
        XCTAssertEqual(missing["code"] as? String, "bad_request")
        let emptyNote = await r.handle(["id": "3", "type": "note.create", "text": "  "])
        XCTAssertEqual(emptyNote["code"] as? String, "bad_request")
        let stop = await r.handle(["id": "4", "type": "meeting.stop"])
        XCTAssertEqual(stop["code"] as? String, "not_recording")
    }

    // MARK: Installer

    func testInstallerWritesManifestOnlyForInstalledBrowsers() throws {
        let home = FileManager.default.temporaryDirectory.appendingPathComponent("RattleHome-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: home) }
        let chrome = home.appendingPathComponent("Library/Application Support/Google/Chrome")
        try FileManager.default.createDirectory(at: chrome, withIntermediateDirectories: true)
        BridgeInstaller.install(home: home, executable: "/Applications/Rattle.app/Contents/MacOS/Rattle")
        let file = chrome.appendingPathComponent("NativeMessagingHosts/com.rattle.bridge.json")
        let obj = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
        XCTAssertEqual(obj["name"] as? String, "com.rattle.bridge")
        XCTAssertEqual(obj["type"] as? String, "stdio")
        XCTAssertEqual(obj["path"] as? String, "/Applications/Rattle.app/Contents/MacOS/Rattle")
        XCTAssertEqual(obj["allowed_origins"] as? [String], ["chrome-extension://macfbandfffgldjgfibcbnlpinagjggc/", "chrome-extension://njfgkfbjjmofmcajbdkmkogdlanjjepo/"])
        XCTAssertTrue(Bridge.isAllowedOrigin("chrome-extension://macfbandfffgldjgfibcbnlpinagjggc/"))
        XCTAssertFalse(Bridge.isAllowedOrigin("chrome-extension://aaaabbbbccccddddeeeeffffgggghhhh/"))
        XCTAssertFalse(Bridge.isAllowedOrigin("chrome-extension://macfbandfffgldjgfibcbnlpinagjggc/../x"))
        XCTAssertFalse(FileManager.default.fileExists(atPath: home.appendingPathComponent("Library/Application Support/BraveSoftware").path))
    }
}

final class BridgeLimitsTests: XCTestCase {
    func testOversizedFrameIsDroppedNotBuffered() {
        var n = UInt32(NativeFraming.maxMessage + 1).littleEndian
        var buffer = Data(bytes: &n, count: 4) + Data(repeating: 0x41, count: 16)
        XCTAssertTrue(NativeFraming.takeFrames(&buffer).isEmpty)
        XCTAssertTrue(buffer.isEmpty)
    }
}


final class BrowserContextIconTests: XCTestCase {
    private let png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAM0lEQVR4nO3QQQ0AAAgDsYF/zxBU8OkM3NKaZPK4/ow7QIAAAQIECBAgQIAAAQIECJzAAjDjAj7xvfnCAAAAAElFTkSuQmCC"

    func testDecodesAPNGFavicon() {
        let icon = BrowserContext.icon(fromDataURL: png)
        XCTAssertEqual(icon?.size.width, 32)
        XCTAssertNotNil(BrowserContext(["url": "https://mail.google.com/", "favicon": png])?.icon)
    }

    func testIgnoresAnythingElse() {
        XCTAssertNil(BrowserContext.icon(fromDataURL: nil))
        XCTAssertNil(BrowserContext.icon(fromDataURL: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="))
        XCTAssertNil(BrowserContext.icon(fromDataURL: "data:image/png;base64,bm90IGFuIGltYWdl"))
        XCTAssertNil(BrowserContext.icon(fromDataURL: "https://example.com/favicon.png"))
        XCTAssertNil(BrowserContext.icon(fromDataURL: png + String(repeating: "A", count: BrowserContext.maxIconDataURL)))
        XCTAssertNil(BrowserContext(["url": "https://mail.google.com/"])?.icon)
    }
}
