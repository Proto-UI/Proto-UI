import UIKit
import XCTest

/// Drives the probe-* pages of ProbeAll.swift inside the Motion app, saving lossless PNGs and control
/// bounding boxes (points + pixel scale) into FRAMES, while Motion.swift records LAYERS at 60 Hz.
final class ProbeAllTouch: XCTestCase {
  struct Box {
    let id: String
    let rect: CGRect
    let label: String
  }

  final class Flag: @unchecked Sendable {
    private let lock = NSLock()
    private var value = false
    func set(_ new: Bool) { lock.lock(); value = new; lock.unlock() }
    func get() -> Bool { lock.lock(); defer { lock.unlock() }; return value }
  }

  private func framesDir() -> URL {
    if let path = ProcessInfo.processInfo.environment["FRAMES"] {
      return URL(filePath: path)
    }
    return URL(filePath: NSTemporaryDirectory())
  }

  @MainActor private func query(_ id: String, _ app: XCUIApplication) -> XCUIElement {
    app.descendants(matching: .any).matching(identifier: id).firstMatch
  }

  @MainActor private func boxes(_ page: String, _ app: XCUIApplication) -> [Box] {
    var out: [Box] = []
    var seen = Set<String>()
    func add(_ id: String, _ element: XCUIElement) {
      guard !seen.contains(id), element.exists, !element.frame.isNull, element.frame.width > 2, element.frame.height > 2
      else { return }
      seen.insert(id)
      out.append(Box(id: id, rect: element.frame, label: element.label))
    }
    func addRect(_ id: String, _ rect: CGRect, _ label: String) {
      guard !seen.contains(id), rect.width > 2, rect.height > 2 else { return }
      seen.insert(id)
      out.append(Box(id: id, rect: rect, label: label))
    }

    for id in Self.staticIDs(for: page) {
      if id == "search-field" {
        add(id, app.searchFields.firstMatch)
      } else {
        add(id, query(id, app))
      }
    }
    if page == "probe-fields", app.searchFields.firstMatch.exists {
      add("search-field", app.searchFields.firstMatch)
    }
    switch page {
    case "probe-overlays-popover":
      add("popover-title", app.staticTexts["Popover Title"].firstMatch)
      let base = out.map(\.rect).reduce(into: CGRect.null) { $0 = $0.union($1) }
      if !base.isNull { addRect("popover-surface", base.insetBy(dx: -24, dy: -24), "Popover surface") }
    case "probe-overlays-sheet":
      let sheet = app.sheets.firstMatch
      if sheet.exists {
        let f = sheet.frame
        addRect("sheet-grabber", CGRect(x: f.midX - 36, y: f.minY + 3, width: 72, height: 22), "Sheet grabber")
        addRect("sheet-surface", f.insetBy(dx: 18, dy: 28), "Sheet surface")
      }
    case "probe-overlays-alert":
      for (id, title) in [("alert-cancel", "Cancel"), ("alert-continue", "Continue"), ("alert-delete", "Delete")] {
        add(id, app.alerts.firstMatch.buttons[title].firstMatch)
      }
      let alert = app.alerts.firstMatch
      if alert.exists { addRect("alert-surface", alert.frame.insetBy(dx: 10, dy: 10), "Alert surface") }
    case "probe-overlays-dialog":
      for (id, title) in [
        ("dialog-action", "Action One"), ("dialog-action-2", "Action Two"),
        ("dialog-delete", "Delete"), ("dialog-cancel", "Cancel"),
      ] {
        add(id, app.buttons[title].firstMatch)
      }
    default: break
    }
    return out
  }

