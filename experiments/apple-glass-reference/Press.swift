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
}
