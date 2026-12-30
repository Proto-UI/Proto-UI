import XCTest

/// Opens and closes each panel of Panels.swift twice: with a tap outside, then with one of its own buttons.
/// An alert ignores a tap outside, so both of its buttons are used.
final class PanelsTouch: XCTestCase {
  @MainActor func testNormal() { run(speed: 1, rest: 1.5) }
  @MainActor func testSlow() { run(speed: 0.1, rest: 9) }

  /// Drags a sheet between its two heights and out of the screen, slowly and with a flick, then opens a second one on it.
  @MainActor func testSheets() throws {
    for scheme in ["light", "dark"] {
      for second in ["medium", "large"] {
        let app = XCUIApplication()
        app.launchArguments = [
          "-page", "panels", "-panel", "sheets", "-scheme", scheme, "-parts", "PANELS", "-second", second,
        ]
        app.launch()
        Thread.sleep(forTimeInterval: 2)
        let screen = app.frame
        print("MEASURED screen \(screen) \(app.buttons["Open"].firstMatch.frame)")
        let bar = app.navigationBars["First"].firstMatch
        /// A point in the first sheet. The bar begins at its upper edge or a little below the grabber.
        func top() -> CGFloat { bar.exists ? bar.frame.minY + 12 : -1 }
        func open() {
          app.buttons["Open"].firstMatch.tap()
          Thread.sleep(forTimeInterval: 1.5)
        }
        /// A drag of `by` points in `time` seconds. With `rest` the finger stands still before it lifts.
        func drag(_ by: CGFloat, _ time: Double, rest: Double = 0) throws {
          let from = CGPoint(x: screen.midX, y: top())
          print("MEASURED \(scheme) \(second) drag \(by) in \(time) rest \(rest) from \(from)")
          var path = [(point: from, time: 0.0), (point: CGPoint(x: from.x, y: from.y + by), time: time)]
          if rest > 0 { path.append((point: path[1].point, time: time + rest)) }
          try finger(path)
          Thread.sleep(forTimeInterval: 1.5)
          print("MEASURED \(scheme) \(second) top \(top()) open \(bar.exists)")
        }
        open()
        if scheme == "light" && second == "medium" {
          for by in [-60.0, 60, -120, 120, 180] { try drag(by, 1, rest: 0.3) }  // slow, back to where it was, or not
          if !bar.exists { open() }
          try drag(-90, 0.12)  // a flick to the large height
          try drag(-60, 1, rest: 0.5)  // above the large height
          try drag(120, 1, rest: 0.3)
          try drag(90, 0.12)  // a flick down
          try drag(-260, 1, rest: 0.3)
          try drag(260, 1, rest: 0.3)
          try drag(500, 0.3)  // past the lower height
          if !bar.exists { open() }
          try drag(90, 0.12)
          if !bar.exists { open() }
          // How far a flick goes on: the same way, faster each time.
          for (by, time) in [(-80.0, 0.08), (-80, 0.06), (-80, 0.04), (-120, 0.06), (100, 0.08), (100, 0.06), (100, 0.04)] {
            try drag(by, time)
            if !bar.exists { open() }
            if top() < screen.midY / 2 { try drag(260, 1, rest: 0.3) }
          }
        }
        func pair() throws {
          app.buttons["More"].firstMatch.tap()
          Thread.sleep(forTimeInterval: 1.5)
          let x = screen.midX, y = app.navigationBars["Second"].firstMatch.frame.minY + 12
          try finger([(CGPoint(x: x, y: y), 0), (CGPoint(x: x, y: y + 100), 1), (CGPoint(x: x, y: y + 100), 1.4)])
          Thread.sleep(forTimeInterval: 1.5)
          let back = app.buttons["Back"].firstMatch
          if back.exists { back.tap() }
          Thread.sleep(forTimeInterval: 1.5)
        }
        try pair()
        try drag(-260, 1, rest: 0.3)
        try pair()
      }
    }
  }

