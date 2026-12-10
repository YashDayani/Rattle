import AppKit
import XCTest
@testable import Rattle

@MainActor
final class SiteIconsTests: XCTestCase {
    private func tempDir() -> URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("site-icons-\(UUID().uuidString)")
    }

    private func square(_ color: NSColor, _ size: CGFloat = 64) -> NSImage {
        NSImage(size: NSSize(width: size, height: size), flipped: false) { rect in color.setFill(); rect.fill(); return true }
    }

    func testKeyIsTheHostWithoutWWWAndRejectsOddHosts() {
        XCTAssertEqual(SiteIcons.key(for: "https://mail.google.com/mail/u/0/#inbox"), "mail.google.com")
        XCTAssertEqual(SiteIcons.key(for: "https://WWW.Example.com/a"), "example.com")
        XCTAssertNil(SiteIcons.key(for: "not a url"))
        XCTAssertNil(SiteIcons.key(for: "file:///etc/passwd"))
    }

    func testRemembersOneSmallPNGPerSiteAndServesItBack() throws {
        let dir = tempDir()
        let icons = SiteIcons(dir: dir)
        XCTAssertNil(icons.icon(for: "https://mail.google.com/"), "unknown sites keep the globe")

        icons.remember(square(.red), for: "https://mail.google.com/mail/u/0/")
        let file = dir.appendingPathComponent("mail.google.com.png")
        let rep = try XCTUnwrap(NSBitmapImageRep(data: Data(contentsOf: file)))
        XCTAssertEqual(rep.pixelsWide, SiteIcons.pixels)
        XCTAssertNotNil(icons.icon(for: "https://mail.google.com/other"))

        // A fresh store (the next launch) reads it from disk.
        XCTAssertNotNil(SiteIcons(dir: dir).icon(for: "https://mail.google.com/"))
        try? FileManager.default.removeItem(at: dir)
    }

    func testNoIconOrNoHostWritesNothing() {
        let dir = tempDir()
        let icons = SiteIcons(dir: dir)
        icons.remember(nil, for: "https://example.com/")
        icons.remember(square(.blue), for: "about:blank")
        XCTAssertFalse(FileManager.default.fileExists(atPath: dir.path))
    }
}
