import SwiftUI

// Draws the system's own Liquid Glass over a scene that any renderer can repeat.
// Launch arguments pick the frame: -variant regular|clear -offset <points> -scheme light|dark -glass 0|1
// With -items "scene,width,height,radius ..." the page holds one shape per item; see README.md.
// -tint, -label, -interactive and -spacing change the glass, and -film moves something over time.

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
  let top: CGFloat

  static func parse(_ text: String) -> [Item] {
    var top: CGFloat = 0
    return text.split(separator: " ").map { entry -> Item in
      let field = entry.split(separator: ",").map(String.init)
      let number = field[1...3].map { CGFloat(Double($0)!) }
      defer { top += number[1] + 60 }
      return Item(
        scene: field[0], size: CGSize(width: number[0], height: number[1]), radius: number[2],
        circular: field.contains("circular"),
        gap: field.first { $0.hasPrefix("gap=") }.map { CGFloat(Double($0.dropFirst(4))!) }, top: top)
    }
  }

  var origin: CGPoint { CGPoint(x: (390 - size.width) / 2, y: top + 30) }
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
    default:
      let all = color(scene)
      return { _, _ in all }
    }
  }
}

/// Draws the bands pixel by pixel. A level between two bytes becomes a fixed pattern of both.
private func picture(_ items: [Item]) -> Image {
  let width = 1170, height = 2532
  var bytes = [UInt8](repeating: 255, count: width * height * 4)
  let bands = items.map { (item: $0, levels: $0.levels()) }
  for row in 0..<height {
    let y = (Double(row) + 0.5) / 3
    let (item, levels) = bands.last { Double($0.item.top) <= y }!
    let v = y - Double(item.origin.y + item.size.height / 2)
    for column in 0..<width {
      let color = levels((Double(column) + 0.5) / 3 - 195, v)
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

  init(_ options: UserDefaults) {
    var glass: Glass = options.string(forKey: "variant") == "clear" ? .clear : .regular
    if let hex = options.string(forKey: "tint") {
      let value = Int(hex, radix: 16)!
      glass = glass.tint(
        Color(
          .sRGB, red: Double(value >> 16) / 255, green: Double(value >> 8 & 255) / 255,
          blue: Double(value & 255) / 255))
    }
    if options.bool(forKey: "interactive") { glass = glass.interactive() }
    let shows = options.object(forKey: "glass") == nil || options.bool(forKey: "glass")
    self.glass = shows ? glass : nil
    label = options.bool(forKey: "label")
    spacing = options.object(forKey: "spacing") == nil ? 20 : options.double(forKey: "spacing")
  }
}

/// One item: a shape, or two in one container.
private struct Pane: View {
  let item: Item
  let look: Look
  var gap: CGFloat?

  var body: some View {
    if let glass = look.glass {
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
  var body: some View {
    ZStack(alignment: .topLeading) {
      image
      ForEach(items.indices, id: \.self) { index in
        Pane(item: items[index], look: look).offset(x: items[index].origin.x, y: items[index].origin.y)
      }
    }
  }
}

/// The time since the start in steps of 1/60 s, as 14 squares from the highest bit on, black for 0 and white for 1.
private struct Clock: View {
  let seconds: Double
  var body: some View {
    let ticks = Int(seconds * 60)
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
      if name == "merge" || name.hasPrefix("levels") {
        TimelineView(.animation) { context in page(context.date.timeIntervalSince(start)) }
      } else {
        page(0)
      }
      TimelineView(.animation) { context in
        Clock(seconds: context.date.timeIntervalSince(start)).offset(x: 55, y: 810)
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
      if name.hasPrefix("levels") { Color(.sRGB, white: level(time) / 255) } else { image }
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
    let count = Int((bound[1] - bound[0]) / 4), step = Int(time / 2) % (2 * count)
    return bound[0] + 4 * Double(step <= count ? step : 2 * count - step)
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
        } else {
          Scene2D(offset: options.double(forKey: "offset"))
        }
        if let glass = look.glass, page == nil {
          Color.clear.frame(width: 240, height: 56).glassEffect(glass, in: .capsule).offset(x: 75, y: 120)
          Color.clear.frame(width: 240, height: 120).glassEffect(glass, in: .rect(cornerRadius: 24)).offset(x: 75, y: 220)
          Color.clear.frame(width: 56, height: 56).glassEffect(glass, in: .circle).offset(x: 75, y: 390)
        }
      }
      .onAppear { try? Data().write(to: URL.temporaryDirectory.appending(path: "ready")) }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .background(.black)
      .ignoresSafeArea()
      .statusBarHidden()
      .persistentSystemOverlays(.hidden)
      .preferredColorScheme(options.string(forKey: "scheme") == "dark" ? .dark : .light)
    }
  }
}
