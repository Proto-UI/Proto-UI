import SwiftUI

/// The wallpaper of the website's previews, 1280 x 800, covering its box: one scale for both axes, centred.
/// Same numbers as apps/www/src/components/PrototypePreviewer/preview-wallpaper.ts.
struct Wallpaper: View {
  let dark: Bool

  private static let light: [([Int], [CGFloat])] = [
    ([0x8fc2ff, 0x5b8dff], [0, 250, 300, 60, 700, 420, 1280, 130]),
    ([0xffc89a, 0xff8f7d], [0, 390, 340, 210, 760, 560, 1280, 300]),
    ([0xb79bff, 0x7f7bf5], [0, 510, 380, 360, 760, 690, 1280, 430]),
    ([0x6fdccf, 0x2fa9c9], [0, 650, 360, 520, 820, 800, 1280, 590]),
  ]
  private static let night: [([Int], [CGFloat])] = [
    ([0x1f4d8f, 0x15326b], [0, 250, 300, 60, 700, 420, 1280, 130]),
    ([0x8a4a3c, 0x6c2f45], [0, 390, 340, 210, 760, 560, 1280, 300]),
    ([0x4a3b91, 0x2f2a6b], [0, 510, 380, 360, 760, 690, 1280, 430]),
    ([0x1d6b6f, 0x0f4058], [0, 650, 360, 520, 820, 800, 1280, 590]),
  ]

  private func color(_ hex: Int) -> Color {
    Color(.sRGB, red: Double(hex >> 16) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255)
  }

  var body: some View {
    let sky = dark ? [0x101a30, 0x251a38] : [0xe4f0ff, 0xffe9dc]
    let ribbons = dark ? Wallpaper.night : Wallpaper.light
    Canvas { context, size in
      let width: CGFloat = 1280, height: CGFloat = 800
      let scale = max(size.width / width, size.height / height)
      context.translateBy(x: (size.width - width * scale) / 2, y: (size.height - height * scale) / 2)
      context.scaleBy(x: scale, y: scale)
      context.fill(
        Path(CGRect(x: 0, y: 0, width: width, height: height)),
        with: .linearGradient(
          Gradient(colors: sky.map(color)), startPoint: .zero, endPoint: CGPoint(x: width, y: height)))
      for (colors, p) in ribbons {
        var path = Path()
        path.move(to: CGPoint(x: p[0], y: p[1]))
        path.addCurve(
          to: CGPoint(x: p[6], y: p[7]), control1: CGPoint(x: p[2], y: p[3]), control2: CGPoint(x: p[4], y: p[5]))
        path.addLine(to: CGPoint(x: width, y: height))
        path.addLine(to: CGPoint(x: 0, y: height))
        path.closeSubpath()
        context.fill(
          path,
          with: .linearGradient(
            Gradient(colors: colors.map(color)), startPoint: .zero, endPoint: CGPoint(x: width, y: 260)))
      }
    }
    .ignoresSafeArea()
  }
}
