import AppKit
import SwiftUI

// Shows the checkbox and the buttons of macOS and writes down what they measure.
// Arguments: OUTPUT_DIRECTORY light|dark plain|color

@MainActor private func rounded(_ value: CGFloat) -> Double { (Double(value) * 100).rounded() / 100 }

@MainActor private func describe(_ control: NSControl, _ name: String) -> [String: Any] {
  let box = control.convert(control.bounds, to: nil), edge = control.alignmentRectInsets
  var values: [String: Any] = [
    "name": name, "x": rounded(box.minX), "y": rounded(box.minY), "width": rounded(box.width),
    "height": rounded(box.height),
    "insets": [rounded(edge.top), rounded(edge.left), rounded(edge.bottom), rounded(edge.right)],
  ]
  if let font = control.font {
    values["points"] = rounded(font.pointSize)
    values["font"] = font.fontName
  }
  if let cell = control.cell as? NSButtonCell {
    let image = cell.imageRect(forBounds: control.bounds), title = cell.titleRect(forBounds: control.bounds)
    values["image"] = [rounded(image.minX), rounded(image.minY), rounded(image.width), rounded(image.height)]
    values["title"] = [rounded(title.minX), rounded(title.minY), rounded(title.width), rounded(title.height)]
  }
  return values
}

@MainActor private final class Delegate: NSObject, NSApplicationDelegate {
  var window: NSWindow!

  func applicationDidFinishLaunching(_ notification: Notification) {
    let arguments = CommandLine.arguments
    let out = URL(filePath: arguments[1]), scheme = arguments[2], backdrop = arguments[3]
    NSApp.appearance = NSAppearance(named: scheme == "dark" ? .darkAqua : .aqua)
    window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 720, height: 420), styleMask: [.titled], backing: .buffered, defer: false)
    window.title = "Controls"
    let page = NSView(frame: NSRect(x: 0, y: 0, width: 720, height: 420))
    page.wantsLayer = true
    window.contentView = page
    if backdrop == "color" {
      let gradient = CAGradientLayer()
      gradient.frame = page.bounds
      gradient.colors = [NSColor.systemTeal.cgColor, NSColor.systemOrange.cgColor, NSColor.systemPurple.cgColor]
      gradient.startPoint = .zero
      gradient.endPoint = CGPoint(x: 1, y: 1)
      page.layer!.addSublayer(gradient)
    }
    let sizes: [(String, NSControl.ControlSize)] = [
      ("mini", .mini), ("small", .small), ("regular", .regular), ("large", .large), ("extraLarge", .extraLarge),
    ]
    var controls: [(String, NSControl)] = []
    for (row, size) in sizes.enumerated() {
      let y = 350 - CGFloat(row) * 58
      var x: CGFloat = 20
      func place(_ name: String, _ control: NSControl) {
        control.controlSize = size.1
        control.font = .systemFont(ofSize: NSFont.systemFontSize(for: size.1))
        control.sizeToFit()
        control.setFrameOrigin(NSPoint(x: x, y: y))
        x += max(control.frame.width, 24) + 14
        page.addSubview(control)
        controls.append(("\(name) \(size.0)", control))
      }
      for (name, state) in [("off", NSControl.StateValue.off), ("on", .on), ("mixed", .mixed)] {
        let box = NSButton(checkboxWithTitle: "", target: nil, action: nil)
        box.allowsMixedState = true
        box.state = state
        place("checkbox \(name)", box)
      }
      let named = NSButton(checkboxWithTitle: "Button", target: nil, action: nil)
      place("checkbox title", named)
      let radio = NSButton(radioButtonWithTitle: "", target: nil, action: nil)
      radio.state = .on
      place("radio on", radio)
      let push = NSButton(title: "Button", target: nil, action: nil)
      place("push", push)
      let glass = NSButton(title: "Button", target: nil, action: nil)
      glass.bezelStyle = .glass
      place("glass", glass)
      let strong = NSButton(title: "Button", target: nil, action: nil)
      strong.bezelStyle = .glass
      strong.keyEquivalent = "\r"
      place("glass default", strong)
      place("switch", NSSwitch())
    }
    window.center()
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
      let lines = controls.map { name, control -> String in
        let data = try! JSONSerialization.data(withJSONObject: describe(control, name), options: .sortedKeys)
        return String(decoding: data, as: UTF8.self)
      }
      try! Data((lines.joined(separator: "\n") + "\n").utf8).write(to: out.appending(path: "mac-measures.jsonl"))
      try! Data("\(self.window.windowNumber)".utf8).write(to: out.appending(path: "mac-window"))
    }
  }
}

@main @MainActor enum ControlsMac {
  static func main() {
    let app = NSApplication.shared, delegate = Delegate()
    app.setActivationPolicy(.regular)
    app.delegate = delegate
    withExtendedLifetime(delegate) { app.run() }
  }
}
