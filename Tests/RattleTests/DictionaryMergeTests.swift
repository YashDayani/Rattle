import XCTest
@testable import Rattle

@MainActor
final class DictionaryMergeTests: XCTestCase {
    func testAddsNewWordsOnceAndKeepsExistingEntries() {
        let existing = [DictionaryEntry(word: "Groq", replacement: nil), DictionaryEntry(word: "ahmd", replacement: "Ahmedabad")]
        let r = BridgeRouter.merge(["groq", " Ahmedabad ", "pnpm", "pnpm", "", "two\nlines", String(repeating: "x", count: 101)], into: existing)
        XCTAssertEqual(r.added, 2)
        XCTAssertEqual(r.entries.map(\.word), ["Groq", "ahmd", "Ahmedabad", "pnpm"])
        XCTAssertEqual(r.entries.first?.word, "Groq", "existing entries are untouched")
    }
}
