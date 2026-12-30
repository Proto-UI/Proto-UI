import XCTest

/// Holds a part and pulls the finger away from it, back again or not, while Motion.swift writes down
/// where every layer is in every frame. Each kind of part is a test of its own, so that one failure
/// does not lose the others.
final class MagnetTouch: XCTestCase {
  /// One finger along points with their times. XCTest offers only straight drags in public; its own
  /// gestures are made of the same events. Fails loudly where a class or method is missing.
  @MainActor private func finger(_ path: [(point: CGPoint, time: Double)]) throws {
    typealias Create = @convention(c) (AnyObject, Selector, CGPoint, Double) -> Unmanaged<AnyObject>
    typealias Named = @convention(c) (AnyObject, Selector, NSString) -> Unmanaged<AnyObject>
    typealias Move = @convention(c) (AnyObject, Selector, CGPoint, Double) -> Void
    typealias Lift = @convention(c) (AnyObject, Selector, Double) -> Void
    typealias Add = @convention(c) (AnyObject, Selector, AnyObject) -> Void
    typealias Send = @convention(c) (AnyObject, Selector, UnsafeMutableRawPointer?) -> Bool
    func new(_ name: String) throws -> NSObject {
      let type = try XCTUnwrap(NSClassFromString(name) as? NSObject.Type, name)
      return try XCTUnwrap((type as AnyObject).perform(Selector(("alloc")))?.takeUnretainedValue() as? NSObject, name)
    }
    func call<T>(_ object: NSObject, _ name: String, _: T.Type) throws -> (T, Selector) {
      let selector = Selector((name))
      XCTAssertTrue(object.responds(to: selector), name)
      return (unsafeBitCast(try XCTUnwrap(object.method(for: selector), name), to: T.self), selector)
    }
    let emptyPath = try new("XCPointerEventPath")
    let (create, createName) = try call(emptyPath, "initForTouchAtPoint:offset:", Create.self)
    let touch = try XCTUnwrap(create(emptyPath, createName, path[0].point, 0).takeUnretainedValue() as? NSObject)
    let (move, moveName) = try call(touch, "moveToPoint:atOffset:", Move.self)
    for (from, to) in zip(path, path.dropFirst()) {
      let steps = max(Int((to.time - from.time) * 60), 1)
      for step in 1...steps where from.point != to.point {
        let share = Double(step) / Double(steps)
        let place = CGPoint(
          x: from.point.x + (to.point.x - from.point.x) * share, y: from.point.y + (to.point.y - from.point.y) * share)
        move(touch, moveName, place, from.time + (to.time - from.time) * share)
      }
    }
    let (lift, liftName) = try call(touch, "liftUpAtOffset:", Lift.self)
    lift(touch, liftName, path.last!.time)
    let emptyRecord = try new("XCSynthesizedEventRecord")
    let (named, namedName) = try call(emptyRecord, "initWithName:", Named.self)
    let record = try XCTUnwrap(named(emptyRecord, namedName, "finger").takeUnretainedValue() as? NSObject)
    let (add, addName) = try call(record, "addPointerEventPath:", Add.self)
    add(record, addName, touch)
    let (send, sendName) = try call(record, "synthesizeWithError:", Send.self)
    XCTAssertTrue(send(record, sendName, nil), "the touch was not sent")
  }

