import XCTest
@testable import Rattle

final class ChromePromoTests: XCTestCase {

    func testStates() {
        XCTAssertEqual(ChromePromo.state(linkedOnce: false, dismissed: false, linkedNow: false, installed: false), .install)
        XCTAssertEqual(ChromePromo.state(linkedOnce: false, dismissed: false, linkedNow: false, installed: true), .connect)
        XCTAssertEqual(ChromePromo.state(linkedOnce: false, dismissed: false, linkedNow: true, installed: true), .hidden)
        XCTAssertEqual(ChromePromo.state(linkedOnce: true, dismissed: false, linkedNow: false, installed: true), .hidden,
                       "once linked, a later disconnect never brings the banner back")
        XCTAssertEqual(ChromePromo.state(linkedOnce: false, dismissed: true, linkedNow: false, installed: false), .hidden)
    }

    func testNoteLinkedSticks() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "ChromePromoTests-\(UUID().uuidString)"))
        XCTAssertFalse(defaults.bool(forKey: ChromePromo.linkedOnceKey))
        ChromePromo.noteLinked(defaults)
        XCTAssertTrue(defaults.bool(forKey: ChromePromo.linkedOnceKey))
    }

    func testFindsTheExtensionInAnyProfile() throws {
        let home = FileManager.default.temporaryDirectory.appendingPathComponent("promo-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: home) }
        let chrome = home.appendingPathComponent("Library/Application Support/Google/Chrome")
        try FileManager.default.createDirectory(at: chrome.appendingPathComponent("Default"), withIntermediateDirectories: true)
        XCTAssertFalse(ChromePromo.extensionInstalled(home: home))

        // A store install in a second profile.
        let store = chrome.appendingPathComponent("Profile 2/Extensions/\(Bridge.storeExtensionID)")
        try FileManager.default.createDirectory(at: store, withIntermediateDirectories: true)
        XCTAssertTrue(ChromePromo.extensionInstalled(home: home))
        try FileManager.default.removeItem(at: chrome.appendingPathComponent("Profile 2"))

        // An unpacked build, only named in the profile's preferences.
        try Data(#"{"extensions":{"settings":{"\#(Bridge.devExtensionID)":{}}}}"#.utf8)
            .write(to: chrome.appendingPathComponent("Default/Secure Preferences"))
        XCTAssertTrue(ChromePromo.extensionInstalled(home: home))
    }
}
