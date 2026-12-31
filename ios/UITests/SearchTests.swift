import XCTest

final class SearchTests: XCTestCase {
    func testLiveSearch() {
        let app = XCUIApplication()
        app.launch()
        let button = app.webViews.buttons["Find cheap trips"]
        XCTAssertTrue(button.waitForExistence(timeout: 60), "The page did not load")
        keep("1-start")
        while !button.isHittable { app.swipeUp() }
        button.tap()
        let result = app.webViews.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Cheapest' AND label CONTAINS '£'")).firstMatch
        let found = result.waitForExistence(timeout: 120)
        keep("2-results")
        XCTAssertTrue(found, "No live prices")
        print("RESULT:", result.label)
    }

    private func keep(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
