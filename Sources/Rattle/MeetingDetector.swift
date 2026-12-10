import Cocoa
import Combine
import CoreAudio
import SwiftUI

/// Notices when another app starts using the microphone (a Zoom, Meet, Teams or FaceTime call) and offers to
/// record it, the way a call starts in Granola. Polls Core Audio's per-process input state every two seconds,
/// which needs no permission: it never opens the mic itself.
@MainActor
final class MeetingDetector {
    static let shared = MeetingDetector()

    /// What the detector decides on each poll. Kept free of Core Audio so it can be tested.
    struct Rules {
        /// How long another app must hold the mic before Rattle asks. Skips short voice notes and mic checks.
        static let settle: TimeInterval = 5
        private(set) var since: Date?
        private(set) var dismissed = false

        /// Returns the app to offer a recording for, or nil to show nothing.
        mutating func update(users: [String], now: Date, enabled: Bool, rattleBusy: Bool) -> String? {
            guard let app = users.first else {
                // The call ended: the next one gets a fresh offer.
                since = nil; dismissed = false
                return nil
            }
            if since == nil { since = now }
            guard enabled, !rattleBusy, !dismissed, let since, now.timeIntervalSince(since) >= Self.settle else { return nil }
            return app
        }

        /// The user closed the offer: stay quiet until the mic is released.
        mutating func dismiss() { dismissed = true }
    }

    /// The app currently being offered, nil when nothing is shown.
    @Published private(set) var offeredApp: String?
    private var rules = Rules()
    private var timer: Timer?
    private let prompt = MeetingPromptWindow()

    func start() {
        guard timer == nil else { return }
        timer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { _ in
            MainActor.assumeIsolated { MeetingDetector.shared.poll() }
        }
    }

    func record() {
        hide()
        rules.dismiss()
        NotetakerController.shared.start()
    }

    func dismiss() {
        rules.dismiss()
        hide()
    }

    private func poll() {
        let busy = NotetakerController.shared.state != .idle || DictationController.shared.phase != .idle
        let app = rules.update(users: Self.micUsers(skipBrowsers: BridgeServer.shared.browserOffersMeetings), now: Date(),
                               enabled: AppStore.shared.settings.notetakerOfferWhenMicInUse, rattleBusy: busy)
        guard app != offeredApp else { return }
        offeredApp = app
        if let app { prompt.show(app: app) } else { prompt.hide() }
    }

    private func hide() {
        offeredApp = nil
        prompt.hide()
    }

    // MARK: Core Audio

    /// Processes Rattle never offers to record: itself, and macOS listening for Siri or dictation.
    static func ignored(bundleID: String) -> Bool {
        if bundleID == Bundle.main.bundleIdentifier { return true }
        let system = ["com.apple.siri", "com.apple.corespeech", "com.apple.SpeechRecognitionCore", "com.apple.assistant",
                      "com.apple.dictation", "com.apple.accessibility", "com.apple.CoreSpeech", "com.apple.voicebanking"]
        return system.contains { bundleID.hasPrefix($0) }
    }

    /// The app a helper process belongs to: Chrome's mic runs in "com.google.Chrome.helper".
    static func ownerBundleID(_ bundleID: String) -> String {
        guard let r = bundleID.range(of: ".helper", options: .caseInsensitive) else { return bundleID }
        return String(bundleID[..<r.lowerBound])
    }

    /// A browser's call is the extension's to offer while it says it does (`prefs`): one prompt per call, in the tab.
    static func skipped(owner: String, browserOffersMeetings: Bool) -> Bool {
        browserOffersMeetings && BrowserContextStore.isBrowser(owner)
    }

    /// Names of the other apps reading from a microphone right now.
    static func micUsers(skipBrowsers: Bool = false) -> [String] {
        let me = ProcessInfo.processInfo.processIdentifier
        var names: [String] = []
        for process in objects(AudioObjectID(kAudioObjectSystemObject), kAudioHardwarePropertyProcessObjectList) {
            guard uint32(process, kAudioProcessPropertyIsRunningInput) == 1 else { continue }
            let pid: pid_t = value(process, kAudioProcessPropertyPID) ?? 0
            guard pid != me, let raw = string(process, kAudioProcessPropertyBundleID), !ignored(bundleID: raw) else { continue }
            let owner = ownerBundleID(raw)
            if skipped(owner: owner, browserOffersMeetings: skipBrowsers) { continue }
            let app = NSRunningApplication.runningApplications(withBundleIdentifier: owner).first ?? NSRunningApplication(processIdentifier: pid)
            if app?.processIdentifier == me { continue }
            let name = app?.localizedName ?? owner.components(separatedBy: ".").last ?? owner
            if !names.contains(name) { names.append(name) }
        }
        return names
    }