  static func staticIDs(for page: String) -> [String] {
    switch page {
    case "probe-fields":
      return [
        "tf-rounded", "tf-plain", "tf-disabled", "sf-rounded", "editor-standalone", "search-field",
        "tf-form", "sf-form", "editor-form", "stepper", "date-picker", "picker-menu", "disclosure",
        "labeled-content", "form-toggle",
      ]
    case "probe-buttons-all":
      return [
        "btn-glass", "btn-glass-prominent", "btn-glass-clear", "btn-bordered", "btn-bordered-prominent",
        "btn-borderless", "btn-plain", "btn-dest-bordered", "btn-dest-glass", "btn-disabled-bordered",
        "btn-disabled-glass", "btn-icon-glass", "toggle-btn-bordered", "toggle-btn-glass",
        "nbr-src-8", "nbr-8", "nbr-24",
      ]
    case "probe-controls-all":
      return [
        "switch-on", "switch-off", "slider", "picker-segmented", "picker-menu", "progress-linear",
        "progress-circular", "gauge-linear", "gauge-circular", "date-picker", "ctrl-glass", "ctrl-bordered",
      ]
    case "probe-overlays-all":
      return [
        "open-popover", "open-alert", "open-dialog", "open-sheet", "list-row-1", "list-row-2",
        "context-target", "menu-trigger", "list-switch", "toolbar-share", "toolbar-add", "toolbar-done",
      ]
    case "probe-overlays-popover":
      return ["popover-body", "popover-field", "popover-glass", "popover-button"]
    case "probe-overlays-sheet":
      return ["sheet-field", "sheet-glass", "sheet-button"]
    case "probe-overlays-alert":
      return []
    case "probe-overlays-dialog":
      return []
    default:
      return []
    }
  }

  /// One line per control with frame in screen points and scale in pixels per point; screenshot is lossless.
  @MainActor @discardableResult private func saveStill(
    _ page: String, _ scheme: String, _ backdrop: String, _ app: XCUIApplication
  ) throws -> [Box] {
    let list = boxes(page, app)
    try saveStillNamed("\(page)-\(scheme)-\(backdrop)", list: list, app: app)
    return list
  }

  @MainActor private func saveStillNamed(_ stem: String, list: [Box], app: XCUIApplication) throws {
    let shot = XCUIScreen.main.screenshot()
    let png = shot.pngRepresentation
    try png.write(to: framesDir().appending(path: "\(stem)-rest.png"))
    let pixelWidth = UIImage(data: png)?.cgImage?.width ?? Int(shot.image.size.width)
    let scale = Double(pixelWidth) / Double(max(app.frame.width, 1))
    var lines: [String] = []
    for box in list {
      let f = box.rect
      let obj: [String: Any] = [
        "probe": true,
        "id": box.id,
        "label": box.label,
        "frame": [
          Double((f.minX * 100).rounded() / 100), Double((f.minY * 100).rounded() / 100),
          Double((f.width * 100).rounded() / 100), Double((f.height * 100).rounded() / 100),
        ],
        "scale": scale,
      ]
      if let data = try? JSONSerialization.data(withJSONObject: obj, options: .sortedKeys) {
        lines.append(String(decoding: data, as: UTF8.self))
      }
    }
    let text = lines.isEmpty ? "" : lines.joined(separator: "\n") + "\n"
    try Data(text.utf8).write(to: framesDir().appending(path: "\(stem).jsonl"))
    print("MEASURED still \(stem) boxes \(list.count) scale \(scale)")
  }

  private func writeBoxesFile(_ name: String, list: [Box], scale: Double) {
    let lines: [String] = list.compactMap { box in
      let f = box.rect
      let obj: [String: Any] = [
        "probe": true, "id": box.id, "label": box.label,
        "frame": [Double((f.minX * 100).rounded() / 100), Double((f.minY * 100).rounded() / 100),
                  Double((f.width * 100).rounded() / 100), Double((f.height * 100).rounded() / 100)],
        "scale": scale,
      ]
      guard let data = try? JSONSerialization.data(withJSONObject: obj, options: .sortedKeys) else { return nil }
      return String(decoding: data, as: UTF8.self)
    }
    let text = lines.isEmpty ? "" : lines.joined(separator: "\n") + "\n"
    try? Data(text.utf8).write(to: framesDir().appending(path: name))
  }

