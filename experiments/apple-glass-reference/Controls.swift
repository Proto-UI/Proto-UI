import ImageIO
import SwiftUI
import UIKit

// Shows the system's own controls and writes down what each of them measures while it runs.
// Launch arguments: -page text|label|icon|roles|others|menu|popover|alert|sheet -scheme light|dark -backdrop plain|demo|white|black|refraction

/// One line of JSON per measured thing, in the temporary folder of the app.
@MainActor private enum Report {
  static var lines: [String: String] = [:]
  static let file = URL.temporaryDirectory.appending(path: "measures.jsonl")

  static func add(_ name: String, _ values: [String: Any]) {
    var all = values
    all["name"] = name
    guard let data = try? JSONSerialization.data(withJSONObject: all, options: .sortedKeys) else { return }
    lines[name] = String(decoding: data, as: UTF8.self)
    let text = lines.sorted { $0.key < $1.key }.map(\.value).joined(separator: "\n") + "\n"
    try? Data(text.utf8).write(to: file)
  }
}

private func rounded(_ value: CGFloat) -> Double { (Double(value) * 100).rounded() / 100 }

/// 0 is regular, 0.23 medium, 0.3 semibold, 0.4 bold.
private func weight(_ font: CTFont) -> Double {
  let traits = CTFontCopyTraits(font) as NSDictionary
  return rounded(CGFloat((traits[kCTFontWeightTrait] as? NSNumber)?.doubleValue ?? -9))
}

private struct Box: ViewModifier {
  let name: String
  func body(content: Content) -> some View {
    content.onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { box in
      Report.add(
        name,
        [
          "x": rounded(box.minX), "y": rounded(box.minY), "width": rounded(box.width),
          "height": rounded(box.height),
        ])
    }
  }
}
extension View {
  fileprivate func measured(_ name: String) -> some View { modifier(Box(name: name)) }
}

/// The label of a button, which also reports the font that the button gave it.
private struct Caption: View {
  let name: String
  let text: Bool
  let icon: Bool
  @Environment(\.font) private var font
  @Environment(\.fontResolutionContext) private var context

  var body: some View {
    let used = (font ?? .body).resolve(in: context)
    HStack(spacing: 6) {
      if icon { Image(systemName: "heart.fill").measured("\(name) icon") }
      if text { Text("Button").measured("\(name) text") }
    }
    .onAppear {
      Report.add(
        "\(name) font", ["points": rounded(used.pointSize), "weight": weight(used.ctFont), "given": font != nil])
    }
  }
}

private let sizes: [(String, ControlSize)] = [
  ("mini", .mini), ("small", .small), ("regular", .regular), ("large", .large), ("extraLarge", .extraLarge),
]

private struct Pair: View {
  let name: String
  let size: ControlSize
  var text = true
  var icon = false
  var shape: ButtonBorderShape = .automatic
  var role: ButtonRole?
  var off = false

  var body: some View {
    button("glass \(name)").buttonStyle(.glass).modifier(Setup(pair: self)).measured("glass \(name)")
    button("prominent \(name)").buttonStyle(.glassProminent).modifier(Setup(pair: self)).measured("prominent \(name)")
  }

  private func button(_ name: String) -> some View {
    Button(role: role) {} label: { Caption(name: name, text: text, icon: icon) }
  }

  private struct Setup: ViewModifier {
    let pair: Pair
    func body(content: Content) -> some View {
      content.controlSize(pair.size).buttonBorderShape(pair.shape).disabled(pair.off)
    }
  }
}

/// What the device is set to, so that a frame with a setting that did not arrive is not kept.
@MainActor private func settings() -> Data {
  var words = ["scale-\(Int(UIScreen.main.scale))", UIApplication.shared.preferredContentSizeCategory.rawValue]
  if UIAccessibility.isDarkerSystemColorsEnabled { words.append("contrast") }
  if UIAccessibility.isReduceTransparencyEnabled { words.append("transparency") }
  if UIAccessibility.isReduceMotionEnabled { words.append("motion") }
  return Data(words.joined(separator: " ").utf8)
}

/// NAME.png of the bundle, pixel for pixel: 3 pixels per point, or NAME@2x.png on a screen with 2.
@MainActor private func stored(_ name: String) -> Image? {
  let scale = UIScreen.main.scale
  guard let file = Bundle.main.url(forResource: scale == 2 ? "\(name)@2x" : name, withExtension: "png"),
    let source = CGImageSourceCreateWithURL(file as CFURL, nil),
    let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
  else { return nil }
  return Image(decorative: image, scale: scale)
}

