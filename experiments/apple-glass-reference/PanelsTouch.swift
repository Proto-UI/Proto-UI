import XCTest

/// Opens and closes each panel of Panels.swift twice: with a tap outside, then with one of its own buttons.
/// An alert ignores a tap outside, so both of its buttons are used.
final class PanelsTouch: XCTestCase {
  @MainActor func testNormal() { run(speed: 1, rest: 1.5) }
  @MainActor func testSlow() { run(speed: 0.1, rest: 9) }

  @MainActor private func run(speed: Double, rest: Double) {
    for kind in ["popover", "popover-arrow", "menu", "alert", "sheet"] {
      for scheme in ["light", "dark"] {
        let app = XCUIApplication()
        app.launchArguments = [
          "-page", "panels", "-panel", kind, "-scheme", scheme, "-parts", "PANELS", "-speed", "\(speed)",
        ]
        app.launch()
        Thread.sleep(forTimeInterval: 2)
        let opener = app.buttons["Open"].firstMatch.frame
        print("MEASURED \(kind) \(scheme) \(opener)")
        func open() {
          app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: opener.midX, dy: opener.midY)).tap()
          Thread.sleep(forTimeInterval: rest)
        }
        func press(_ name: String) {
          let button = app.buttons[name].firstMatch
          XCTAssert(button.waitForExistence(timeout: 5), "\(kind) \(scheme) did not open")
          button.tap()
          Thread.sleep(forTimeInterval: rest)
        }
        open()
        if kind == "alert" {
          press("Delete")
        } else {
          app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: kind == "sheet" ? 0.2 : 0.93)).tap()
          Thread.sleep(forTimeInterval: rest)
        }
        open()
        press(["alert": "Cancel", "menu": "One"][kind] ?? "Done")
      }
    }
  }
}