  /// Notifications that arrive one after the other, leave on their own, and are pushed away, pulled and let go.
  @MainActor func testBanners() throws {
    let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    for scheme in ["light", "dark"] {
      let app = XCUIApplication()
      app.launchArguments = ["-page", "banner", "-scheme", scheme, "-parts", "YES"]
      app.launch()
      Thread.sleep(forTimeInterval: 2)
      app.buttons["Ask"].firstMatch.tap()
      let allow = system.buttons["Allow"].firstMatch
      if allow.waitForExistence(timeout: 5) { allow.tap() }
      Thread.sleep(forTimeInterval: 1)
      let post = app.buttons["Post"].firstMatch.frame
      func send(_ rest: Double = 1.5) {
        app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: post.midX, dy: post.midY)).tap()
        Thread.sleep(forTimeInterval: rest)
      }
      let notes = system.descendants(matching: .any).matching(identifier: "NotificationShortLookView")
      func box() -> CGRect {
        let banner = notes.firstMatch
        return banner.exists ? banner.frame : .zero
      }
      send(8)  // comes and leaves on its own
      for _ in 0..<3 { send(1) }  // one after the other
      print("MEASURED banner \(scheme) \(box())")
      Thread.sleep(forTimeInterval: 7)
      for (dx, dy, time) in [(0.0, -60.0, 0.12), (0, -30, 1), (0, 60, 1), (120, 0, 0.8), (0, 200, 0.8)] {
        send()
        let here = box()
        print("MEASURED banner \(scheme) \(here) drag \(dx) \(dy) in \(time)")
        let from = CGPoint(x: post.midX, y: here == .zero ? 80 : here.midY)
        try finger([(from, 0), (CGPoint(x: from.x + dx, y: from.y + dy), time)])
        Thread.sleep(forTimeInterval: 7)
        if dy == 200 { app.activate() }
      }
      // The list of the system: a pile of all messages that opens with a tap. The last one is pushed away.
      for _ in 0..<4 { send(1) }
      Thread.sleep(forTimeInterval: 7)
      try finger([(CGPoint(x: 60, y: 2), 0), (CGPoint(x: 60, y: 600), 0.5)])
      Thread.sleep(forTimeInterval: 2)
      func list(_ name: String) {
        print("MEASURED \(name) \(scheme) \(notes.allElementsBoundByIndex.map { "\($0.frame) \($0.label)" })")
      }
      list("pile")
      let pile = box()
      try finger([(CGPoint(x: pile.midX, y: pile.midY), 0), (CGPoint(x: pile.midX, y: pile.midY), 0.06)])
      Thread.sleep(forTimeInterval: 2)
      list("list")
      let second = notes.count > 1 ? notes.element(boundBy: 1).frame : box()
      try finger([(CGPoint(x: second.midX, y: second.midY), 0), (CGPoint(x: second.midX - 320, y: second.midY), 0.2)])
      Thread.sleep(forTimeInterval: 2)
      list("pushed")
      XCUIDevice.shared.press(.home)
    }
  }

  @MainActor func testPicker() { pick(slow: false, rest: 1.5) }
  @MainActor func testPickerSlow() { pick(slow: true, rest: 7) }

  /// Opens the menu of a Picker and closes it with a tap outside, then opens it again and chooses another row.
  @MainActor private func pick(slow: Bool, rest: Double) {
    for kind in ["picker-button", "picker-form"] {
      for scene in ["wallpaper", "refraction"] {
        for scheme in ["light", "dark"] {
          let app = XCUIApplication()
          app.launchArguments = [
            "-page", "panels", "-panel", kind, "-scheme", scheme, "-parts", "PANELS", "-slow", slow ? "YES" : "NO",
            "-backdrop", scene,
          ]
          app.launch()
          Thread.sleep(forTimeInterval: 2)
          let opener = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Banana'")).firstMatch
          guard opener.waitForExistence(timeout: 5) else {
            XCTFail("\(kind) has no button\n\(app.debugDescription)")
            continue
          }
          let box = opener.frame
          print("MEASURED \(kind) \(scene) \(scheme) \(box)")
          let start = app.coordinate(withNormalizedOffset: .zero)
          func open() {
            start.withOffset(CGVector(dx: kind == "picker-form" ? box.maxX - 40 : box.midX, dy: box.midY)).tap()
            Thread.sleep(forTimeInterval: rest)
          }
          open()
          for name in ["Apple", "Banana", "Orange"] {
            print("MEASURED \(kind) \(scene) \(scheme) row \(name) \(app.buttons[name].firstMatch.frame)")
          }
          app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.95)).tap()
          Thread.sleep(forTimeInterval: rest)
          open()
          let other = app.buttons["Cherry"].firstMatch
          if other.waitForExistence(timeout: 5) { other.tap() } else { XCTFail("\(kind) did not open") }
          Thread.sleep(forTimeInterval: rest)
        }
      }
    }
  }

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
