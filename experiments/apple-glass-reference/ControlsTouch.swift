import XCTest

/// Touches the system's own controls while capture.sh records the screen.
final class ControlsTouch: XCTestCase {
  @MainActor func testTouch() {
    let app = XCUIApplication()
    app.launchArguments = ["-page", "others", "-scheme", "light", "-backdrop", "demo"]
    app.launch()
    let whole = CGVector(dx: 0.5, dy: 0.5)
    for index in 0..<2 {
      app.switches.element(boundBy: index).coordinate(withNormalizedOffset: whole).press(forDuration: 1.5)
      sleep(1)
    }
    let slider = app.sliders.firstMatch
    slider.coordinate(withNormalizedOffset: whole).press(
      forDuration: 1, thenDragTo: slider.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5)),
      withVelocity: .slow, thenHoldForDuration: 1)
    sleep(1)
    let segments = app.segmentedControls.firstMatch
    print("MEASURED slider \(slider.frame) segments \(segments.frame)")
    segments.coordinate(withNormalizedOffset: CGVector(dx: 0.17, dy: 0.5)).press(
      forDuration: 1, thenDragTo: segments.coordinate(withNormalizedOffset: CGVector(dx: 0.83, dy: 0.5)),
      withVelocity: .slow, thenHoldForDuration: 1)
    sleep(1)
    for index in 0..<2 {
      app.buttons.matching(NSPredicate(format: "label CONTAINS 'Button'")).element(boundBy: index)
        .coordinate(withNormalizedOffset: whole).press(forDuration: 1.5)
      sleep(1)
    }
  }

  /// Opens a menu and prints where its rows are.
  @MainActor func testMenu() {
    let app = XCUIApplication()
    app.launchArguments = ["-page", "menu", "-scheme", "light", "-backdrop", "demo"]
    app.launch()
    app.buttons["Menu"].tap()
    sleep(2)
    for name in ["One", "Two", "Three"] {
      print("MEASURED menu row \(name) \(app.buttons[name].frame)")
    }
  }
}
