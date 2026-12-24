import SwiftUI

// Draws the system's own Liquid Glass over a scene that any renderer can repeat.
// Launch arguments pick the frame: -variant regular|clear -offset <points> -scheme light|dark -glass 0|1
// With -items "scene,width,height,radius ..." the page holds one shape per item; see README.md.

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
  let top: CGFloat

  static func parse(_ text: String) -> [Item] {
    var top: CGFloat = 0
    return text.split(separator: " ").map { entry -> Item in
      let field = entry.split(separator: ",").map(String.init)
      let number = field[1...3].map { CGFloat(Double($0)!) }
      defer { top += number[1] + 60 }
      return Item(
        scene: field[0], size: CGSize(width: number[0], height: number[1]), radius: number[2],
        circular: field.count > 4, top: top)
    }
  }

  var origin: CGPoint { CGPoint(x: (390 - size.width) / 2, y: top + 30) }
  var shape: AnyShape {
    if radius * 2 == size.height {
      return size.width == size.height ? AnyShape(Circle()) : AnyShape(Capsule())
    }
    return AnyShape(RoundedRectangle(cornerRadius: radius, style: circular ? .circular : .continuous))
  }

  /// The scene as sRGB levels from 0 to 255 before rounding, by the distance from the centre.
  func levels() -> (Double, Double) -> SIMD3<Double> {
    let width = Double(size.width), height = Double(size.height)
    func gray(_ level: Double) -> SIMD3<Double> { SIMD3(repeating: level) }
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
    default:
      let value = Int(scene, radix: 16)!
      let color = SIMD3(Double(value >> 16), Double(value >> 8 & 255), Double(value & 255))
      return { _, _ in color }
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

private struct Page: View {
  let items: [Item]
  let image: Image
  let glass: Glass?
  var body: some View {
    ZStack(alignment: .topLeading) {
      image
      if let glass {
        ForEach(items.indices, id: \.self) { index in
          let item = items[index]
          Color.clear.frame(width: item.size.width, height: item.size.height)
            .glassEffect(glass, in: item.shape).offset(x: item.origin.x, y: item.origin.y)
        }
      }
    }
  }
}

@main struct ReferenceApp: App {
  private let options = UserDefaults.standard
  private let page = UserDefaults.standard.string(forKey: "items").map(Item.parse).map {
    (items: $0, image: picture($0))
  }
  private var glass: Glass { options.string(forKey: "variant") == "clear" ? .clear : .regular }
  private var shows: Bool { options.object(forKey: "glass") == nil || options.bool(forKey: "glass") }

  var body: some Scene {
    WindowGroup {
      ZStack(alignment: .topLeading) {
        if let page {
          Page(items: page.items, image: page.image, glass: shows ? glass : nil)
        } else {
          Scene2D(offset: options.double(forKey: "offset"))
        }
        if shows && page == nil {
          Color.clear.frame(width: 240, height: 56).glassEffect(glass, in: .capsule).offset(x: 75, y: 120)
          Color.clear.frame(width: 240, height: 120).glassEffect(glass, in: .rect(cornerRadius: 24)).offset(x: 75, y: 220)
          Color.clear.frame(width: 56, height: 56).glassEffect(glass, in: .circle).offset(x: 75, y: 390)
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .background(.black)
      .ignoresSafeArea()
      .statusBarHidden()
      .persistentSystemOverlays(.hidden)
      .preferredColorScheme(options.string(forKey: "scheme") == "dark" ? .dark : .light)
    }
  }
}
