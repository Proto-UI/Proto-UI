import XCTest

/// Touches the controls of Motion.swift while capture.sh records them, at normal speed or ten times slower.
/// Every hold and every pause lasts until the motion before it has come to rest.
final class MotionTouch: XCTestCase {
  @MainActor func testNormal() { run(speed: 1, rest: 2) }
  @MainActor func testSlow() { run(speed: 0.1, rest: 14) }
  @MainActor func testFlick() { flick(speed: 1, rest: 2) }
  @MainActor func testFlickSlow() { flick(speed: 0.1, rest: 14) }

  @MainActor private func launch(_ page: String, _ speed: Double, _ rest: Double, haptics: Bool = false, look: [String] = []) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = [
      "-parts", "YES", "-page", page, "-speed", "\(speed)", "-hold", "\(rest)",
      "-haptics", haptics ? "YES" : "NO",
    ] + look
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

  /// Lets go of the knob while it still moves, so that its momentum shows.
  @MainActor private func flick(speed: Double, rest: Double) {
    let app = launch("controls", speed, rest)
    func at(_ element: XCUIElement, _ x: CGFloat) -> XCUICoordinate {
      let box = element.frame
      return app.coordinate(withNormalizedOffset: .zero)
        .withOffset(CGVector(dx: box.minX + box.width * x, dy: box.midY))
    }
    func drag(_ element: XCUIElement, _ from: CGFloat, _ to: CGFloat, _ velocity: Int, hold: Double = 0) {
      print("MEASURED drag \(element.elementType.rawValue) \(from) \(to) \(velocity) hold \(hold)")
      at(element, from).press(
        forDuration: 0.1, thenDragTo: at(element, to), withVelocity: XCUIGestureVelocity(CGFloat(velocity)),
        thenHoldForDuration: hold)
      Thread.sleep(forTimeInterval: rest)
    }
    /// Where the knob is, from 0 to 1. Momentum may have moved it.
    let slider = app.sliders.firstMatch, segments = app.segmentedControls.firstMatch
    func knob() -> CGFloat {
      let half = 18.5 / slider.frame.width
      return half + (1 - 2 * half) * slider.normalizedSliderPosition
    }
    func bring(_ to: CGFloat) { drag(slider, knob(), to, 300, hold: 1) }

    for velocity in [150, 400, 800, 1500] {
      bring(0.2)
      drag(slider, knob(), 0.6, velocity)
      bring(0.8)
      drag(slider, knob(), 0.4, velocity)
    }
    bring(0.5)
    drag(slider, knob(), 0.95, 3000)
    bring(0.5)
    drag(slider, knob(), 1.2, 300, hold: rest)

    let toggle = app.switches.element(boundBy: 1)
    drag(toggle, 0.3, 0.55, 100, hold: 1)
    drag(toggle, 0.3, 0.55, 100)
    drag(toggle, 0.3, 0.55, 800)
    drag(toggle, 0.3, 0.9, 800)
    drag(segments, 0.17, 0.6, 400)
    segments.coordinate(withNormalizedOffset: CGVector(dx: 0.17, dy: 0.5)).tap()
    Thread.sleep(forTimeInterval: rest)
    drag(segments, 0.17, 0.6, 1500)
  }

