import ImageIO
import SwiftUI
import UIKit

// What Reference.swift, Controls.swift and Stills.swift share.

/// What the device is set to, so that a frame with a setting that did not arrive is not kept.
@MainActor private func settings() -> Data {
  var words = ["scale-\(Int(UIScreen.main.scale))", UIApplication.shared.preferredContentSizeCategory.rawValue]
  if UIAccessibility.isDarkerSystemColorsEnabled { words.append("contrast") }
  if UIAccessibility.isReduceTransparencyEnabled { words.append("transparency") }
  if UIAccessibility.isReduceMotionEnabled { words.append("motion") }
  let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene
  if scene?.effectiveGeometry.interfaceOrientation.isLandscape == true { words.append("wide") }
  return Data(words.joined(separator: " ").utf8)
}

/// Tells capture.sh that the page is there. With -wide 1 the device lies on its side, and the page waits for the turn.
@MainActor func announce() {
  let ready = URL.temporaryDirectory.appending(path: "ready")
  guard UserDefaults.standard.bool(forKey: "wide") else {
    try? settings().write(to: ready)
    return
  }
  let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene
  scene?.requestGeometryUpdate(.iOS(interfaceOrientations: .landscapeRight))
  DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { try? settings().write(to: ready) }
}

/// NAME.png of the bundle, pixel for pixel: 3 pixels per point, or NAME@2x.png on a screen with 2.
@MainActor func stored(_ name: String) -> Image? {
  let scale = UIScreen.main.scale
  guard let file = Bundle.main.url(forResource: scale == 2 ? "\(name)@2x" : name, withExtension: "png"),
    let source = CGImageSourceCreateWithURL(file as CFURL, nil),
    let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
  else { return nil }
  return Image(decorative: image, scale: scale)
}

/// A number as 14 squares from the highest bit on, black for 0 and white for 1. A clock counts 1/60 s.
struct Bits: View {
  let ticks: Int
  var body: some View {
    HStack(spacing: 0) {
      ForEach(0..<14, id: \.self) { bit in
        Rectangle().fill(ticks >> (13 - bit) & 1 == 1 ? Color.white : .black).frame(width: 20, height: 20)
      }
    }
  }
}
