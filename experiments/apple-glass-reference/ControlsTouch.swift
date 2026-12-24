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

  /// Holds every control over the shared background, while capture.sh takes one picture after the other.
  @MainActor func testHeld() {
    // TEST_RUNNER_BACKDROPS names other backgrounds.
    let named = ProcessInfo.processInfo.environment["BACKDROPS"] ?? "refraction"
    for backdrop in named.split(separator: ",").map(String.init) {
      for scheme in ["light", "dark"] { hold(scheme, backdrop) }
    }
  }

  @MainActor private func hold(_ scheme: String, _ backdrop: String) {
    let app = XCUIApplication()
    app.launchArguments = ["-page", "others", "-scheme", scheme, "-backdrop", backdrop]
    app.launch()
    print("MEASURED held \(scheme) \(backdrop)")
    // The time in seconds since 1970 finds the picture in the list of capture.sh.
    func press(_ name: String, _ element: XCUIElement, _ x: CGFloat = 0.5) {
      print("MEASURED hold \(name) \(element.frame) from \(Int(Date().timeIntervalSince1970))")
      element.coordinate(withNormalizedOffset: CGVector(dx: x, dy: 0.5)).press(forDuration: 2.5)
      print("MEASURED release \(name) at \(Int(Date().timeIntervalSince1970))")
    }
    for index in 0..<2 { press("switch \(index)", app.switches.element(boundBy: index)) }
    press("slider", app.sliders.firstMatch)
    press("segment", app.segmentedControls.firstMatch, 0.17)
    for index in 0..<2 {
      press("button \(index)", app.buttons.matching(NSPredicate(format: "label CONTAINS 'Button'")).element(boundBy: index))
    }
  }

  /// The open menu, one row under a finger, and a finger that slides over the rows.
  @MainActor func testRows() {
    for scheme in ["light", "dark"] {
      for backdrop in ["demo", "refraction"] {
        let app = XCUIApplication()
        app.launchArguments = ["-page", "menu", "-scheme", scheme, "-backdrop", backdrop]
        app.launch()
        print("MEASURED rows \(scheme) \(backdrop)")
        app.buttons["Menu"].tap()
        sleep(3)
        app.buttons["Two"].press(forDuration: 2.5)
        sleep(1)
        app.buttons["Menu"].tap()
        sleep(1)
        app.buttons["One"].press(
          forDuration: 1, thenDragTo: app.buttons["Three"], withVelocity: .slow, thenHoldForDuration: 2)
        sleep(1)
      }
    }
  }
}