  /// Uses every control once while Haptics.swift writes down what it asks for.
  @MainActor func testHaptics() {
    func pause() { Thread.sleep(forTimeInterval: 1.5) }
    func drag(_ element: XCUIElement, _ from: CGVector, _ to: CGVector, _ velocity: Int) {
      element.coordinate(withNormalizedOffset: from).press(
        forDuration: 0.1, thenDragTo: element.coordinate(withNormalizedOffset: to),
        withVelocity: XCUIGestureVelocity(CGFloat(velocity)), thenHoldForDuration: 0.3)
      pause()
    }
    func across(_ x: CGFloat) -> CGVector { CGVector(dx: x, dy: 0.5) }

    var app = launch("controls", 1, 2, haptics: true)
    pause()
    let toggle = app.switches.element(boundBy: 0), slider = app.sliders.firstMatch
    let segments = app.segmentedControls.firstMatch
    toggle.coordinate(withNormalizedOffset: across(0.5)).tap()
    pause()
    drag(toggle, across(0.3), across(0.9), 100)
    drag(slider, across(0.5), across(0.7), 100)
    drag(slider, across(0.7), across(1.2), 200)
    drag(slider, across(0.94), across(-0.2), 200)
    drag(slider, across(0.06), across(0.5), 200)
    drag(slider, across(0.5), across(1), 2000)
    segments.coordinate(withNormalizedOffset: across(0.5)).tap()
    pause()
    drag(segments, across(0.5), across(0.83), 200)
    drag(segments, across(0.83), across(0.17), 200)
    for index in 0..<2 {
      app.buttons.matching(NSPredicate(format: "label == 'Button'")).element(boundBy: index)
        .coordinate(withNormalizedOffset: across(0.5)).press(forDuration: 1)
      pause()
    }

    app = launch("more", 1, 2, haptics: true)
    pause()
    drag(app.sliders.firstMatch, across(0.5), across(0.8), 100)
    drag(app.sliders.firstMatch, across(0.8), across(1.2), 200)
    let more = app.steppers.firstMatch
    for _ in 0..<5 {
      more.coordinate(withNormalizedOffset: across(0.75)).tap()
      pause()
    }
    app.staticTexts["Long press"].press(forDuration: 1.5)
    pause()
    app.staticTexts["Hold me"].press(forDuration: 1.5)
    pause()
    if app.buttons["Second"].exists { app.buttons["Second"].coordinate(withNormalizedOffset: across(0.5)).tap() }
    pause()

    app = launch("wheels", 1, 2, haptics: true)
    pause()
    for index in 0..<2 {
      drag(app.pickerWheels.element(boundBy: index), across(0.5), CGVector(dx: 0.5, dy: 0.1), 150)
      drag(app.pickerWheels.element(boundBy: index), across(0.5), CGVector(dx: 0.5, dy: 0.1), 1000)
    }

    app = launch("menu", 1, 2, haptics: true)
    pause()
    let opener = app.buttons["Menu"]
    opener.coordinate(withNormalizedOffset: across(0.5)).tap()
    pause()
    app.buttons["One"].press(forDuration: 0.5, thenDragTo: app.buttons["Three"], withVelocity: XCUIGestureVelocity(100), thenHoldForDuration: 1)
    pause()
    // One touch that opens the menu, slides over its rows and chooses.
    opener.coordinate(withNormalizedOffset: across(0.5)).press(
      forDuration: 1.5, thenDragTo: opener.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 4)),
      withVelocity: XCUIGestureVelocity(100), thenHoldForDuration: 1)
    pause()

    app = launch("detents", 1, 2, haptics: true)
    pause()
    app.buttons["Open"].coordinate(withNormalizedOffset: across(0.5)).tap()
    pause()
    drag(app, CGVector(dx: 0.5, dy: 0.49), CGVector(dx: 0.5, dy: 0.1), 400)
    drag(app, CGVector(dx: 0.5, dy: 0.09), CGVector(dx: 0.5, dy: 0.5), 400)
  }

  @MainActor func testGlow() { glow(speed: 1, rest: 1.5) }
  @MainActor func testGlowSlow() { glow(speed: 0.1, rest: 6) }

  /// Holds a finger at three places of a button, then slides it from end to end and out of the shape.
  @MainActor private func glow(speed: Double, rest: Double) {
    for (scheme, backdrop) in [("light", "plain"), ("dark", "plain"), ("light", "refraction"), ("dark", "refraction")] {
      let app = launch("glow", speed, rest, look: ["-scheme", scheme, "-backdrop", backdrop])
      for name in ["Pressed", "8", "24", "Below", "Lower", "Blue", "Next", "Wide"] {
        print("MEASURED glow \(scheme) \(backdrop) \(name) \(app.buttons[name].frame)")
      }
      for name in ["Pressed", "Blue", "Wide"] {
        let box = app.buttons[name].frame
        func at(_ x: CGFloat, _ y: CGFloat = 0.5) -> XCUICoordinate {
          app.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: box.minX + box.width * x, dy: box.minY + box.height * y))
        }
        for x in [0.15, 0.5, 0.85] {
          at(x).press(forDuration: rest)
          Thread.sleep(forTimeInterval: rest)
        }
        // The slow film would only show the finger ten times faster than the light.
        let velocity = XCUIGestureVelocity(speed == 1 ? 60 : 10)
        at(0.15).press(forDuration: 0.5, thenDragTo: at(0.85), withVelocity: velocity, thenHoldForDuration: rest)
        Thread.sleep(forTimeInterval: rest)
        at(0.5).press(forDuration: 0.5, thenDragTo: at(0.5, 4), withVelocity: velocity, thenHoldForDuration: rest)
        Thread.sleep(forTimeInterval: rest)
      }
    }
  }
}
