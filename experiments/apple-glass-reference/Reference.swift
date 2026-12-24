import ImageIO
import SwiftUI
import UIKit

// Draws the system's own Liquid Glass over a scene that any renderer can repeat.
// Launch arguments pick the frame: -variant regular|clear -offset <points> -scheme light|dark -glass 0|1
// With -items "scene,width,height,radius ..." the page holds one shape per item; see README.md.
// -tint, -label, -interactive and -spacing change the glass, and -film moves something over time.
// -control slider:<value>[:bare]|switch:0|switch:1|glass|prominent puts a control of the system in its place.
// The scene image:NAME shows NAME.png of the bundle, moved up by -scroll <points>. An item can name its own place
// (x=, y=), look (variant=, tint=) and words (text=zh/17/600: language, size, weight).
// -late 1 adds the glass half a second after the scene, so that it never sees the launch screen.
// -mark <number> writes the number below the items, so that a picture says which page it shows.

private let size = CGSize(width: 390, height: 600)

private struct Scene2D: View {
  let offset: CGFloat
  var body: some View {
    Canvas { context, _ in
      let cell: CGFloat = 20
      let colors: [Color] = [
        Color(.sRGB, red: 0.90, green: 0.16, blue: 0.22), Color(.sRGB, red: 0.98, green: 0.78, blue: 0.10),
        Color(.sRGB, red: 0.10, green: 0.62, blue: 0.36), Color(.sRGB, red: 0.10, green: 0.36, blue: 0.92),
      ]
      for row in 0..<Int(size.height / cell) {
        for column in -20..<40 {
          let x = CGFloat(column) * cell + offset
          let color: Color = (row + column).isMultiple(of: 2) ? .white : colors[((column % 4) + 4) % 4]
          context.fill(Path(CGRect(x: x, y: CGFloat(row) * cell, width: cell, height: cell)), with: .color(color))
        }
      }
      // Thin lines show where the edge of the glass bends the scene.
      for line in stride(from: CGFloat(0), to: size.height, by: 40) {
        context.fill(Path(CGRect(x: 0, y: line, width: size.width, height: 1)), with: .color(.black))
      }
    }
    .frame(width: size.width, height: size.height)
  }
}

/// One shape in the middle of its own band, which is 60 points higher than the shape.
private struct Item {
  let scene: String
  let size: CGSize
  let radius: CGFloat
  let circular: Bool
  /// The gap between two equal shapes side by side; nil for a single shape.
  let gap: CGFloat?
  /// How far the centre of the scene lies to the right of the centre of the item.
  let shift: Double
  /// How far the shape lies to the right of the middle of the page.
  let move: CGFloat
  /// The other fields of the entry by name.
  let own: [String: String]
  let top: CGFloat

  static func parse(_ text: String) -> [Item] {
    var top: CGFloat = 0
    return text.split(separator: " ").map { entry -> Item in
      let field = entry.split(separator: ",").map(String.init)
      let number = field[1...3].map { CGFloat(Double($0)!) }
      defer { top += number[1] + 60 }
      var own: [String: String] = [:]
      for part in field where part.contains("=") {
        let pair = part.split(separator: "=").map(String.init)
        own[pair[0]] = pair[1]
      }
      return Item(
        scene: field[0], size: CGSize(width: number[0], height: number[1]), radius: number[2],
        circular: field.contains("circular"),
        gap: field.first { $0.hasPrefix("gap=") }.map { CGFloat(Double($0.dropFirst(4))!) },
        shift: field.first { $0.hasPrefix("at=") }.map { Double($0.dropFirst(3))! } ?? 0,
        move: field.first { $0.hasPrefix("move=") }.map { CGFloat(Double($0.dropFirst(5))!) } ?? 0,
        own: own, top: top)
    }
  }

  var origin: CGPoint {
    CGPoint(
      x: own["x"].map { CGFloat(Double($0)!) } ?? (390 - size.width) / 2 + move,
      y: own["y"].map { CGFloat(Double($0)!) } ?? top + 30)
  }
  var shape: AnyShape {
    if radius * 2 == size.height && !circular {
      return size.width == size.height ? AnyShape(Circle()) : AnyShape(Capsule())
    }
    return AnyShape(RoundedRectangle(cornerRadius: radius, style: circular ? .circular : .continuous))
  }