  @MainActor private func saveGlowShot(_ stem: String, _ kind: String, _ id: String) {
    let name = "\(stem)-\(kind)-\(id).png"
    let data = XCUIScreen.main.screenshot().pngRepresentation
    try? data.write(to: framesDir().appending(path: name))
  }

  @MainActor private func launch(_ page: String, _ scheme: String, _ backdrop: String) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = ["-page", page, "-parts", "LAYERS", "-scheme", scheme, "-backdrop", backdrop]
    app.launch()
    Thread.sleep(forTimeInterval: 2.5)
    return app
  }

  /// One finger along points with their times (offsets in seconds), using XCPointerEventPath like MagnetTouch.
  private func finger(_ path: [(point: CGPoint, time: Double)], tag: String) throws {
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
      guard object.responds(to: selector), let method = object.method(for: selector) else {
        throw NSError(domain: "ProbeAllTouch", code: 1, userInfo: [NSLocalizedDescriptionKey: name])
      }
      return (unsafeBitCast(method, to: T.self), selector)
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
    let record = try XCTUnwrap(named(emptyRecord, namedName, tag as NSString).takeUnretainedValue() as? NSObject)
    let (add, addName) = try call(record, "addPointerEventPath:", Add.self)
    add(record, addName, touch)
    let (send, sendName) = try call(record, "synthesizeWithError:", Send.self)
    guard send(record, sendName, nil as UnsafeMutableRawPointer?) else {
      throw NSError(
        domain: "ProbeAllTouch", code: 2,
        userInfo: [NSLocalizedDescriptionKey: "XCSynthesizedEventRecord synthesis failed for \(tag)"])
    }
    print("MEASURED finger \(tag) sent true")
  }

  /// Touch down outside a control, glide across it at about 60 pt/s and lift outside. A lossless PNG is taken
  /// while the finger is right over the middle of the control.
  @MainActor private func glide(_ box: CGRect, id: String, stem: String, app: XCUIApplication) throws {
    let horizontal = box.width < 240
    let start: CGPoint
    let end: CGPoint
    if horizontal {
      start = CGPoint(x: max(4, box.minX - 44), y: box.midY)
      end = CGPoint(x: min(app.frame.width - 4, box.maxX + 44), y: box.midY)
    } else {
      start = CGPoint(x: box.midX, y: max(40, box.minY - 36))
      end = CGPoint(x: box.midX, y: min(app.frame.height - 20, box.maxY + 36))
    }
    let distance = Double(hypot(end.x - start.x, end.y - start.y))
    let travel = max(distance / 60.0, 1.2)
    var path: [(point: CGPoint, time: Double)] = [(start, 0), (start, 0.25)]
    let steps = max(Int(travel / 0.05), 10)
    for step in 1...steps {
      let share = Double(step) / Double(steps)
      path.append(
        (CGPoint(x: start.x + (end.x - start.x) * share, y: start.y + (end.y - start.y) * share), 0.25 + travel * share))
    }
    path.append((end, 0.25 + travel + 0.35))

    final class FailureBox: @unchecked Sendable {
      private let lock = NSLock()
      private var error: Error?
      func save(_ e: Error) { lock.lock(); error = e; lock.unlock() }
      func read() -> Error? { lock.lock(); defer { lock.unlock() }; return error }
    }
    let done = Flag()
    let failure = FailureBox()
    let dispatchPath = path
    DispatchQueue.global(qos: .userInitiated).async { [self] in
      do {
        try finger(dispatchPath, tag: "glide-\(id)")
      } catch {
        failure.save(error)
      }
      done.set(true)
    }
    // Midpoint of the glide across the control, in seconds from synthesis start.
    let fraction = horizontal
      ? min(max((box.midX - start.x) / max(end.x - start.x, 1), 0.05), 0.95)
      : min(max((box.midY - start.y) / max(end.y - start.y, 1), 0.05), 0.95)
    Thread.sleep(forTimeInterval: 0.25 + travel * fraction)
    saveGlowShot(stem, "glide", id)
    let deadline = Date().addingTimeInterval(Double(path.last!.time) + 5)
    while !done.get(), Date() < deadline { Thread.sleep(forTimeInterval: 0.1) }
    if let error = failure.read() { throw error }
    guard done.get() else {
      throw NSError(
        domain: "ProbeAllTouch", code: 3,
        userInfo: [NSLocalizedDescriptionKey: "glide synthesis timed out for \(id)"])
    }
    Thread.sleep(forTimeInterval: 0.6)
  }

  /// Press-and-drag magnetic pulls: (+80, 0) then (+60, -60) returning inside, and (0, -80) released outside.
  @MainActor private func pullPair(_ box: CGRect, name: String) throws {
    let from = CGPoint(x: box.midX, y: box.midY)
    let a = CGPoint(x: from.x + 80, y: from.y)
    let b = CGPoint(x: from.x + 60, y: from.y - 60)
    try finger([(from, 0), (from, 0.5), (a, 1.5), (a, 1.8), (b, 2.6), (b, 2.9), (from, 3.8), (from, 4.1)], tag: name + "-back")
    Thread.sleep(forTimeInterval: 1.2)

    let c = CGPoint(x: from.x, y: from.y - 80)
    let out = CGPoint(x: from.x, y: max(20, min(820, from.y - 170)))
    try finger([(from, 0), (from, 0.5), (c, 1.5), (c, 1.9), (out, 2.6)], tag: name + "-out")
    Thread.sleep(forTimeInterval: 1.2)
  }

  @MainActor func testTranslucencyStills() throws {
    continueAfterFailure = true
    let pages = [
      "probe-fields", "probe-buttons-all", "probe-controls-all", "probe-overlays-all",
      "probe-overlays-popover", "probe-overlays-sheet", "probe-overlays-alert", "probe-overlays-dialog",
    ]
    for backdrop in ["plain", "refraction"] {
      for scheme in ["light", "dark"] {
        for page in pages {
          let app = launch(page, scheme, backdrop)
          _ = try saveStill(page, scheme, backdrop, app)
        }
        // Context menu rows: opened by a long press on the context target, saved under its own page name.
        let app = launch("probe-overlays-all", scheme, backdrop)
        let target = query("context-target", app)
        if target.waitForExistence(timeout: 5) {
          target.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).press(forDuration: 1.5)
          Thread.sleep(forTimeInterval: 1.5)
          var list: [Box] = []
          var rects: [CGRect] = []
          for (id, title) in [("context-copy", "Copy"), ("context-share", "Share"), ("context-delete", "Delete")] {
            let button = app.buttons[title].firstMatch
            if button.exists {
              list.append(Box(id: id, rect: button.frame, label: title))
              rects.append(button.frame)
            }
          }
          let union = rects.reduce(into: CGRect.null) { $0 = $0.union($1) }
          if !union.isNull {
            list.append(Box(id: "context-menu-surface", rect: union.insetBy(dx: -14, dy: -14), label: "Context menu"))
          }
          try saveStillNamed("probe-overlays-context-\(scheme)-\(backdrop)", list: list, app: app)
        }
      }
    }
  }

  @MainActor func testFieldsGlowAndMagnet() throws {
    continueAfterFailure = true
    let page = "probe-fields"
    for backdrop in ["plain", "refraction"] {
      for scheme in ["light", "dark"] {
        let app = launch(page, scheme, backdrop)
        let stem = "\(page)-\(scheme)-\(backdrop)"
        _ = try saveStill(page, scheme, backdrop, app)
        for box in boxes(page, app) {
          let element = box.id == "search-field" ? app.searchFields.firstMatch : query(box.id, app)
          let frame = element.exists ? element.frame : box.rect
          guard frame.width > 2, frame.minY > 0, frame.minY < 820 else { continue }
          print("MEASURED glide field \(stem) \(box.id) \(frame)")
          try glide(frame, id: box.id, stem: stem, app: app)
          try pullPair(frame, name: "field-\(box.id)")
        }
      }
    }
  }

  @MainActor func testButtonsAllGlowAndMagnet() throws {
    continueAfterFailure = true
    let page = "probe-buttons-all"
    for backdrop in ["plain", "refraction"] {
      for scheme in ["light", "dark"] {
        let app = launch(page, scheme, backdrop)
        let stem = "\(page)-\(scheme)-\(backdrop)"
        _ = try saveStill(page, scheme, backdrop, app)
        for box in boxes(page, app) {
          guard box.rect.width > 2, box.rect.minY > 0, box.rect.minY < 820 else { continue }
          print("MEASURED glide button \(stem) \(box.id) \(box.rect)")
          try glide(box.rect, id: box.id, stem: stem, app: app)
          try pullPair(box.rect, name: "button-\(box.id)")
        }
      }
    }
  }

  @MainActor func testOverlaysAllMagnet() throws {
    continueAfterFailure = true
    for scheme in ["light", "dark"] {
      let backdrop = "refraction"
      // Popover body, button and field.
      var app = launch("probe-overlays-popover", scheme, backdrop)
      _ = try saveStill("probe-overlays-popover", scheme, backdrop, app)
      for box in boxes("probe-overlays-popover", app) {
        if box.rect.width > 4, box.rect.height > 4 {
          print("MEASURED overlay pull popover \(scheme) \(box.id)")
          try pullPair(box.rect, name: "popover-\(box.id)")
          if !app.buttons["Action"].firstMatch.exists {
            app = launch("probe-overlays-popover", scheme, backdrop)
          }
        }
      }

      // Sheet grabber, button and text field.
      app = launch("probe-overlays-sheet", scheme, backdrop)
      _ = try saveStill("probe-overlays-sheet", scheme, backdrop, app)
      for box in boxes("probe-overlays-sheet", app) where box.id != "sheet-surface" {
        guard box.rect.minY > 0, box.rect.minY < 820 else { continue }
        print("MEASURED overlay pull sheet \(scheme) \(box.id)")
        try pullPair(box.rect, name: "sheet-\(box.id)")
        if !app.sheets.firstMatch.exists { app = launch("probe-overlays-sheet", scheme, backdrop) }
      }

      // confirmationDialog buttons.
      app = launch("probe-overlays-dialog", scheme, backdrop)
      _ = try saveStill("probe-overlays-dialog", scheme, backdrop, app)
      for box in boxes("probe-overlays-dialog", app) {
        print("MEASURED overlay pull dialog \(scheme) \(box.id)")
        try pullPair(box.rect, name: "dialog-\(box.id)")
        if !app.buttons["Action One"].firstMatch.exists {
          app = launch("probe-overlays-dialog", scheme, backdrop)
        }
      }

      // Context menu trigger and rows.
      app = launch("probe-overlays-all", scheme, backdrop)
      let trigger = query("context-target", app)
      if trigger.waitForExistence(timeout: 5) {
        try pullPair(trigger.frame, name: "context-trigger")
      }
      if !app.buttons["Copy"].firstMatch.exists {
        trigger.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).press(forDuration: 1.5)
        Thread.sleep(forTimeInterval: 1.5)
      }
      if app.buttons["Copy"].firstMatch.waitForExistence(timeout: 5) {
        // Persist context-row boxes alongside this app session's page metadata so analyze_magnetic
        // attributes context-row pulls to context-* rather than to underlying page controls.
        var contextList: [Box] = []
        for (cid, title) in [("context-copy", "Copy"), ("context-share", "Share"), ("context-delete", "Delete")] {
          let row = app.buttons[title].firstMatch
          if row.exists { contextList.append(Box(id: cid, rect: row.frame, label: title)) }
        }
        let contextUnion = contextList.map(\.rect).reduce(CGRect.null) { $0.union($1) }
        if !contextUnion.isNull {
          contextList.append(Box(id: "context-menu-surface", rect: contextUnion.insetBy(dx: -12, dy: -12), label: "Context menu"))
        }
        let ctxShot = XCUIScreen.main.screenshot()
        let ctxPx = UIImage(data: ctxShot.pngRepresentation)?.cgImage?.width ?? Int(app.frame.width)
        writeBoxesFile(
          "boxes-probe-overlays-all-\(scheme)-refraction.jsonl", list: contextList,
          scale: Double(ctxPx) / Double(max(app.frame.width, 1)))
        for title in ["Copy", "Delete"] {
          let row = app.buttons[title].firstMatch
          if row.exists { try pullPair(row.frame, name: "context-row-\(title)") }
          if !app.buttons["Copy"].firstMatch.exists {
            let again = query("context-target", app)
            again.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).press(forDuration: 1.5)
            Thread.sleep(forTimeInterval: 1.5)
            break
          }
        }
      }

      // Tab bar, toolbar items and List rows on probe-overlays-all.
      app = launch("probe-overlays-all", scheme, backdrop)
      _ = try saveStill("probe-overlays-all", scheme, backdrop, app)
      let tabBar = app.tabBars.firstMatch
      if tabBar.exists {
        let f = tabBar.frame
        let tabBox = CGRect(x: f.minX + f.width * 0.3, y: f.minY + 8, width: 56, height: 44)
        print("MEASURED overlay pull tab bar \(scheme)")
        try pullPair(tabBox, name: "tab-bar")
      }
      for id in ["toolbar-share", "toolbar-add", "toolbar-done", "list-row-1", "list-row-2", "menu-trigger"] {
        let element = query(id, app)
        guard element.waitForExistence(timeout: 3), element.frame.width > 2 else { continue }
        try pullPair(element.frame, name: "bars-\(id)")
        if id == "menu-trigger", app.buttons["Menu One"].exists {
          // Close an opened menu by tapping an empty area before the next pull.
          app.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.45)).tap()
          Thread.sleep(forTimeInterval: 0.8)
        }
      }
    }
  }
}

