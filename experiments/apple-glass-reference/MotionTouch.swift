import XCTest

/// Touches the controls of Motion.swift while capture.sh records them, at normal speed or ten times slower.
/// Every hold and every pause lasts until the motion before it has come to rest.
final class MotionTouch: XCTestCase {
  @MainActor func testNormal() { run(speed: 1, rest: 2) }
  @MainActor func testSlow() { run(speed: 0.1, rest: 14) }

  @MainActor private func launch(_ page: String, _ speed: Double, _ rest: Double) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = ["-page", page, "-speed", "\(speed)", "-hold", "\(rest)"]
    app.launch()
    Thread.sleep(forTimeInterval: 2)
    return app
  }

  @MainActor private func run(speed: Double, rest: Double) {
    let app = launch("controls", speed, rest)
    func place(_ x: CGFloat, _ y: CGFloat) -> XCUICoordinate {
      app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y))
    }
    func at(_ element: XCUIElement, _ x: CGFloat = 0.5) -> XCUICoordinate {
      let box = element.frame
      print("MEASURED \(element.elementType.rawValue) \(box)")
      return place(box.minX + box.width * x, box.midY)
    }
    func pause() { Thread.sleep(forTimeInterval: rest) }

    let buttons = app.buttons.matching(NSPredicate(format: "label == 'Button'"))
    let slider = app.sliders.firstMatch, segments = app.segmentedControls.firstMatch
    let places = (
      buttons: [at(buttons.element(boundBy: 0)), at(buttons.element(boundBy: 1))],
      toggle: at(app.switches.element(boundBy: 0)), slider: at(slider), sliderEnd: at(slider, 0.8),
      sliderStart: at(slider, 0.2), beyond: at(slider, 1.25),
      first: at(segments, 0.17), last: at(segments, 0.83), middle: at(segments, 0.5)
    )
    for button in places.buttons {
      button.press(forDuration: rest)
      pause()
    }
    places.toggle.tap()
    pause()
    places.toggle.press(forDuration: rest)
    pause()
    places.slider.press(
      forDuration: rest, thenDragTo: places.sliderEnd, withVelocity: .default, thenHoldForDuration: rest)
    pause()
    // Back and forth at two known speeds in points per second, then past the end of the rail.
    for (from, velocity, to) in [
      (places.sliderEnd, 150, places.sliderStart), (places.sliderStart, 600, places.sliderEnd),
      (places.sliderEnd, 300, places.beyond),
    ] {
      from.press(
        forDuration: 1, thenDragTo: to, withVelocity: XCUIGestureVelocity(CGFloat(velocity)),
        thenHoldForDuration: rest)
      pause()
    }
    places.middle.tap()
    pause()
    places.first.tap()
    pause()
    places.first.press(
      forDuration: rest, thenDragTo: places.last, withVelocity: .default, thenHoldForDuration: rest)
    pause()

    let menu = launch("menu", speed, rest)
    let opener = menu.buttons["Menu"].frame
    print("MEASURED menu \(opener)")
    for _ in 0..<2 {
      menu.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: opener.midX, dy: opener.midY)).tap()
      pause()
      menu.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.85)).tap()
      pause()
    }
    for page in ["popover", "alert", "sheet"] {
      _ = launch(page, speed, rest)
      Thread.sleep(forTimeInterval: rest * 5)
    }
  }
}
