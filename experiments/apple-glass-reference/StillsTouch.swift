import XCTest

/// Opens a menu and then the menu inside it, while capture.sh takes pictures.
final class StillsTouch: XCTestCase {
  @MainActor func testSubmenu() {
    for scheme in ["light", "dark"] {
      let app = XCUIApplication()
      app.launchArguments = ["-page", "menu", "-scheme", scheme, "-backdrop", "demo"]
      app.launch()
      app.buttons["Menu"].tap()
      sleep(2)
      for name in ["One", "Two", "Three", "More", "Rename", "Delete"] {
        print("MEASURED \(scheme) menu row \(name) \(app.buttons[name].firstMatch.frame)")
      }
      app.buttons["More"].firstMatch.tap()
      sleep(2)
      for name in ["More", "Four", "Five"] {
        print("MEASURED \(scheme) submenu row \(name) \(app.buttons[name].firstMatch.frame)")
      }
    }
  }
}