  @MainActor private func launch(_ page: String, _ scheme: String = "light") -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = ["-page", page, "-parts", "LAYERS", "-scheme", scheme, "-hold", "3"]
    app.launch()
    Thread.sleep(forTimeInterval: 2)
    return app
  }

  /// Pulls to the right, up and along the diagonal; once back again before the finger lifts, once not.
  @MainActor private func pull(_ element: XCUIElement, _ name: String, at x: CGFloat = 0.5, before: () -> Void = {}) throws {
    for (dx, dy) in [(100.0, 0.0), (0, -100), (70, -70)] {
      for back in [true, false] {
        before()
        XCTAssertTrue(element.waitForExistence(timeout: 5), name)
        let box = element.frame
        let from = CGPoint(x: box.minX + box.width * x, y: box.midY), to = CGPoint(x: from.x + dx, y: from.y + dy)
        print("MEASURED magnet \(name) \(box) pull \(dx) \(dy) back \(back)")
        var path = [(point: from, time: 0.0), (from, 0.7), (to, 2.2), (to, 2.7)]
        if back { path += [(from, 4.2), (from, 4.5)] }
        try finger(path)
        Thread.sleep(forTimeInterval: 1.5)
      }
    }
  }

  @MainActor func testButtons() throws {
    let app = launch("magnet")
    for name in ["Blue", "Glass", "Wide", "Icon"] { try pull(app.buttons[name], name) }
  }

  @MainActor func testControls() throws {
    let app = launch("magnet")
    try pull(app.sliders.firstMatch, "slider", at: app.sliders.firstMatch.normalizedSliderPosition)
    try pull(app.switches.firstMatch, "switch", at: 0.7)
    try pull(app.segmentedControls.firstMatch, "segments", at: 0.17)
  }

  @MainActor func testMenu() throws {
    let app = launch("menu")
    try pull(app.buttons["Two"], "menu row") {
      guard !app.buttons["Two"].exists else { return }
      app.buttons["Menu"].tap()
      Thread.sleep(forTimeInterval: 1)
    }
  }

  @MainActor func testAlert() throws {
    let app = launch("magnet-alert")
    try pull(app.buttons["Continue"], "alert button") {
      guard !app.buttons["Continue"].exists else { return }
      app.buttons["Open"].tap()
      Thread.sleep(forTimeInterval: 1)
    }
  }

  /// The gestures of the set "touch", written by matrix.py: "page ARGUMENTS" starts the app, "touch NAME X,Y,TIME ..."
  /// moves one finger. The log of the app has the same order.
  @MainActor func testPlan() throws {
    let plan = try XCTUnwrap(ProcessInfo.processInfo.environment["PLAN"], "no plan")
    let app = XCUIApplication()
    for line in plan.split(separator: ";") {
      let words = line.split(separator: " ", omittingEmptySubsequences: true).map(String.init)
      switch words[0] {
      case "page":
        // The items are one argument with spaces, written with "_" between them.
        app.launchArguments = words.dropFirst().map { $0.replacingOccurrences(of: "_", with: " ") } + ["-parts", "LAYERS"]
        app.launch()
        Thread.sleep(forTimeInterval: 2)
      case "touch":
        print("MEASURED \(line)")
        try finger(words.dropFirst(2).map { word in
          let number = word.split(separator: ",").map { Double($0)! }
          return (point: CGPoint(x: number[0], y: number[1]), time: number[2])
        })
        Thread.sleep(forTimeInterval: 1)
      default: XCTFail("unknown line \(line)")
      }
    }
  }

  @MainActor func testBars() throws {
    let app = launch("bars")
    try pull(app.buttons["Middle"], "toolbar group")
    try pull(app.tabBars.firstMatch, "tab bar", at: 0.3)
  }

  /// The lens of a tab bar: taps on near and far tabs, drags across the tabs at three speeds, and releases
  /// between two tabs.
  @MainActor func testTabs() throws {
    let app = launch("bars")
    let tabs = ["One", "Two", "Three"].map { app.tabBars.buttons[$0].firstMatch.frame }
    print("MEASURED tabs \(tabs)")
    func at(_ place: CGFloat) -> CGPoint {
      let first = min(Int(place), 1), share = place - CGFloat(first)
      return CGPoint(x: tabs[first].midX + (tabs[first + 1].midX - tabs[first].midX) * share, y: tabs[0].midY)
    }
    for place in [1.0, 2, 0, 2, 1, 0] as [CGFloat] {
      print("MEASURED tap \(place)")
      try finger([(point: at(place), time: 0.0), (at(place), 0.06)])
      Thread.sleep(forTimeInterval: 1.5)
    }
    // From, to, seconds for the way, seconds of rest before the finger lifts.
    for (from, to, time, rest) in [
      (0, 2, 1.0, 0.8), (2, 0, 0.4, 0.8), (0, 2, 0.2, 0), (2, 0, 1.0, 0), (0, 0.4, 0.5, 0.8), (0, 0.6, 0.5, 0.8),
      (1, 1.45, 0.5, 0.8), (1, 1.55, 0.5, 0.8), (2, 0.5, 0.6, 0.8), (0, 1.5, 0.3, 0),
    ] as [(CGFloat, CGFloat, Double, Double)] {
      print("MEASURED drag \(from) \(to) \(time) \(rest)")
      // The lens has to be where the drag begins.
      try finger([(point: at(from), time: 0.0), (at(from), 0.06)])
      Thread.sleep(forTimeInterval: 1.5)
      try finger([(point: at(from), time: 0.0), (at(from), 0.4), (at(to), 0.4 + time), (at(to), 0.45 + time + rest)])
      Thread.sleep(forTimeInterval: 1.5)
    }
  }

  @MainActor func testTabsBusy() throws { try tabsBusy(slower: 1, []) }
  @MainActor func testTabsBusySlow() throws { try tabsBusy(slower: 10, ["-slow", "YES"]) }
  @MainActor func testTabsBusySlowWindow() throws { try tabsBusy(slower: 10, ["-speed", "0.1"]) }

  /// A tap and two drags of `testTabs` over the picture that every target shares. "slower" stretches the gesture
  /// like the animations, so that the films have one time axis.
  @MainActor private func tabsBusy(slower: Double, _ speed: [String]) throws {
    for scheme in ["light", "dark"] {
      let app = XCUIApplication()
      app.launchArguments =
        ["-page", "bars", "-parts", "LAYERS", "-scheme", scheme, "-backdrop", "refraction"] + speed
      app.launch()
      Thread.sleep(forTimeInterval: 2)
      let tabs = ["One", "Two", "Three"].map { app.tabBars.buttons[$0].firstMatch.frame }
      print("MEASURED tabs \(scheme) \(tabs)")
      func at(_ place: CGFloat) -> CGPoint {
        CGPoint(x: tabs[0].midX + (tabs[2].midX - tabs[0].midX) * place / 2, y: tabs[0].midY)
      }
      func gesture(_ name: String, _ path: [(CGFloat, Double)]) throws {
        print("MEASURED \(scheme) \(name)")
        try finger(path.map { (point: at($0.0), time: $0.1 * slower) })
        Thread.sleep(forTimeInterval: 1.2 * slower)
      }
      try gesture("tap 1", [(1, 0), (1, 0.06)])
      try gesture("tap 0", [(0, 0), (0, 0.06)])
      try gesture("drag 0 2", [(0, 0), (0, 0.4), (2, 1.4), (2, 2.25)])
      try gesture("drag 2 0.6", [(2, 0), (2, 0.4), (0.6, 1.1), (0.6, 1.95)])
    }
  }
}