  /// The scene as sRGB levels from 0 to 255 before rounding, by the distance from the centre.
  func levels() -> (Double, Double) -> SIMD3<Double> {
    let width = Double(size.width), height = Double(size.height)
    func gray(_ level: Double) -> SIMD3<Double> { SIMD3(repeating: level) }
    func color(_ hex: String) -> SIMD3<Double> {
      let value = Int(hex, radix: 16)!
      return SIMD3(Double(value >> 16), Double(value >> 8 & 255), Double(value & 255))
    }
    let part = scene.split(separator: ":").map(String.init)
    switch scene {
    case "ramp-x": return { u, _ in gray(127.5 + u * 110 / (width / 2 + 10)) }
    case "ramp-y": return { _, v in gray(127.5 + v * 110 / (height / 2 + 10)) }
    case "edge-x":
      let reach = min(width / 2, 60)
      return { u, v in gray(u + width / 2 < (v / height + 0.5) * reach ? 0 : 255) }
    case "edge-y":
      let reach = min(height / 2, 60)
      return { u, v in gray(v + height / 2 < (u / width + 0.5) * reach ? 0 : 255) }
    case "waves":
      return { u, v in
        let red = sin(u / 9 + 0.4 * sin(v / 13)), green = sin(v / 11 + 1), blue = sin((u + v) / 17 + 2)
        return 127.5 + 100 * SIMD3(red, green, blue)
      }
    case _ where part[0] == "patch":
      // The first colour reaches the given distance beyond the box of the shape, the second fills the rest.
      let inner = color(part[1]), outer = color(part[2]), reach = Double(part[3])!
      return { u, v in abs(u) < width / 2 + reach && abs(v) < height / 2 + reach ? inner : outer }
    case _ where part[0] == "split":
      let left = color(part[1]), right = color(part[2])
      return { u, _ in u < 0 ? left : right }
    // Scenes for a small lens: every level belongs to one place, edges lean by 1 in 5, lines are 1 point wide.
    case "steep-x": return { u, _ in gray(127.5 + u * 3) }
    case "steep-y": return { _, v in gray(127.5 + v * 4) }
    case "hues": return { u, v in SIMD3<Double>(127.5 + u * 3, 127.5 + v * 4, 127.5 - u * 3) }
    case "cut-x": return { u, v in gray(u < v / 5 ? 0 : 255) }
    case "cut-y": return { u, v in gray(v < u / 5 ? 0 : 255) }
    case "lines-x": return { u, _ in gray(abs(u - (u / 8).rounded() * 8) < 0.5 ? 0 : 255) }
    case "lines-y": return { _, v in gray(abs(v - (v / 8).rounded() * 8) < 0.5 ? 0 : 255) }
    case "dots":
      return { u, v in
        let x = u - (u / 8).rounded() * 8, y = v - (v / 8).rounded() * 8
        return gray(x * x + y * y < 2.25 ? 0 : 255)
      }
    // Lines of a width at twice that distance, and one edge at a distance inside the left rim.
    case _ where part[0] == "bars-x" || part[0] == "bars-y":
      let line = Double(part[1])!, across = part[0] == "bars-x"
      return { u, v in
        let at = (across ? u : v) / (2 * line)
        return gray(at - at.rounded(.down) < 0.5 ? 0 : 255)
      }
    case _ where part[0] == "near":
      let reach = Double(part[1])!
      return { u, _ in gray(u + width / 2 < reach ? 0 : 255) }
    case "demo:light", "demo:dark":
      let page = demo(dark: scene == "demo:dark"), middle = Double(origin.y) + height / 2
      return { u, v in page(u + 195, v + middle) }
    default:
      let all = color(scene)
      return { _, _ in all }
    }
  }
}