private struct Backdrop: View {
  let name: String
  let dark: Bool
  var body: some View {
    if name == "demo" {
      Canvas { context, size in
        func color(_ hex: Int, _ alpha: Double = 1) -> Color {
          Color(
            .sRGB, red: Double(hex >> 16) / 255, green: Double(hex >> 8 & 255) / 255,
            blue: Double(hex & 255) / 255, opacity: alpha)
        }
        // The scene behind the demos of the website, without its slow drift.
        let w = size.width, h = size.height, all = Path(CGRect(origin: .zero, size: size))
        let sky = dark ? [0x182c42, 0x28394e, 0x3b3049] : [0xdbeaf5, 0xe4e7f3, 0xf1dce4]
        context.fill(
          all,
          with: .linearGradient(
            Gradient(stops: [
              .init(color: color(sky[0]), location: 0), .init(color: color(sky[1]), location: 0.52),
              .init(color: color(sky[2]), location: 1),
            ]), startPoint: .zero, endPoint: CGPoint(x: w, y: h)))
        context.fill(
          all,
          with: .radialGradient(
            Gradient(colors: [color(0xffffff, dark ? 0.047 : 0.702), color(0xffffff, 0)]),
            center: CGPoint(x: w * 0.22, y: h * 0.08), startRadius: 0, endRadius: max(w * 0.7, h)))
        let layers =
          dark
          ? [(0x3a5366, 0x283c50), (0x29495a, 0x1d3044), (0x253b4e, 0x172b3f)]
          : [(0xc8dce9, 0xb5cbdc), (0xbfd8de, 0xa9c5d4), (0xb1cdd9, 0x98b7cd)]
        for (index, layer) in layers.enumerated() {
          let y = h * (0.38 + CGFloat(index) * 0.18)
          var path = Path()
          path.move(to: CGPoint(x: 0, y: y + h * 0.08))
          path.addCurve(
            to: CGPoint(x: w, y: y - h * 0.08), control1: CGPoint(x: w * 0.25, y: y - h * 0.32),
            control2: CGPoint(x: w * 0.62, y: y + h * 0.28))
          path.addLine(to: CGPoint(x: w, y: h))
          path.addLine(to: CGPoint(x: 0, y: h))
          path.closeSubpath()
          context.fill(
            path,
            with: .linearGradient(
              Gradient(colors: [color(layer.0), color(layer.1)]), startPoint: CGPoint(x: 0, y: y),
              endPoint: CGPoint(x: 0, y: h)))
        }
      }
    } else if let picture = stored(name) {
      picture
    } else if name == "white" || name == "black" {
      Color(.sRGB, white: name == "white" ? 1 : 0)
    } else {
      Color(.systemBackground)
    }
  }
}

/// The same buttons from UIKit, which states its fonts and insets, and how far a touch reaches.
private struct Kit: UIViewRepresentable {
  func makeUIView(context: Context) -> UIView {
    let host = UIView(frame: CGRect(x: 0, y: 0, width: 390, height: 844))
    host.alpha = 0.02
    let all: [(String, UIButton.Configuration.Size)] = [
      ("mini", .mini), ("small", .small), ("medium", .medium), ("large", .large),
    ]
    let styles: [(String, UIButton.Configuration)] = [("glass", .glass()), ("prominent", .prominentGlass())]
    for (style, base) in styles {
      for (size, value) in all {
        for (kind, title, image) in [("text", true, false), ("label", true, true), ("icon", false, true)] {
          var setup = base
          setup.buttonSize = value
          if title { setup.title = "Button" }
          if image { setup.image = UIImage(systemName: "heart.fill") }
          let button = UIButton(configuration: setup)
          button.sizeToFit()
          host.addSubview(button)
          button.layoutIfNeeded()
          let used = button.configuration ?? setup
          var values: [String: Any] = [
            "width": rounded(button.bounds.width), "height": rounded(button.bounds.height),
            "top": rounded(used.contentInsets.top), "leading": rounded(used.contentInsets.leading),
            "corners": "\(used.cornerStyle)", "gap": rounded(used.imagePadding),
            "color": "\(button.titleColor(for: .normal) ?? .clear)",
          ]
          if title, let font = button.titleLabel?.font {
            values["points"] = rounded(font.pointSize)
            values["weight"] = weight(font as CTFont)
          }
          if image, let box = button.imageView?.frame {
            values["iconWidth"] = rounded(box.width)
            values["iconHeight"] = rounded(box.height)
          }
          // How far above and beside the button a touch still counts.
          var up: CGFloat = 0, left: CGFloat = 0
          let middle = CGPoint(x: button.bounds.midX, y: button.bounds.midY)
          while up < 40, button.point(inside: CGPoint(x: middle.x, y: -up - 0.5), with: nil) { up += 1 }
          while left < 40, button.point(inside: CGPoint(x: -left - 0.5, y: middle.y), with: nil) { left += 1 }
          values["touchAbove"] = rounded(up)
          values["touchBeside"] = rounded(left)
          Report.add("uikit \(style) \(size) \(kind)", values)
        }
      }
    }
    let others: [(String, UIView)] = [
      ("switch", UISwitch()), ("slider", UISlider()), ("segments", UISegmentedControl(items: ["One", "Two", "Three"])),
    ]
    for (name, view) in others {
      let size = view.intrinsicContentSize
      Report.add("uikit \(name)", ["width": rounded(size.width), "height": rounded(size.height)])
    }
    // The labels of the segments are ordinary labels inside the control.
    let segments = UISegmentedControl(items: ["One", "Two", "Three"])
    segments.selectedSegmentIndex = 0
    segments.frame = CGRect(x: 0, y: 0, width: 300, height: 32)
    host.addSubview(segments)
    DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
      var rest: [UIView] = [segments]
      while let view = rest.popLast() {
        rest += view.subviews
        guard let label = view as? UILabel, let text = label.text, let font = label.font else { continue }
        Report.add(
          "uikit segment label \(text)", ["points": rounded(font.pointSize), "weight": weight(font as CTFont)])
      }
    }
    return host
  }
  func updateUIView(_ view: UIView, context: Context) {}
}

