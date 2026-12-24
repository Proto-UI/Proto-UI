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

  /// Puts the cursor into a search field and a text field, over the backgrounds of TEST_RUNNER_BACKDROPS.
  @MainActor func testFocus() {
    let named = ProcessInfo.processInfo.environment["BACKDROPS"] ?? "refraction"
    for backdrop in named.split(separator: ",").map(String.init) {
      for scheme in ["light", "dark"] {
        for page in ["search", "fields"] {
          let app = XCUIApplication()
          app.launchArguments = ["-page", page, "-scheme", scheme, "-backdrop", backdrop]
          app.launch()
          let field = page == "search" ? app.searchFields.firstMatch : app.textFields.element(boundBy: 1)
          field.tap()
          print("MEASURED focus \(page) \(scheme) \(backdrop) \(field.frame) from \(Int(Date().timeIntervalSince1970))")
          Thread.sleep(forTimeInterval: 3)
        }
      }
    }
  }
}