/// iPadOS 26 pointer probe: smooth hover() sweeps with stops at 15/50/85% without a click, plus press-and-drag,
/// on non-glass fields, every button style, controls, bars and overlays.
final class ProbeAllPointerTouch: XCTestCase {
  private func framesDir() -> URL {
    if let path = ProcessInfo.processInfo.environment["FRAMES"] {
      return URL(filePath: path)
    }
    return URL(filePath: NSTemporaryDirectory())
  }

  @MainActor private func query(_ id: String, _ app: XCUIApplication) -> XCUIElement {
    let tagged = app.descendants(matching: .any).matching(identifier: id).firstMatch
    if tagged.exists { return tagged }
    let titles: [String: String] = [
      "alert-cancel": "Cancel", "alert-continue": "Continue", "alert-delete": "Delete",
      "dialog-action": "Action One", "dialog-delete": "Delete", "dialog-cancel": "Cancel",
    ]
    if let title = titles[id] { return app.buttons[title].firstMatch }
    return tagged
  }

  @MainActor private func launch(_ page: String, _ scheme: String, _ backdrop: String) throws -> XCUIApplication {
    print("MEASURED pointer supported: \(XCUIDevice.shared.supportsPointerInteraction)")
    XCTAssertTrue(XCUIDevice.shared.supportsPointerInteraction, "this device has no pointer")
    let app = XCUIApplication()
    app.launchArguments = ["-page", page, "-parts", "LAYERS", "-scheme", scheme, "-backdrop", backdrop]
    app.launch()
    Thread.sleep(forTimeInterval: 2.5)
    return app
  }

