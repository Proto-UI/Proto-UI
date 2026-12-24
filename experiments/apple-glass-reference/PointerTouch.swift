import XCTest

/// Moves the pointer of an iPad over glass controls, without a press and with one, while Motion.swift
/// writes down where every layer is. It says nothing about the Mac.
final class PointerTouch: XCTestCase {
  @MainActor private func launch(_ page: String) throws -> XCUIApplication {
    print("MEASURED pointer supported: \(XCUIDevice.shared.supportsPointerInteraction)")
    XCTAssertTrue(XCUIDevice.shared.supportsPointerInteraction, "this device has no pointer")
    let app = XCUIApplication()
    app.launchArguments = ["-page", page, "-parts", "LAYERS", "-hold", "3"]
    app.launch()
    Thread.sleep(forTimeInterval: 2)
    return app
  }

  /// Comes from 60 pt left, crosses in small steps with a stop at three places, and leaves upwards.
  @MainActor private func cross(_ element: XCUIElement, _ name: String, in app: XCUIApplication) {
    XCTAssertTrue(element.waitForExistence(timeout: 5), name)
    let box = element.frame
    func move(_ x: CGFloat, _ y: CGFloat) {
      app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y)).hover()
      print("MEASURED pointer \(name) \(Date().timeIntervalSince1970) \(x) \(y)")
    }
    print("MEASURED pointer \(name) box \(box)")
    let stops = [0.15, 0.5, 0.85].map { box.minX + box.width * $0 }
    for x in stride(from: box.minX - 60, through: box.maxX, by: 6) {
      move(x, box.midY)
      for stop in stops where x <= stop && stop < x + 6 {
        move(stop, box.midY)
        Thread.sleep(forTimeInterval: 1)
      }
    }
    move(stops[1], box.midY)
    for y in stride(from: box.midY, through: box.minY - 60, by: -6) { move(stops[1], y) }
    Thread.sleep(forTimeInterval: 1.5)
  }

  @MainActor func testButtons() throws {
    let app = try launch("magnet")
    for name in ["Blue", "Glass", "Wide", "Icon"] { cross(app.buttons[name], name, in: app) }
  }

  @MainActor func testControls() throws {
    let app = try launch("magnet")
    cross(app.switches.firstMatch, "switch", in: app)
    cross(app.sliders.firstMatch, "slider", in: app)
    cross(app.segmentedControls.firstMatch, "segments", in: app)
  }

  @MainActor func testMenu() throws {
    let app = try launch("menu")
    cross(app.buttons["Menu"], "menu trigger", in: app)
    app.buttons["Menu"].click()
    XCTAssertTrue(app.buttons["Two"].waitForExistence(timeout: 5))
    cross(app.buttons["Two"], "menu row", in: app)
  }

  @MainActor func testBars() throws {
    let app = try launch("bars")
    cross(app.buttons["Middle"], "toolbar group", in: app)
  }
}
