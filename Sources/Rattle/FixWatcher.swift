import ApplicationServices
import Cocoa

/// Watches the text field Rattle just typed into, to learn from the words the user corrects there.
///
/// Reads the field through Accessibility, which Rattle already has permission for. The field's text stays in memory
/// only while it is watched; what is saved is the corrected words (learned-fixes.json and the dictionary). Password
/// fields are never read, and apps that don't expose their text field are skipped.
@MainActor
final class FixWatcher {
    static let shared = FixWatcher()

    /// Called with what was added to the dictionary, e.g. ["Claude"].
    var onLearned: (([String]) -> Void)?

    /// Fields longer than this (UTF-16 units) are not watched.
    static let maxFieldLength = 20_000
    private static let pollEvery: TimeInterval = 1.5
    private static let giveUpAfter: TimeInterval = 90

    private struct Session {
        let element: AXUIElement
        let before: String
        let window: Range<Int>
        let insertedWords: Set<String>
        var latest: String
        var unchangedPolls = 0
        let started = Date()
    }
    private var session: Session?
    private var timer: Timer?
    private var pending: Task<Void, Never>?

    /// Starts watching the focused field, once the paste of `text` has landed in it.
    func watch(inserted text: String) {
        finish()
        guard Permissions.accessibilityGranted else { Self.log("no Accessibility permission"); return }
        guard !FixFinder.words(text).isEmpty else { return }
        Self.log("dictation typed, waiting for the paste")
        pending = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 700_000_000)
            guard !Task.isCancelled else { return }
            self?.begin(text)
        }
    }

    private func begin(_ text: String) {
        guard let el = Self.focusedElement() else { Self.log("no focused field"); return }
        guard !Self.isSecure(el) else { Self.log("password field, skipped"); return }
        guard let value = Self.string(el, kAXValueAttribute) else { Self.log("the field's text can't be read (\(Self.string(el, kAXRoleAttribute) ?? "no role"))"); return }
        guard (value as NSString).length <= Self.maxFieldLength else { Self.log("field too long (\((value as NSString).length))"); return }
        guard let start = Self.insertionStart(of: text, in: value, caret: Self.caret(el)) else { Self.log("typed text not found in the field"); return }
        Self.log("watching a field (\(Self.string(el, kAXRoleAttribute) ?? "no role"))")
        session = Session(element: el, before: value, window: FixFinder.window(in: value, insertedAt: start, text: text),
                          insertedWords: Set(FixFinder.words(text)), latest: value)
        timer = Timer.scheduledTimer(withTimeInterval: Self.pollEvery, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.poll() }
        }
    }

    /// Why a field was or wasn't learned from, for Console. Never includes the field's text.
    private static func log(_ message: String) { NSLog("Rattle learn: \(message)") }

    /// Where `text` begins in `value`: just before the caret when the paste left it there, else its last occurrence.
    nonisolated static func insertionStart(of text: String, in value: String, caret: Int?) -> Int? {
        let v = value as NSString, len = (text as NSString).length
        if let caret, caret >= len, caret <= v.length, v.substring(with: NSRange(location: caret - len, length: len)) == text {
            return caret - len
        }
        let r = v.range(of: text, options: .backwards)
        return r.location == NSNotFound ? nil : r.location
    }

    private func poll() {
        guard var s = session else { return }
        let focused = Self.focusedElement().map { CFEqual($0, s.element) } ?? false
        let value = Self.string(s.element, kAXValueAttribute)
        if let value, stillThere(value, s) {
            if value == s.latest { s.unchangedPolls += 1 } else { s.latest = value; s.unchangedPolls = 0 }
            session = s
            if !focused { finish() }
            else if Date().timeIntervalSince(s.started) > Self.giveUpAfter {
                // Out of time: only trust the text if the user isn't in the middle of typing.
                if s.unchangedPolls == 0 { Self.log("timed out mid-edit"); cancel() } else { finish() }
            }
        } else {
            // The field was sent, cleared or closed. The last text seen is what the user ended up with.
            finish()
        }
    }

    /// Whether the field still holds most of what Rattle typed.
    private func stillThere(_ value: String, _ s: Session) -> Bool {
        let now = Set(FixFinder.words(value))
        return s.insertedWords.filter(now.contains).count * 2 >= s.insertedWords.count
    }

    private func cancel() {
        pending?.cancel(); pending = nil
        timer?.invalidate(); timer = nil
        session = nil
    }

    /// Stops watching and learns from what changed. Called when the field goes away and before the next dictation.
    func finish() {
        guard let s = session else { cancel(); return }
        cancel()
        let fixes = FixFinder.fixes(before: s.before, after: s.latest, window: s.window)
        Self.log("stopped watching, \(fixes.count) correction(s), text \(s.latest == s.before ? "unchanged" : "changed")")
        guard !fixes.isEmpty else { return }
        let store = AppStore.shared
        let r = Learning.apply(fixes, dictionary: store.dictionary, seen: store.seenFixes, isOrdinary: Self.isOrdinary)
        store.seenFixes = r.seen
        if r.dictionary != store.dictionary { store.dictionary = r.dictionary }
        if !r.learned.isEmpty { onLearned?(r.learned) }
    }

    /// An everyday word, by the system spell checker: it accepts it in lowercase.
    static func isOrdinary(_ word: String) -> Bool {
        NSSpellChecker.shared.checkSpelling(of: word, startingAt: 0).location == NSNotFound
    }

    // MARK: Accessibility

    private static func focusedElement() -> AXUIElement? {
        var v: CFTypeRef?
        guard AXUIElementCopyAttributeValue(AXUIElementCreateSystemWide(), kAXFocusedUIElementAttribute as CFString, &v) == .success,
              let v, CFGetTypeID(v) == AXUIElementGetTypeID() else { return nil }
        let el = v as! AXUIElement
        // A busy app must never hold up Rattle's main thread.
        AXUIElementSetMessagingTimeout(el, 0.25)
        return el
    }

    private static func string(_ el: AXUIElement, _ attribute: String) -> String? {
        var v: CFTypeRef?
        guard AXUIElementCopyAttributeValue(el, attribute as CFString, &v) == .success else { return nil }
        return v as? String
    }

    private static func isSecure(_ el: AXUIElement) -> Bool {
        string(el, kAXSubroleAttribute) == (kAXSecureTextFieldSubrole as String)
    }

    /// The end of the selection, in UTF-16 units.
    private static func caret(_ el: AXUIElement) -> Int? {
        var v: CFTypeRef?
        guard AXUIElementCopyAttributeValue(el, kAXSelectedTextRangeAttribute as CFString, &v) == .success,
              let v, CFGetTypeID(v) == AXValueGetTypeID() else { return nil }
        var range = CFRange()
        guard AXValueGetValue(v as! AXValue, .cfRange, &range) else { return nil }
        return range.location + range.length
    }
}