  @MainActor private func saveBoxes(
    _ stem: String, ids: [String], extra: [(id: String, element: XCUIElement)] = [], app: XCUIApplication
  ) throws {
    let shot = XCUIScreen.main.screenshot()
    try shot.pngRepresentation.write(to: framesDir().appending(path: "\(stem)-rest.png"))
    let pixelWidth = CGFloat(UIImage(data: shot.pngRepresentation)?.cgImage?.width ?? 1170)
    let scale = pixelWidth / max(app.frame.width, 1)
    var pairs: [(id: String, element: XCUIElement)] = ids.map {
      (id: $0, element: $0 == "search-field" ? app.searchFields.firstMatch : query($0, app))
    } + extra
    var seen = Set<String>()
    pairs = pairs.filter { seen.insert($0.id).inserted }
    var lines: [String] = []
    for (id, element) in pairs {
      guard element.exists, element.frame.width > 2, element.frame.height > 2 else { continue }
      let f = element.frame
      let obj: [String: Any] = [
        "probe": true, "id": id, "label": element.label,
        "frame": [f.minX, f.minY, f.width, f.height].map { Double(($0 * 100).rounded() / 100) },
        "scale": Double(scale),
      ]
      if let data = try? JSONSerialization.data(withJSONObject: obj, options: .sortedKeys) {
        lines.append(String(decoding: data, as: UTF8.self))
      }
    }
    try Data((lines.joined(separator: "\n") + "\n").utf8).write(to: framesDir().appending(path: "\(stem).jsonl"))
  }

