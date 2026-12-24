import SwiftUI

// Draws the system's own Liquid Glass over a scene that any renderer can repeat.
// Launch arguments pick the frame: -variant regular|clear -offset <points> -scheme light|dark -glass 0|1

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

@main struct ReferenceApp: App {
  private let options = UserDefaults.standard
  private var glass: Glass { options.string(forKey: "variant") == "clear" ? .clear : .regular }
  private var shows: Bool { options.object(forKey: "glass") == nil || options.bool(forKey: "glass") }

  var body: some Scene {
    WindowGroup {
      ZStack(alignment: .topLeading) {
        Scene2D(offset: options.double(forKey: "offset"))
        if shows {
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
