import XCTest
@testable import Rattle

final class StyleTests: XCTestCase {
    func testEachPlacedStyleHasAnAIGuideAndOtherIsLeftAlone() {
        XCTAssertTrue(StyleCategory.email.aiGuide?.contains("email") ?? false)
        XCTAssertNotNil(StyleCategory.work.aiGuide)
        XCTAssertNotNil(StyleCategory.personal.aiGuide)
        XCTAssertNil(StyleCategory.other.aiGuide)
    }

    func testASnippetExpansionIsMarkedSoNoAIReshapesIt() {
        let snips = [Snippet(trigger: "my address", expansion: "12 High Street")]
        let r = TextProcessor.processDetailed(raw: "My address.", settings: Settings(), dictionary: [], snippets: snips, category: .email)
        XCTAssertEqual(r.text, "12 High Street")
        XCTAssertTrue(r.snippet)
        XCTAssertFalse(TextProcessor.processDetailed(raw: "hello there", settings: Settings(), dictionary: [], snippets: snips, category: .email).snippet)
    }

    func testToneIsReappliedAfterTheAIStepAndIsStable() {
        XCTAssertEqual(TextProcessor.applyTone("Hey. See you soon.", .veryCasual), "hey. see you soon.")
        XCTAssertEqual(TextProcessor.applyTone("See you soon.", .casual), "See you soon")
        XCTAssertEqual(TextProcessor.applyTone(TextProcessor.applyTone("See you soon.", .casual), .casual), "See you soon")
    }

    func testAIStylingIsOnByDefaultButNeedsAnAIModel() throws {
        var s = Settings()
        XCTAssertTrue(s.styleWithAI)
        XCTAssertFalse(s.aiConfigured, "the default local address alone is not an AI set up")
        s.llmModel = "gpt-4o-mini"
        XCTAssertTrue(s.aiConfigured)
        let old = try JSONDecoder().decode(Settings.self, from: Data("{}".utf8))
        XCTAssertTrue(old.styleWithAI, "settings files from before this keep the default")
    }
}
