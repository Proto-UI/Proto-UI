import ImageIO
import SwiftUI
import UIKit

// What Reference.swift, Controls.swift, Stills.swift and Styles.swift share.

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

/// What UIKit says about every view on the screen.
@MainActor enum ViewTree {
  /// JSON has no infinite numbers. Some views of the system are so large that the product would be one.
  private static func rounded(_ value: CGFloat) -> Double {
    abs(value) < 1e9 ? (Double(value) * 100).rounded() / 100 : -1
  }

  private static func hex(_ color: UIColor, _ traits: UITraitCollection) -> String {
    var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
    guard color.resolvedColor(with: traits).getRed(&r, green: &g, blue: &b, alpha: &a) else { return "\(color)" }
    let level = { (value: CGFloat) in Int((min(max(value, 0), 1) * 255).rounded()) }
    return String(format: "#%02x%02x%02x %.3f", level(r), level(g), level(b), Double(a))
  }

  /// One line of JSON per view: class, depth in the tree, frame on the screen, and what it says about its look.
  static func write() {
    var lines: [String] = []
    func visit(_ view: UIView, _ depth: Int) {
      guard !view.isHidden, view.alpha > 0 else { return }
      let box = view.convert(view.bounds, to: nil)
      var values: [String: Any] = [
        "class": "\(type(of: view))", "depth": depth,
        "frame": [rounded(box.minX), rounded(box.minY), rounded(box.width), rounded(box.height)],
      ]
      if view.layer.cornerRadius > 0 {
        values["radius"] = rounded(view.layer.cornerRadius)
        values["curve"] = view.layer.cornerCurve.rawValue
      }
      if view.alpha < 1 { values["alpha"] = rounded(view.alpha) }
      if let color = view.backgroundColor { values["background"] = hex(color, view.traitCollection) }
      if let effect = (view as? UIVisualEffectView)?.effect { values["effect"] = "\(effect)" }
      var font: UIFont?
      if let label = view as? UILabel {
        values["text"] = label.text ?? ""
        values["color"] = hex(label.textColor, label.traitCollection)
        font = label.font
      }
      if let field = view as? UITextField { font = field.font }
      if let editor = view as? UITextView {
        font = editor.font
        let inset = editor.textContainerInset
        values["inset"] = [rounded(inset.top), rounded(inset.left), rounded(inset.bottom), rounded(inset.right)]
      }
      if let font {
        values["points"] = rounded(font.pointSize)
        let traits = CTFontCopyTraits(font as CTFont) as NSDictionary
        values["weight"] = rounded(CGFloat((traits[kCTFontWeightTrait] as? NSNumber)?.doubleValue ?? -9))
      }
      if let data = try? JSONSerialization.data(withJSONObject: values, options: .sortedKeys) {
        lines.append(String(decoding: data, as: UTF8.self))
      }
      view.subviews.forEach { visit($0, depth + 1) }
    }
    for scene in UIApplication.shared.connectedScenes {
      (scene as? UIWindowScene)?.windows.forEach { visit($0, 0) }
    }
    try? Data((lines.joined(separator: "\n") + "\n").utf8).write(
      to: URL.temporaryDirectory.appending(path: "tree.jsonl"))
  }
}