/// The scene behind the demos of the website, without its slow drift, by the place on a page of 390 x 844.
private func demo(dark: Bool) -> (Double, Double) -> SIMD3<Double> {
  typealias Color3 = SIMD3<Double>
  func color(_ value: Int) -> Color3 {
    Color3(Double(value >> 16), Double(value >> 8 & 255), Double(value & 255))
  }
  let w: Double = 390, h: Double = 844
  let skyHex: [Int] = dark ? [0x182c42, 0x28394e, 0x3b3049] : [0xdbeaf5, 0xe4e7f3, 0xf1dce4]
  let upperHex: [Int] = dark ? [0x3a5366, 0x29495a, 0x253b4e] : [0xc8dce9, 0xbfd8de, 0xb1cdd9]
  let lowerHex: [Int] = dark ? [0x283c50, 0x1d3044, 0x172b3f] : [0xb5cbdc, 0xa9c5d4, 0x98b7cd]
  let sky: [Color3] = skyHex.map(color), upper: [Color3] = upperHex.map(color), lower: [Color3] = lowerHex.map(color)
  let light: Double = dark ? 0.047 : 0.702
  let tops: [Double] = [h * 0.38, h * 0.56, h * 0.74]
  func bezier(_ t: Double, _ a: Double, _ b: Double, _ c: Double, _ d: Double) -> Double {
    let r = 1 - t
    let first: Double = r * r * r * a + 3 * r * r * t * b
    let second: Double = 3 * r * t * t * c + t * t * t * d
    return first + second
  }
  // The height of each hill for every pixel column.
  let hills: [[Double]] = tops.map { y in
    (0..<1170).map { column in
      let x = (Double(column) + 0.5) / 3
      var low = 0.0, high = 1.0
      for _ in 0..<30 {
        let t = (low + high) / 2
        if bezier(t, 0, w * 0.25, w * 0.62, w) < x { low = t } else { high = t }
      }
      return bezier(low, y + h * 0.08, y - h * 0.32, y + h * 0.28, y - h * 0.08)
    }
  }
  return { x, y in
    let along = (x * w + y * h) / (w * w + h * h)
    var result: Color3
    if along < 0.52 {
      result = sky[0] + (sky[1] - sky[0]) * (along / 0.52)
    } else {
      result = sky[1] + (sky[2] - sky[1]) * ((along - 0.52) / 0.48)
    }
    let dx = x - w * 0.22, dy = y - h * 0.08
    let glow = light * max(1 - (dx * dx + dy * dy).squareRoot() / h, 0)
    result += (Color3(repeating: 255) - result) * glow
    let column = min(max(Int(x * 3), 0), 1169)
    for index in 0..<3 where y > hills[index][column] {
      let share = min(max((y - tops[index]) / (h - tops[index]), 0), 1)
      result = upper[index] + (lower[index] - upper[index]) * share
    }
    return result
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

/// Draws the bands pixel by pixel. A level between two bytes becomes a fixed pattern of both.
@MainActor private func picture(_ items: [Item]) -> Image {
  if items.first?.scene == "refraction" { return stored("refraction")! }
  if let name = items.first?.scene, name.hasPrefix("image:") { return stored(String(name.dropFirst(6)))! }
  let width = 1170, height = 2532
  var bytes = [UInt8](repeating: 255, count: width * height * 4)
  let bands = items.map { (item: $0, levels: $0.levels()) }
  for row in 0..<height {
    let y = (Double(row) + 0.5) / 3
    let (item, levels) = bands.last { Double($0.item.top) <= y }!
    let v = y - Double(item.origin.y + item.size.height / 2)
    for column in 0..<width {
      let color = levels((Double(column) + 0.5) / 3 - 195 - item.shift, v)
      let pattern = (Double(column) * 0.754877666 + Double(row) * 0.569840291)
        .truncatingRemainder(dividingBy: 1)
      for channel in 0..<3 {
        bytes[(row * width + column) * 4 + channel] = UInt8(min(max(color[channel] + pattern, 0), 255))
      }
    }
  }
  let image = CGImage(
    width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4,
    space: CGColorSpace(name: CGColorSpace.sRGB)!,
    bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue),
    provider: CGDataProvider(data: Data(bytes) as CFData)!, decode: nil, shouldInterpolate: false,
    intent: .defaultIntent)!
  return Image(decorative: image, scale: 3)
}

/// What the launch arguments ask of every glass on the page.
private struct Look {
  let glass: Glass?
  let label: Bool
  let spacing: CGFloat
  let control: [String]

  static func glass(_ variant: String?, _ tint: String?) -> Glass {
    let glass: Glass = variant == "clear" ? .clear : .regular
    guard let tint else { return glass }
    let value = Int(tint, radix: 16)!
    return glass.tint(
      Color(
        .sRGB, red: Double(value >> 16) / 255, green: Double(value >> 8 & 255) / 255,
        blue: Double(value & 255) / 255))
  }

  init(_ options: UserDefaults) {
    var glass = Look.glass(options.string(forKey: "variant"), options.string(forKey: "tint"))
    if options.bool(forKey: "interactive") { glass = glass.interactive() }
    let shows = options.object(forKey: "glass") == nil || options.bool(forKey: "glass")
    self.glass = shows ? glass : nil
    label = options.bool(forKey: "label")
    control = options.string(forKey: "control")?.split(separator: ":").map(String.init) ?? []
    spacing = options.object(forKey: "spacing") == nil ? 20 : options.double(forKey: "spacing")
  }
}

/// A slider whose track can be left out, so that only the knob changes the scene.
private struct SystemSlider: UIViewRepresentable {
  let value: Float
  let bare: Bool
  func makeUIView(context: Context) -> UISlider {
    let slider = UISlider()
    slider.value = value
    if bare {
      slider.minimumTrackTintColor = .clear
      slider.maximumTrackTintColor = .clear
    }
    return slider
  }
  func updateUIView(_ view: UISlider, context: Context) {}
}

private struct Control: View {
  let field: [String]
  @State private var on: Bool

  init(_ field: [String]) {
    self.field = field
    _on = State(initialValue: field.last == "1")
  }

  var body: some View {
    switch field[0] {
    case "slider": SystemSlider(value: Float(field[1])!, bare: field.last == "bare")
    case "switch": Toggle("", isOn: $on).labelsHidden()
    case "prominent": Button("Button") {}.buttonStyle(.glassProminent).controlSize(.large)
    default: Button("Button") {}.buttonStyle(.glass).controlSize(.large)
    }
  }
}

/// One item: a shape, or two in one container.
private struct Pane: View {
  let item: Item
  let look: Look
  var gap: CGFloat?

  var body: some View {
    if !look.control.isEmpty {
      Control(look.control).frame(width: item.size.width, height: item.size.height)
    } else if let common = look.glass {
      let own = item.own["variant"] != nil || item.own["tint"] != nil
      let glass = own ? Look.glass(item.own["variant"], item.own["tint"]) : common
      if let gap = gap ?? item.gap {
        GlassEffectContainer(spacing: look.spacing) {
          ZStack {
            piece(glass).offset(x: -(item.size.width + gap) / 2)
            piece(glass).offset(x: (item.size.width + gap) / 2)
          }
        }
      } else {
        piece(glass)
      }
    }
  }

  private func piece(_ glass: Glass) -> some View {
    HStack(spacing: 8) {
      if look.label {
        Text("Label")
        Image(systemName: "heart.fill")
      }
      if let text = item.own["text"]?.split(separator: "/").map(String.init) {
        Text(text[0] == "zh" ? "液态玻璃 设置" : "Liquid Glass")
          .font(.system(size: Double(text[1])!, weight: text[2] == "400" ? .regular : text[2] == "500" ? .medium : .semibold))
      }
    }
    .font(.system(size: 17, weight: .semibold)).foregroundStyle(.primary)
    .frame(width: item.size.width, height: item.size.height)
    .contentShape(item.shape)
    .glassEffect(glass, in: item.shape)
  }
}

private struct Page: View {
  let items: [Item]
  let image: Image
  let look: Look
  @State private var shows = !UserDefaults.standard.bool(forKey: "late")
  var body: some View {
    ZStack(alignment: .topLeading) {
      image.offset(y: -UserDefaults.standard.double(forKey: "scroll"))
      if shows {
        ForEach(items.indices, id: \.self) { index in
          Pane(item: items[index], look: look).offset(x: items[index].origin.x, y: items[index].origin.y)
        }
      }
    }
    .frame(width: 390, height: 844, alignment: .topLeading)
    .task {
      try? await Task.sleep(for: .milliseconds(500))
      shows = true
    }
  }
}

/// A number as 14 squares from the highest bit on, black for 0 and white for 1. A clock counts 1/60 s.
private struct Bits: View {
  let ticks: Int
  var body: some View {
    HStack(spacing: 0) {
      ForEach(0..<14, id: \.self) { bit in
        Rectangle().fill(ticks >> (13 - bit) & 1 == 1 ? Color.white : .black).frame(width: 20, height: 20)
      }
    }
  }
}

/// Pages that change over time. Each frame states its own time, so a recording needs no other clock.
private struct Film: View {
  let name: String
  let items: [Item]
  let image: Image
  let look: Look
  @State private var start = Date()
  @State private var visible = false

  var body: some View {
    ZStack(alignment: .topLeading) {
      // Glass that is built anew for every frame does not answer a touch, so only moving films do that.
      if name == "merge" || name.hasPrefix("levels") || name.hasPrefix("jump") {
        TimelineView(.animation) { context in page(context.date.timeIntervalSince(start)) }
      } else {
        page(0)
      }
      TimelineView(.animation) { context in
        Bits(ticks: Int(context.date.timeIntervalSince(start) * 60)).offset(x: 55, y: 810)
      }
      .allowsHitTesting(false)
    }
    .task {
      guard name == "appear" else { return }
      while !Task.isCancelled {
        try? await Task.sleep(for: .seconds(2))
        withAnimation { visible.toggle() }
      }
    }
  }

  private func page(_ time: Double) -> some View {
    ZStack(alignment: .topLeading) {
      if name.hasPrefix("levels") || name.hasPrefix("jump") {
        Color(.sRGB, white: level(time) / 255)
      } else if name.hasPrefix("scroll") {
        // Only the page moves, so the glass keeps its state from frame to frame.
        TimelineView(.animation) { context in image.offset(y: -scrolled(context.date.timeIntervalSince(start))) }
          .frame(width: 390, height: 844, alignment: .topLeading).clipped()
      } else {
        image
      }
      ForEach(items.indices, id: \.self) { index in
        let item = items[index]
        ZStack {
          if name != "appear" || visible {
            Pane(item: item, look: look, gap: name == "merge" ? gap(time) : nil)
          }
        }
        .frame(width: item.size.width, height: item.size.height)
        .offset(x: item.origin.x, y: item.origin.y)
      }
    }
  }

  /// "levels:LOW:HIGH": 2 s for every fourth level, up and down again.
  private func level(_ time: Double) -> Double {
    let bound = name.split(separator: ":").dropFirst().map { Double(Int($0, radix: 16)!) }
    // "jump:LOW:HIGH": from one to the other every 3 s.
    if name.hasPrefix("jump") { return bound[Int(time / 3) % 2] }
    let count = Int((bound[1] - bound[0]) / 4), step = Int(time / 2) % (2 * count)
    return bound[0] + 4 * Double(step <= count ? step : 2 * count - step)
  }

  /// "scroll:SPEED": points per second, 800 points down and up again.
  private func scrolled(_ time: Double) -> CGFloat {
    let way = (time * Double(name.dropFirst(7))!).truncatingRemainder(dividingBy: 1600)
    return CGFloat(way < 800 ? way : 1600 - way)
  }

  /// From 60 points to 0 in 10 s and back.
  private func gap(_ time: Double) -> CGFloat {
    let phase = (time / 10).truncatingRemainder(dividingBy: 2)
    return 60 * CGFloat(abs(1 - phase))
  }
}

@main struct ReferenceApp: App {
  private let options = UserDefaults.standard
  private let page = UserDefaults.standard.string(forKey: "items").map(Item.parse).map {
    (items: $0, image: picture($0))
  }
  private var look: Look { Look(options) }

  var body: some Scene {
    WindowGroup {
      ZStack(alignment: .topLeading) {
        if let page, let film = options.string(forKey: "film") {
          Film(name: film, items: page.items, image: page.image, look: look)
        } else if let page {
          Page(items: page.items, image: page.image, look: look)
          if options.object(forKey: "mark") != nil {
            Bits(ticks: options.integer(forKey: "mark")).offset(x: 55, y: 810).allowsHitTesting(false)
          }
        } else {
          Scene2D(offset: options.double(forKey: "offset"))
        }
        if let glass = look.glass, page == nil {
          Color.clear.frame(width: 240, height: 56).glassEffect(glass, in: .capsule).offset(x: 75, y: 120)
          Color.clear.frame(width: 240, height: 120).glassEffect(glass, in: .rect(cornerRadius: 24)).offset(x: 75, y: 220)
          Color.clear.frame(width: 56, height: 56).glassEffect(glass, in: .circle).offset(x: 75, y: 390)
        }
      }
      .onAppear { try? settings().write(to: URL.temporaryDirectory.appending(path: "ready")) }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .background(.black)
      .ignoresSafeArea()
      .statusBarHidden()
      .persistentSystemOverlays(.hidden)
      .preferredColorScheme(options.string(forKey: "scheme") == "dark" ? .dark : .light)
    }
  }
}