    private static func address(_ selector: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
        AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    }

    private static func objects(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector) -> [AudioObjectID] {
        var a = address(selector)
        var size: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(object, &a, 0, nil, &size) == noErr, size > 0 else { return [] }
        var ids = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
        guard AudioObjectGetPropertyData(object, &a, 0, nil, &size, &ids) == noErr else { return [] }
        return ids
    }

    private static func value<T>(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector) -> T? {
        var a = address(selector)
        var size = UInt32(MemoryLayout<T>.size)
        let p = UnsafeMutableRawPointer.allocate(byteCount: Int(size), alignment: MemoryLayout<T>.alignment)
        defer { p.deallocate() }
        guard AudioObjectGetPropertyData(object, &a, 0, nil, &size, p) == noErr else { return nil }
        return p.load(as: T.self)
    }

    private static func uint32(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector) -> UInt32? { value(object, selector) }

    private static func string(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector) -> String? {
        var a = address(selector)
        var size = UInt32(MemoryLayout<CFString?>.size)
        var s: Unmanaged<CFString>?
        guard AudioObjectGetPropertyData(object, &a, 0, nil, &size, &s) == noErr, let s else { return nil }
        let text = s.takeRetainedValue() as String
        return text.isEmpty ? nil : text
    }
}

/// A small card at the top right of the screen: "Record this call?"
@MainActor
final class MeetingPromptWindow {
    private var panel: NSPanel?
    private let size = NSSize(width: 392, height: 84)

    func show(app: String) {
        let panel = self.panel ?? make()
        self.panel = panel
        (panel.contentView as? NSHostingView<MeetingPromptView>)?.rootView = MeetingPromptView(app: app)
        guard let screen = NSScreen.main else { return }
        let f = screen.visibleFrame
        let origin = NSPoint(x: f.maxX - size.width - 12, y: f.maxY - size.height - 12)
        if !panel.isVisible {
            panel.setFrameOrigin(NSPoint(x: origin.x, y: origin.y + 8))
            panel.alphaValue = 0
            panel.orderFrontRegardless()
        }
        NSAnimationContext.runAnimationGroup { ctx in
            ctx.duration = 0.2
            panel.animator().setFrameOrigin(origin)
            panel.animator().alphaValue = 1
        }
    }

    func hide() {
        guard let panel, panel.isVisible else { return }
        NSAnimationContext.runAnimationGroup({ ctx in
            ctx.duration = 0.15
            panel.animator().alphaValue = 0
        }, completionHandler: { MainActor.assumeIsolated { panel.orderOut(nil) } })
    }

    private func make() -> NSPanel {
        let p = NSPanel(contentRect: NSRect(origin: .zero, size: size), styleMask: [.borderless, .nonactivatingPanel],
                        backing: .buffered, defer: false)
        p.isFloatingPanel = true
        p.level = .statusBar
        p.backgroundColor = .clear
        p.isOpaque = false
        p.hasShadow = false
        p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        p.contentView = NSHostingView(rootView: MeetingPromptView(app: ""))
        return p
    }
}

struct MeetingPromptView: View {
    let app: String

    var body: some View {
        HStack(spacing: 12) {
            ZStack {
                Circle().fill(Theme.button).frame(width: 36, height: 36)
                Icon("record.circle", 18).foregroundStyle(Theme.ink)
            }
            VStack(alignment: .leading, spacing: 1) {
                Text("Record this call?").font(Theme.sans(14, .semibold)).foregroundStyle(Theme.ink)
                Text("\(app) is using the mic").font(Theme.sans(12.5)).foregroundStyle(Theme.muted).lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button { MeetingDetector.shared.record() } label: {
                Text("Record").font(Theme.sans(13, .medium)).foregroundStyle(Theme.onInk)
                    .padding(.horizontal, 14).frame(height: 30)
                    .background(RoundedRectangle(cornerRadius: Theme.Radius.md).fill(Theme.ink))
            }.buttonStyle(.press).pointer()
            Button { MeetingDetector.shared.dismiss() } label: {
                Icon("xmark", 12).foregroundStyle(Theme.muted).frame(width: 24, height: 24)
                    .background(Circle().fill(Theme.button))
            }.buttonStyle(.press).pointer().help("Not this call")
        }
        .padding(.leading, 14).padding(.trailing, 12)
        .frame(width: 380, height: 68)
        .background(RoundedRectangle(cornerRadius: Theme.Radius.lg).fill(Theme.panel))
        .overlay(RoundedRectangle(cornerRadius: Theme.Radius.lg).strokeBorder(Theme.line))
        .shadow(color: .black.opacity(0.14), radius: 12, y: 4)
        .frame(width: 392, height: 84)
    }
}