  @MainActor private func cross(_ element: XCUIElement, id: String, stem: String, in app: XCUIApplication) {
    guard element.waitForExistence(timeout: 4) else { return }
    let box = element.frame
    guard box.width > 2, box.minY > 0 else { return }
    func move(_ x: CGFloat, _ y: CGFloat) {
      app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y)).hover()
    }
    print("MEASURED pointer \(stem) \(id) \(box)")
    let startX = max(2, box.minX - 60)
    for x in stride(from: startX, through: min(box.maxX, app.frame.width - 2), by: 8) {
      move(x, box.midY)
      for stop in [0.15, 0.5, 0.85] {
        let stopX = box.minX + box.width * stop
        if stopX >= x - 4, stopX < x + 8 {
          move(stopX, box.midY)
          if stop == 0.5 {
            Thread.sleep(forTimeInterval: 0.8)
            let name = "\(stem)-hover-\(id).png"
            try? XCUIScreen.main.screenshot().pngRepresentation.write(to: framesDir().appending(path: name))
            print("MEASURED pointer-hover \(stem) \(id) \(Date().timeIntervalSince1970)")
          } else {
            Thread.sleep(forTimeInterval: 0.4)
          }
        }
      }
    }
    move(box.midX, box.midY)
    for y in stride(from: box.midY, through: max(2, box.minY - 50), by: -8) { move(box.midX, y) }
    Thread.sleep(forTimeInterval: 0.4)

    // Press and drag +80 X, -20 Y and release outside so buttons are not clicked twice.
    let from = app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: box.midX, dy: box.midY))
    let to = app.coordinate(withNormalizedOffset: .zero)
      .withOffset(CGVector(dx: min(app.frame.width - 8, box.midX + 80), dy: max(8, box.midY - 20)))
    from.press(forDuration: 0.5, thenDragTo: to, withVelocity: XCUIGestureVelocity(120), thenHoldForDuration: 0.5)
    Thread.sleep(forTimeInterval: 0.8)
  }

  @MainActor private func sweepPage(_ page: String, ids: [String]) throws {
    for backdrop in ["refraction", "plain"] {
      for scheme in ["light", "dark"] {
        let app = try launch(page, scheme, backdrop)
        let stem = "\(page)-\(scheme)-\(backdrop)"
        try saveBoxes(stem, ids: ids, app: app)
        for id in ids {
          let element = id == "search-field" ? app.searchFields.firstMatch : query(id, app)
          cross(element, id: id, stem: stem, in: app)
        }
      }
    }
  }

  @MainActor func testPointerFields() throws {
    continueAfterFailure = true
    try sweepPage("probe-fields", ids: ProbeAllTouch.staticIDs(for: "probe-fields"))
  }

  @MainActor func testPointerButtonsAll() throws {
    continueAfterFailure = true
    try sweepPage("probe-buttons-all", ids: ProbeAllTouch.staticIDs(for: "probe-buttons-all"))
  }

  @MainActor func testPointerControlsAndOverlays() throws {
    continueAfterFailure = true
    try sweepPage("probe-controls-all", ids: ProbeAllTouch.staticIDs(for: "probe-controls-all"))
    let overlayIDs = ProbeAllTouch.staticIDs(for: "probe-overlays-all")
    try sweepPage("probe-overlays-all", ids: overlayIDs)

    for scheme in ["light", "dark"] {
      let app = try launch("probe-overlays-all", scheme, "refraction")
      // Park pointer away from controls, then store tab-item boxes together with a clean resting baseline.
      app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 2, dy: 2)).hover()
      Thread.sleep(forTimeInterval: 0.5)
      let tabExtra: [(id: String, element: XCUIElement)] = ["One", "Two", "Three"].map {
        (id: "tab-\($0)", element: app.tabBars.buttons[$0].firstMatch)
      }
      let overlaysStem = "probe-overlays-all-\(scheme)-refraction"
      try saveBoxes(overlaysStem, ids: overlayIDs, extra: tabExtra, app: app)
      for (id, element) in tabExtra {
        cross(element, id: id, stem: overlaysStem, in: app)
      }
      let menu = query("menu-trigger", app)
      if menu.waitForExistence(timeout: 4) {
        cross(menu, id: "menu-trigger", stem: overlaysStem, in: app)
        menu.click()
        Thread.sleep(forTimeInterval: 1.0)
        // Menu-open resting baseline and safe_id-normalised menu-* IDs so hover diffs do not compare
        // against the underlying closed-menu page or fall back to full-screen crops.
        let menuStem = "probe-overlays-menu-\(scheme)-refraction"
        let menuPairs: [(id: String, element: XCUIElement, title: String)] = [
          ("menu-one", app.buttons["Menu One"].firstMatch, "Menu One"),
          ("menu-two", app.buttons["Menu Two"].firstMatch, "Menu Two"),
          ("menu-delete", app.buttons["Delete"].firstMatch, "Delete"),
        ]
        let menuExtra: [(id: String, element: XCUIElement)] = menuPairs.map { ($0.id, $0.element) }
        try saveBoxes(menuStem, ids: [], extra: menuExtra, app: app)
        for (id, element, _) in menuPairs {
          cross(element, id: id, stem: menuStem, in: app)
        }
      }

      for (page, ids) in [
        ("probe-overlays-popover", ProbeAllTouch.staticIDs(for: "probe-overlays-popover")),
        ("probe-overlays-sheet", ProbeAllTouch.staticIDs(for: "probe-overlays-sheet")),
        ("probe-overlays-alert", ["alert-cancel", "alert-continue", "alert-delete"]),
        ("probe-overlays-dialog", ["dialog-action", "dialog-delete", "dialog-cancel"]),
      ] {
        let openApp = try launch(page, scheme, "refraction")
        try saveBoxes("\(page)-\(scheme)-refraction", ids: ids, app: openApp)
        for id in ids {
          cross(query(id, openApp), id: id, stem: "\(page)-\(scheme)-refraction", in: openApp)
        }
      }
    }
  }
}