private struct Page: View {
  let name: String
  @State private var on = true
  @State private var off = false
  @State private var value = 0.5
  @State private var choice = 0
  @State private var open = false

  var body: some View {
    VStack(spacing: 26) {
      switch name {
      case "text", "label", "icon":
        ForEach(sizes, id: \.0) { size in
          HStack(spacing: 16) {
            Pair(name: "\(size.0) \(name)", size: size.1, text: name != "icon", icon: name != "text")
            if name == "icon" {
              Pair(name: "\(size.0) circle", size: size.1, text: false, icon: true, shape: .circle)
            }
          }
        }
      case "roles":
        HStack(spacing: 16) { Pair(name: "destructive", size: .large, role: .destructive) }
        HStack(spacing: 16) { Pair(name: "disabled", size: .large, off: true) }
        HStack(spacing: 16) { Pair(name: "red", size: .large).tint(.red) }
        HStack(spacing: 16) { Pair(name: "rounded", size: .large, shape: .roundedRectangle(radius: 12)) }
        HStack(spacing: 16) { Pair(name: "bold", size: .large).fontWeight(.bold) }
      case "menu":
        // A touch opens it; see ControlsTouch.swift.
        Menu("Menu") {
          Button("One") {}
          Button("Two", systemImage: "heart.fill") {}
          Button("Three", role: .destructive) {}
        }
        .buttonStyle(.glass).controlSize(.large).measured("menu button")
      case "popover":
        Button("Button") {}.popover(isPresented: $open) {
          Text("Popover").padding(24).measured("popover content").presentationCompactAdaptation(.popover)
        }
      case "alert":
        Color.clear.frame(height: 1).alert("Title", isPresented: $open) {
          Button("Cancel", role: .cancel) {}
          Button("Continue") {}
        } message: {
          Text("Message")
        }
      case "sheet":
        Color.clear.frame(height: 1).sheet(isPresented: $open) {
          Text("Sheet").measured("sheet content").presentationDetents([.medium])
        }
      default:
        HStack(spacing: 24) {
          Toggle("", isOn: $on).labelsHidden().measured("toggle on")
          Toggle("", isOn: $off).labelsHidden().measured("toggle off")
          Toggle("", isOn: $on).labelsHidden().disabled(true).measured("toggle disabled")
        }
        Slider(value: $value).frame(width: 300).measured("slider")
        Picker("", selection: $choice) {
          Text("One").tag(0)
          Text("Two").tag(1)
          Text("Three").tag(2)
        }
        .pickerStyle(.segmented).frame(width: 300).measured("segments")
        HStack(spacing: 16) { Pair(name: "press", size: .large) }
        Kit().frame(width: 1, height: 1)
      }
    }
    .padding(.top, 70)
    .task {
      try? await Task.sleep(for: .milliseconds(500))
      open = true
    }
  }
}

@main struct ControlsApp: App {
  private let options = UserDefaults.standard

  var body: some Scene {
    WindowGroup {
      let dark = options.string(forKey: "scheme") == "dark"
      ZStack(alignment: .top) {
        Backdrop(name: options.string(forKey: "backdrop") ?? "plain", dark: dark)
        Page(name: options.string(forKey: "page") ?? "others")
      }
      .onAppear { try? settings().write(to: URL.temporaryDirectory.appending(path: "ready")) }
      .ignoresSafeArea()
      .statusBarHidden()
      .persistentSystemOverlays(.hidden)
      .preferredColorScheme(dark ? .dark : .light)
    }
  }
}
