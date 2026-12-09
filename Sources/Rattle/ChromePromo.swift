import SwiftUI

/// The Home banner that points people to the Rattle Chrome extension: "get it" when it isn't installed,
/// "link it" when it is installed but has never linked. Once the extension links, or the banner is closed,
/// it never shows again, even while the extension is disconnected later.
enum ChromePromo {
    enum State: Equatable { case hidden, install, connect }

    static let storeURL = URL(string: "https://chromewebstore.google.com/detail/rattle/\(Bridge.storeExtensionID)")!
    static let linkedOnceKey = "promo.chrome.linkedOnce"
    static let dismissedKey = "promo.chrome.dismissed"

    static func state(linkedOnce: Bool, dismissed: Bool, linkedNow: Bool, installed: Bool) -> State {
        if linkedOnce || dismissed || linkedNow { return .hidden }
        return installed ? .connect : .install
    }

    /// Called whenever an extension says hello.
    static func noteLinked(_ defaults: UserDefaults = .standard) {
        if !defaults.bool(forKey: linkedOnceKey) { defaults.set(true, forKey: linkedOnceKey) }
    }

    /// Whether the Rattle extension is installed in any profile of any Chromium browser on this Mac.
    /// Store installs have an `Extensions/<id>` folder; unpacked builds only appear in the profile's preferences.
    static func extensionInstalled(home: URL = FileManager.default.homeDirectoryForCurrentUser) -> Bool {
        let fm = FileManager.default
        let support = home.appendingPathComponent("Library/Application Support")
        for root in BridgeInstaller.browserRoots {
            let base = support.appendingPathComponent(root)
            guard let entries = try? fm.contentsOfDirectory(atPath: base.path) else { continue }
            for entry in entries where entry == "Default" || entry.hasPrefix("Profile ") {
                let profile = base.appendingPathComponent(entry)
                if Bridge.extensionIDs.contains(where: { fm.fileExists(atPath: profile.appendingPathComponent("Extensions/\($0)").path) }) { return true }
                for file in ["Secure Preferences", "Preferences"] {
                    guard let data = try? Data(contentsOf: profile.appendingPathComponent(file)) else { continue }
                    if Bridge.extensionIDs.contains(where: { data.range(of: Data($0.utf8)) != nil }) { return true }
                }
            }
        }
        return false
    }
}

struct ChromePromoBanner: View {
    @ObservedObject private var server = BridgeServer.shared
    @AppStorage(ChromePromo.linkedOnceKey) private var linkedOnce = false
    @AppStorage(ChromePromo.dismissedKey) private var dismissed = false
    @LocalState private var installed: Bool?
    /// Fixes the state, for previews and screenshots.
    var forced: ChromePromo.State? = nil

    private var state: ChromePromo.State {
        if let forced { return forced }
        // Wait for the check so the banner never flips from "get it" to "link it" on screen.
        guard let installed else { return .hidden }
        return ChromePromo.state(linkedOnce: linkedOnce, dismissed: dismissed, linkedNow: server.isLinked, installed: installed)
    }

    var body: some View {
        Group {
            switch state {
            case .hidden: EmptyView()
            case .install:
                banner(before: "Rattle, ", italic: "in your browser",
                       body: "Knows the site you type in, records calls, and shares history with this app.") {
                    promoButton("Get the extension") { NSWorkspace.shared.open(ChromePromo.storeURL) }
                }
            case .connect:
                banner(before: "Link ", italic: "Chrome",
                       body: "The extension is installed. Link it once to share history, Styles and meetings.") {
                    promoButton("Show me how") { Router.shared.openSettings(.chrome) }
                }
            }
        }
        .task {
            guard installed == nil, !linkedOnce, !dismissed else { return }
            installed = await Task.detached(priority: .utility) { ChromePromo.extensionInstalled() }.value
        }
    }

    private func banner<Buttons: View>(before: String, italic: String, body: String,
                                       @ViewBuilder buttons: () -> Buttons) -> some View {
        HStack(spacing: 16) {
            VStack(alignment: .leading, spacing: 2) {
                (Text(before).font(Theme.serif(21)) + Text(italic).font(Theme.serif(21).italic()))
                    .foregroundStyle(Theme.ink)
                Text(body).font(Theme.sans(13)).foregroundStyle(Theme.ink.opacity(0.72)).lineLimit(2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            buttons()
            Button { withAnimation(Theme.Motion.standard) { dismissed = true } } label: {
                Icon("xmark", 13).foregroundStyle(Theme.ink.opacity(0.65)).frame(width: 24, height: 24)
                    .background(Circle().fill(Theme.ink.opacity(0.07)))
            }
            .buttonStyle(.press).pointer().help("Hide this")
        }
        .padding(.vertical, 14).padding(.leading, 20).padding(.trailing, 14)
        .background(PromoGlow())
        .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.lg))
        .overlay(RoundedRectangle(cornerRadius: Theme.Radius.lg).strokeBorder(Theme.ink.opacity(0.06)))
        .transition(.opacity)
    }

    private func promoButton(_ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).font(Theme.sans(13, .medium)).foregroundStyle(Theme.onInk)
                .padding(.horizontal, 14).frame(height: 32)
                .background(RoundedRectangle(cornerRadius: Theme.Radius.md).fill(Theme.ink))
        }.buttonStyle(.press).pointer()
    }
}

/// Warm paper with soft peach, sky and rose light, in the app's palette (light and dark).
private struct PromoGlow: View {
    var body: some View {
        GeometryReader { g in
            ZStack {
                Theme.promoBase
                Ellipse().fill(Theme.promoCool).frame(width: 320, height: 160).blur(radius: 50)
                    .position(x: 40, y: 0)
                Ellipse().fill(Theme.promoRose).frame(width: 300, height: 140).blur(radius: 55)
                    .position(x: g.size.width * 0.55, y: g.size.height + 20)
                Ellipse().fill(Theme.promoWarm).frame(width: 360, height: 180).blur(radius: 55)
                    .position(x: g.size.width - 60, y: g.size.height * 0.5)
            }
        }
    }
}
