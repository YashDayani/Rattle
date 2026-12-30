import XCTest
@testable import Rattle

final class CorrectionLearnerTests: XCTestCase {
    private let ordinary: Set<String> = ["cloud", "the", "feed", "space", "good", "great", "is", "a", "to", "two", "right"]
    private func isOrdinary(_ w: String) -> Bool { ordinary.contains(w) }

    private func fixes(_ before: String, _ after: String, inserted: String) -> [Fix] {
        let start = FixWatcher.insertionStart(of: inserted, in: before, caret: nil)!
        return FixFinder.fixes(before: before, after: after, window: FixFinder.window(in: before, insertedAt: start, text: inserted))
    }

    func testFindsACorrectedWord() {
        let typed = "I asked cloud to write the tests."
        XCTAssertEqual(fixes(typed, "I asked Claude to write the tests.", inserted: typed), [Fix(heard: "cloud", meant: "Claude")])
    }

    func testFindsSeveralCorrectionsAndJoinedWords() {
        let typed = "feed space runs on cube control, mostly"
        XCTAssertEqual(fixes(typed, "Feedspace runs on kubectl, mostly", inserted: typed),
                       [Fix(heard: "feed space", meant: "Feedspace"), Fix(heard: "cube control", meant: "kubectl")])
    }

    func testIgnoresRewordingPunctuationAndTextTypedAfterwards() {
        let typed = "that is good"
        XCTAssertEqual(fixes(typed, "that is great", inserted: typed), [])
        XCTAssertEqual(fixes(typed, "that is good.", inserted: typed), [])
        XCTAssertEqual(fixes(typed, "that is good and here is some more", inserted: typed), [])
        XCTAssertEqual(fixes(typed, "", inserted: typed), [])
    }

    func testIgnoresEditsOutsideWhatRattleTyped() {
        let before = "Dear Jon, I asked cloud about it"
        XCTAssertEqual(fixes(before, "Dear John, I asked Claude about it", inserted: "I asked cloud about it"),
                       [Fix(heard: "cloud", meant: "Claude")])
    }

    func testUsesTheCaretToFindTheRightCopy() {
        let value = "cloud nine. cloud nine."
        XCTAssertEqual(FixWatcher.insertionStart(of: "cloud nine.", in: value, caret: 11), 0)
        XCTAssertEqual(FixWatcher.insertionStart(of: "cloud nine.", in: value, caret: nil), 12)
        XCTAssertNil(FixWatcher.insertionStart(of: "missing", in: value, caret: 3))
    }

    func testFirstFixAddsTheWordAndSecondFixOfAnEverydayWordAddsNoRewrite() {
        let fix = [Fix(heard: "cloud", meant: "Claude")]
        let once = Learning.apply(fix, dictionary: [], seen: [], isOrdinary: isOrdinary)
        XCTAssertEqual(once.dictionary.map(\.word), ["Claude"])
        XCTAssertNil(once.dictionary[0].replacement)
        XCTAssertEqual(once.dictionary[0].learned, true)
        XCTAssertEqual(once.learned, ["Claude"])
        let twice = Learning.apply(fix, dictionary: once.dictionary, seen: once.seen, isOrdinary: isOrdinary)
        XCTAssertEqual(twice.dictionary, once.dictionary, "\"cloud\" stays an ordinary word")
        XCTAssertEqual(twice.seen.first?.count, 2)
        XCTAssertEqual(twice.learned, [])
    }

    func testRepeatedFixOfAPhraseBecomesAReplacement() {
        let fix = [Fix(heard: "feed space", meant: "Feedspace")]
        let once = Learning.apply(fix, dictionary: [], seen: [], isOrdinary: isOrdinary)
        XCTAssertEqual(once.dictionary.map(\.word), ["Feedspace"])
        let twice = Learning.apply(fix, dictionary: once.dictionary, seen: once.seen, isOrdinary: isOrdinary)
        XCTAssertEqual(twice.dictionary.first, DictionaryEntry(id: twice.dictionary[0].id, word: "feed space", replacement: "Feedspace", learned: true))
        XCTAssertEqual(twice.learned, ["feed space → Feedspace"])
        let third = Learning.apply(fix, dictionary: twice.dictionary, seen: twice.seen, isOrdinary: isOrdinary)
        XCTAssertEqual(third.dictionary, twice.dictionary, "nothing is added twice")
    }

    func testEverydayWordsAndSentenceCapitalsAreNotLearned() {
        let r = Learning.apply([Fix(heard: "to", meant: "two"), Fix(heard: "the", meant: "The")], dictionary: [], seen: [], isOrdinary: isOrdinary)
        let again = Learning.apply([Fix(heard: "to", meant: "two"), Fix(heard: "the", meant: "The")], dictionary: r.dictionary, seen: r.seen, isOrdinary: isOrdinary)
        XCTAssertEqual(again.dictionary, [])
    }

    func testSettingDefaultsOnAndRoundTrips() throws {
        XCTAssertTrue(try JSONDecoder().decode(Settings.self, from: Data("{}".utf8)).learnFromFixes)
        var s = Settings(); s.learnFromFixes = false
        XCTAssertFalse(try JSONDecoder().decode(Settings.self, from: JSONEncoder().encode(s)).learnFromFixes)
    }
}
