import XCTest

/// Opens what needs a finger, and saves a picture of each into the folder TEST_RUNNER_FRAMES.
final class StylesTouch: XCTestCase {
  @MainActor private func start(_ page: String, _ scheme: String) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = ["-page", page, "-scheme", scheme]
    app.launch()
    sleep(1)
    return app
  }

  @MainActor private func save(_ name: String) throws {
    sleep(2)
    let folder = try XCTUnwrap(ProcessInfo.processInfo.environment["FRAMES"])
    try XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(filePath: folder).appending(path: "\(name).png"))
  }

  @MainActor func testOpen() throws {
    continueAfterFailure = true
    _ = start("context", "light")
    for scheme in ["light", "dark"] {
      var app = start("context", scheme)
      // The first long press after the simulator starts can get lost, so it is repeated.
      var opened = false
      for _ in 0..<3 where !opened {
        app.images["Photo"].firstMatch.press(forDuration: 1.5)
        opened = app.buttons["Copy"].waitForExistence(timeout: 5)
      }
      XCTAssert(opened, "The context menu did not open")
      try save("context-\(scheme)")

      app = start("pickers", scheme)
      app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Menu'")).firstMatch.tap()
      XCTAssert(app.buttons["Three"].firstMatch.waitForExistence(timeout: 5), "The picker did not open")
      try save("picker-open-\(scheme)")

      app = start("pickers", scheme)
      let date = app.datePickers.firstMatch
      print("MEASURED date \(date.frame) \(date.debugDescription)")
      date.buttons.firstMatch.tap()
      try save("date-open-\(scheme)")
    }
  }
}
