import AppKit
import Combine

/// Site icons for history, notes and meetings: the favicon Chrome sends while you dictate into a page, kept as
/// one small PNG per site in Application Support/Rattle/SiteIcons. A site never dictated into has none, and its
/// chip keeps the globe.
@MainActor
final class SiteIcons: ObservableObject {
    static let shared = SiteIcons()

    /// Stored icons are redrawn at this size: enough for a 14pt chip on a Retina screen.
    nonisolated static let pixels = 32

    private let dir: URL
    /// Loaded icons, and `nil` for sites known to have none, so a long history reads each file once.
    private var cache: [String: NSImage?] = [:]

    init(dir: URL = AppStore.supportDir.appendingPathComponent("SiteIcons")) {
        self.dir = dir
    }

    /// The key for a page: its host without "www.", lowercased; nil for anything that is not a plain host name.
    nonisolated static func key(for url: String) -> String? {
        guard var host = URL(string: url)?.host?.lowercased(), !host.isEmpty else { return nil }
        if host.hasPrefix("www.") { host.removeFirst(4) }
        let allowed = Set("abcdefghijklmnopqrstuvwxyz0123456789.-")
        guard host.count <= 253, host.allSatisfy(allowed.contains), !host.hasPrefix(".") else { return nil }
        return host
    }

    func icon(for url: String) -> NSImage? {
        guard let key = Self.key(for: url) else { return nil }
        if let hit = cache[key] { return hit }
        let image = NSImage(contentsOf: file(key))
        cache[key] = .some(image)
        return image
    }

    /// Keeps the icon a page sent. Redrawn as a PNG, so nothing the page sent is written to disk as is.
    func remember(_ image: NSImage?, for url: String) {
        guard let image, let key = Self.key(for: url), let png = Self.png(image) else { return }
        if (try? Data(contentsOf: file(key))) == png { cache[key] = .some(NSImage(data: png)); return }
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        guard (try? png.write(to: file(key), options: .atomic)) != nil else { return }
        objectWillChange.send()
        cache[key] = .some(NSImage(data: png))
    }

    private func file(_ key: String) -> URL { dir.appendingPathComponent(key + ".png") }

    nonisolated static func png(_ image: NSImage) -> Data? {
        guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels, bitsPerSample: 8,
                                         samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
                                         bytesPerRow: 0, bitsPerPixel: 0) else { return nil }
        NSGraphicsContext.saveGraphicsState()
        defer { NSGraphicsContext.restoreGraphicsState() }
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        NSGraphicsContext.current?.imageInterpolation = .high
        image.draw(in: NSRect(x: 0, y: 0, width: pixels, height: pixels), from: .zero, operation: .copy, fraction: 1)
        return rep.representation(using: .png, properties: [:])
    }
}
