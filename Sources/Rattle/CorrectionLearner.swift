import Foundation

/// A word or short phrase Rattle typed, and what the user changed it to.
struct Fix: Equatable {
    var heard: String
    var meant: String
}

/// How often a fix has been made. Kept so a rewrite is only learned once the same fix repeats.
struct SeenFix: Codable, Equatable {
    var heard: String
    var meant: String
    var count: Int
    var last: Date
}

/// Finds the words the user corrected by comparing a text field right after Rattle typed into it with the same
/// field a little later.
enum FixFinder {
    /// Longest stretch of changed words that is still compared; a bigger change is a rewrite, not a correction.
    static let maxChanged = 300
    /// A correction is at most this many words on either side.
    static let maxPhrase = 3

    /// The words of `s` without the punctuation around them.
    static func words(_ s: String) -> [String] {
        s.split(whereSeparator: \.isWhitespace).compactMap { w in
            let core = w.trimmingCharacters(in: .punctuationCharacters)
            return core.isEmpty ? nil : core
        }
    }

    /// Which words of `field` the text Rattle typed covers, given where it starts (UTF-16 offset) and what it is.
    static func window(in field: String, insertedAt start: Int, text: String) -> Range<Int> {
        let ns = field as NSString
        let before = ns.substring(to: min(max(start, 0), ns.length))
        let through = ns.substring(to: min(max(start, 0) + (text as NSString).length, ns.length))
        // Typed straight after a letter, the first word joins the one before it.
        let joined = before.last.map { !$0.isWhitespace } ?? false
        let lower = max(0, words(before).count - (joined ? 1 : 0))
        return lower..<max(lower, words(through).count)
    }

    /// The corrections made between `before` and `after`, counting only words inside `window` (word indexes of `before`).
    static func fixes(before: String, after: String, window: Range<Int>) -> [Fix] {
        let a = words(before), b = words(after)
        var p = 0
        while p < a.count, p < b.count, a[p] == b[p] { p += 1 }
        var s = 0
        while s < a.count - p, s < b.count - p, a[a.count - 1 - s] == b[b.count - 1 - s] { s += 1 }
        let x = Array(a[p..<(a.count - s)]), y = Array(b[p..<(b.count - s)])
        guard !x.isEmpty, !y.isEmpty, x.count <= maxChanged, y.count <= maxChanged else { return [] }

        // Longest common subsequence, then walk it to get runs of removed and added words.
        var lcs = Array(repeating: Array(repeating: 0, count: y.count + 1), count: x.count + 1)
        for i in stride(from: x.count - 1, through: 0, by: -1) {
            for j in stride(from: y.count - 1, through: 0, by: -1) {
                lcs[i][j] = x[i] == y[j] ? lcs[i + 1][j + 1] + 1 : max(lcs[i + 1][j], lcs[i][j + 1])
            }
        }
        var out: [Fix] = []
        var removed: [Int] = [], added: [String] = []
        func close() {
            defer { removed = []; added = [] }
            guard (1...maxPhrase).contains(removed.count), (1...maxPhrase).contains(added.count),
                  removed.allSatisfy({ window.contains($0 + p) }) else { return }
            let fix = Fix(heard: removed.map { x[$0] }.joined(separator: " "), meant: added.joined(separator: " "))
            if soundsAlike(fix.heard, fix.meant) { out.append(fix) }
        }
        var i = 0, j = 0
        while i < x.count || j < y.count {
            if i < x.count, j < y.count, x[i] == y[j] { close(); i += 1; j += 1 }
            else if j < y.count, i == x.count || lcs[i][j + 1] >= lcs[i + 1][j] { added.append(y[j]); j += 1 }
            else { removed.append(i); i += 1 }
        }
        close()
        return out
    }

    /// Whether `meant` could be what was said when Rattle wrote `heard`: the same letters with other capitals or
    /// spacing, or a spelling that is at least half the same. Keeps rewording ("good" to "great") out.
    static func soundsAlike(_ heard: String, _ meant: String) -> Bool {
        let h = letters(heard), m = letters(meant)
        guard !h.isEmpty, !m.isEmpty else { return false }
        if h == m { return heard != meant }
        return Double(distance(h, m)) / Double(max(h.count, m.count)) <= 0.5
    }

    private static func letters(_ s: String) -> [Character] {
        Array(s.lowercased()).filter { $0.isLetter || $0.isNumber }
    }

    /// Edit distance between two spellings.
    private static func distance(_ a: [Character], _ b: [Character]) -> Int {
        var row = Array(0...b.count)
        for i in 1...a.count {
            var prev = row[0]
            row[0] = i
            for j in 1...b.count {
                let cur = row[j]
                row[j] = a[i - 1] == b[j - 1] ? prev : min(prev, row[j], row[j - 1]) + 1
                prev = cur
            }
        }
        return row[b.count]
    }
}

/// Turns corrections into dictionary entries.
///
/// The first time a fix is seen, an unusual word the user typed (a name, a product) is added as a plain word: Rattle
/// then knows its spelling and hints it to the speech model, and nothing is rewritten. When the same fix is made a
/// second time, it becomes a replacement, unless the word Rattle heard is an everyday word on its own ("cloud"),
/// which must stay usable.
enum Learning {
    /// A fix made this many times becomes a replacement.
    static let repeatsForReplacement = 2
    static let maxSeen = 500

    struct Result: Equatable {
        var dictionary: [DictionaryEntry]
        var seen: [SeenFix]
        /// What was added, as shown to the user: "Claude" or "feed space → Feedspace".
        var learned: [String]
    }

    static func apply(_ fixes: [Fix], dictionary: [DictionaryEntry], seen: [SeenFix], now: Date = Date(), isOrdinary: (String) -> Bool) -> Result {
        var dict = dictionary, seen = seen, learned: [String] = []
        for fix in fixes {
            let count: Int
            if let i = seen.firstIndex(where: { $0.heard.lowercased() == fix.heard.lowercased() && $0.meant == fix.meant }) {
                seen[i].count += 1; seen[i].last = now; count = seen[i].count
            } else {
                seen.append(SeenFix(heard: fix.heard, meant: fix.meant, count: 1, last: now)); count = 1
            }

            let meantKey = fix.meant.lowercased(), heardKey = fix.heard.lowercased()
            let meantWords = FixFinder.words(fix.meant)
            let unusual = fix.meant.count > 1 && meantWords.contains { !isOrdinary($0.lowercased()) }
            let known = dict.contains { $0.word.lowercased() == meantKey || $0.replacement?.lowercased() == meantKey }
            if unusual && !known {
                dict.insert(DictionaryEntry(word: fix.meant, replacement: nil, learned: true), at: 0)
                learned.append(fix.meant)
            }

            let heardWords = FixFinder.words(fix.heard)
            let everyday = heardWords.count == 1 && isOrdinary(heardKey)
            let taken = dict.contains { $0.word.lowercased() == heardKey }
            if count >= repeatsForReplacement, heardKey != meantKey, !everyday, !taken {
                dict.insert(DictionaryEntry(word: fix.heard, replacement: fix.meant, learned: true), at: 0)
                learned.append("\(fix.heard) → \(fix.meant)")
            }
        }
        if seen.count > maxSeen { seen = Array(seen.sorted { $0.last > $1.last }.prefix(maxSeen)) }
        return Result(dictionary: dict, seen: seen, learned: learned)
    }
}
