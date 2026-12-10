import XCTest
@testable import Rattle

@MainActor
final class MeetingDetectorTests: XCTestCase {
    private let t0 = Date(timeIntervalSince1970: 1_000)

    func testOffersOnlyAfterTheMicSettles() {
        var r = MeetingDetector.Rules()
        XCTAssertNil(r.update(users: ["Zoom"], now: t0, enabled: true, rattleBusy: false))
        XCTAssertNil(r.update(users: ["Zoom"], now: t0.addingTimeInterval(2), enabled: true, rattleBusy: false))
        XCTAssertEqual(r.update(users: ["Zoom"], now: t0.addingTimeInterval(5), enabled: true, rattleBusy: false), "Zoom")
    }

    func testQuietWhileRattleRecordsOrWhenTurnedOff() {
        var r = MeetingDetector.Rules()
        _ = r.update(users: ["Zoom"], now: t0, enabled: true, rattleBusy: false)
        XCTAssertNil(r.update(users: ["Zoom"], now: t0.addingTimeInterval(9), enabled: true, rattleBusy: true))
        XCTAssertNil(r.update(users: ["Zoom"], now: t0.addingTimeInterval(9), enabled: false, rattleBusy: false))
    }

    func testDismissLastsUntilTheMicIsReleased() {
        var r = MeetingDetector.Rules()
        _ = r.update(users: ["Google Chrome"], now: t0, enabled: true, rattleBusy: false)
        XCTAssertNotNil(r.update(users: ["Google Chrome"], now: t0.addingTimeInterval(6), enabled: true, rattleBusy: false))
        r.dismiss()
        XCTAssertNil(r.update(users: ["Google Chrome"], now: t0.addingTimeInterval(60), enabled: true, rattleBusy: false))
        XCTAssertNil(r.update(users: [], now: t0.addingTimeInterval(61), enabled: true, rattleBusy: false))
        // The next call is offered again, after it settles.
        XCTAssertNil(r.update(users: ["Zoom"], now: t0.addingTimeInterval(100), enabled: true, rattleBusy: false))
        XCTAssertEqual(r.update(users: ["Zoom"], now: t0.addingTimeInterval(105), enabled: true, rattleBusy: false), "Zoom")
    }

    func testHelpersAndSystemListeners() {
        XCTAssertEqual(MeetingDetector.ownerBundleID("com.google.Chrome.helper"), "com.google.Chrome")
        XCTAssertEqual(MeetingDetector.ownerBundleID("com.google.Chrome.helper.Renderer"), "com.google.Chrome")
        XCTAssertEqual(MeetingDetector.ownerBundleID("us.zoom.xos"), "us.zoom.xos")
        XCTAssertTrue(MeetingDetector.ignored(bundleID: "com.apple.corespeechd"))
        XCTAssertFalse(MeetingDetector.ignored(bundleID: "com.apple.FaceTime"))
    }

    func testReadsCoreAudioWithoutCrashing() {
        print("mic users now:", MeetingDetector.micUsers())
    }

    func testBrowserCallsAreLeftToTheLinkedExtensionOnly() {
        XCTAssertTrue(MeetingDetector.skipped(owner: "com.google.Chrome", browserOffersMeetings: true))
        XCTAssertTrue(MeetingDetector.skipped(owner: "com.brave.Browser", browserOffersMeetings: true))
        XCTAssertFalse(MeetingDetector.skipped(owner: "com.google.Chrome", browserOffersMeetings: false), "no extension offering: the app still offers")
        XCTAssertFalse(MeetingDetector.skipped(owner: "us.zoom.xos", browserOffersMeetings: true), "native call apps are always the app's")
        XCTAssertFalse(MeetingDetector.skipped(owner: "com.apple.Safari", browserOffersMeetings: true), "the extension isn't in Safari")
    }
}
