import XCTest

/// Touches interactive glass while capture.sh records the screen. The page shows its own time.
final class Press: XCTestCase {
  @MainActor func testPress() {
    let app = XCUIApplication()
    app.launchArguments = [
      "-film", "still", "-interactive", "1", "-variant", "regular",
      "-items", "waves,240,56,28 waves,240,120,24 ffffff,240,56,28",
    ]
    app.launch()
    let origin = app.coordinate(withNormalizedOffset: .zero)
    func at(_ x: Double, _ y: Double) -> XCUICoordinate { origin.withOffset(CGVector(dx: x, dy: y)) }
    // The middle and one end of the capsule, the middle of the large shape, the capsule over white.
    for point in [at(195, 58), at(95, 58), at(195, 206), at(195, 354)] {
      point.press(forDuration: 1.5)
      sleep(1)
    }
    // A finger that moves along the capsule, then away from it.
    at(95, 58).press(
      forDuration: 0.5, thenDragTo: at(295, 58), withVelocity: .slow, thenHoldForDuration: 1)
    sleep(1)
    at(195, 58).press(
      forDuration: 0.5, thenDragTo: at(195, 130), withVelocity: .slow, thenHoldForDuration: 1)
    sleep(1)
  }

  private var mark = 0

  /// Shows one control over up to eight scenes and holds it over each of them, `along` its width.
  @MainActor private func hold(
    _ control: String, _ scheme: String, _ scenes: String, size: String = "240,40,20", at shift: Double = 0,
    along: Double = 0.5, film: Bool = false
  ) {
    mark += 1
    let app = XCUIApplication()
    let list = scenes.split(separator: " ")
    app.launchArguments = [
      "-control", control, "-scheme", scheme, "-mark", "\(mark)",
      "-items", list.map { "\($0),\(size),at=\(shift)" }.joined(separator: " "),
    ]
    if film { app.launchArguments += ["-film", "still"] }
    app.launch()
    print("MEASURED page \(mark) control \(control) scheme \(scheme) at \(shift) size \(size) scenes \(scenes)")
    let found = control.hasPrefix("slider") ? app.sliders : control.hasPrefix("switch") ? app.switches : app.buttons
    for index in list.indices {
      let element = found.element(boundBy: index)
      print("MEASURED page \(mark) item \(index) \(element.frame)")
      element.coordinate(withNormalizedOffset: CGVector(dx: along, dy: 0.5)).press(forDuration: film ? 1.5 : 2.5)
      if film { sleep(1) }
    }
  }

  /// Holds the controls still, while capture.sh takes one picture after the other.
  @MainActor func testHold() {
    let shapes = "steep-x steep-y cut-x cut-y lines-x lines-y dots hues"
    let colors = "waves ffffff c0c0c0 808080 404040 000000 ff0000 0000ff"
    for scheme in ["light", "dark"] {
      for scenes in [shapes, colors] {
        hold("slider:0.5:bare", scheme, scenes)
        hold("slider:0.5", scheme, scenes)
        hold("switch:0", scheme, scenes, at: -11)
        hold("switch:1", scheme, scenes, at: 11)
      }
      hold("slider:0", scheme, shapes, at: -101.5, along: 0.077)
      hold("slider:1", scheme, shapes, at: 101.5, along: 0.923)
      for control in ["glass", "prominent"] {
        hold(control, scheme, "waves ffffff c0c0c0 808080 404040 000000", size: "91,50,25")
      }
    }
  }

  /// The growth of a knob and of a button, with the time in every frame of the film.
  @MainActor func testGrowth() {
    for control in ["slider:0.5:bare", "switch:0", "glass", "prominent"] {
      hold(control, "light", "steep-x 808080 ffffff", film: true)
    }
  }
}
