import XCTest
@testable import Rattle

final class FlowBarEdgeTests: XCTestCase {
    func testOldSettingsFileDefaultsToBottomAlwaysShown() throws {
        let s = try JSONDecoder().decode(Settings.self, from: Data("{}".utf8))
        XCTAssertEqual(s.flowBarEdge, .bottom)
        XCTAssertTrue(s.flowBarAlwaysShow)
    }

    func testEdgeAndAlwaysShowRoundTrip() throws {
        var s = Settings()
        s.flowBarEdge = .right
        s.flowBarAlwaysShow = false
        let back = try JSONDecoder().decode(Settings.self, from: JSONEncoder().encode(s))
        XCTAssertEqual(back.flowBarEdge, .right)
        XCTAssertFalse(back.flowBarAlwaysShow)
    }

    /// A pointer on the bar's centre line, `depth` in from the edge, maps to the same canonical point on every edge.
    func testPointerMapsBackToBarCoordinates() {
        let along: CGFloat = 200, depth: CGFloat = 12
        for edge in FlowBarEdge.allCases {
            let w = edge.windowSize
            // Where the bar's point lands on screen (SwiftUI, y down), then as an AppKit view point (y up).
            let s = edge.screenPoint(along: along, depth: depth)
            let view = CGPoint(x: s.x, y: w.height - s.y)
            let c = edge.canonical(fromView: view, size: w)
            XCTAssertEqual(c.x, along, accuracy: 0.001, "\(edge)")
            XCTAssertEqual(c.y, depth, accuracy: 0.001, "\(edge)")
        }
    }
}
