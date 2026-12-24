import ImageIO
import SwiftUI
import UIKit

// Shows more of the system's own controls at rest and writes down the view tree of every page.
// Launch arguments: -page fields|form|disclosure|progress|date|calendar|toolbar|search|tabs|menu|feed -scheme light|dark
// -backdrop plain|demo|refraction, or any picture of the bundle.
// "feed" scrolls the picture under a navigation bar and a tab bar: -scroll POINTS, or -speed POINTS_PER_SECOND.

private func rounded(_ value: CGFloat) -> Double { (Double(value) * 100).rounded() / 100 }

private func hex(_ color: UIColor, _ traits: UITraitCollection) -> String {
  var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
  guard color.resolvedColor(with: traits).getRed(&r, green: &g, blue: &b, alpha: &a) else { return "\(color)" }
  let level = { (value: CGFloat) in Int((min(max(value, 0), 1) * 255).rounded()) }
  return String(format: "#%02x%02x%02x %.3f", level(r), level(g), level(b), Double(a))
}

/// One line of JSON per view: class, depth in the tree, frame on the screen, and what it says about its look.
@MainActor private func writeTree() {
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

/// The scene behind the demos of the website, without its slow drift.
private struct Scenery: View {
  let dark: Bool

  private func color(_ hex: Int, _ alpha: Double = 1) -> Color {
    Color(
      .sRGB, red: Double(hex >> 16) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255,
      opacity: alpha)
  }

  var body: some View {
    let sky: [Int] = dark ? [0x182c42, 0x28394e, 0x3b3049] : [0xdbeaf5, 0xe4e7f3, 0xf1dce4]
    let upper: [Int] = dark ? [0x3a5366, 0x29495a, 0x253b4e] : [0xc8dce9, 0xbfd8de, 0xb1cdd9]
    let lower: [Int] = dark ? [0x283c50, 0x1d3044, 0x172b3f] : [0xb5cbdc, 0xa9c5d4, 0x98b7cd]
    Canvas { context, size in
      let w = size.width, h = size.height, all = Path(CGRect(origin: .zero, size: size))
      let stops: [Gradient.Stop] = [
        .init(color: color(sky[0]), location: 0), .init(color: color(sky[1]), location: 0.52),
        .init(color: color(sky[2]), location: 1),
      ]
      context.fill(
        all, with: .linearGradient(Gradient(stops: stops), startPoint: .zero, endPoint: CGPoint(x: w, y: h)))
      let glow = Gradient(colors: [color(0xffffff, dark ? 0.047 : 0.702), color(0xffffff, 0)])
      context.fill(
        all,
        with: .radialGradient(
          glow, center: CGPoint(x: w * 0.22, y: h * 0.08), startRadius: 0, endRadius: max(w * 0.7, h)))
      for index in 0..<3 {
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
            Gradient(colors: [color(upper[index]), color(lower[index])]), startPoint: CGPoint(x: 0, y: y),
            endPoint: CGPoint(x: 0, y: h)))
      }
    }
    .ignoresSafeArea()
  }
}

/// Opens its menu without a touch.
private struct MenuButton: UIViewRepresentable {
  func makeUIView(context: Context) -> UIButton {
    var setup = UIButton.Configuration.glass()
    setup.title = "Menu"
    let button = UIButton(configuration: setup)
    let more = UIMenu(title: "More", children: [UIAction(title: "Four") { _ in }, UIAction(title: "Five") { _ in }])
    let group = UIMenu(
      options: .displayInline,
      children: [
        UIAction(title: "Rename", image: UIImage(systemName: "pencil")) { _ in },
        UIAction(title: "Delete", image: UIImage(systemName: "trash"), attributes: .destructive) { _ in },
      ])
    button.menu = UIMenu(children: [
      UIAction(title: "One", state: .on) { _ in }, UIAction(title: "Two") { _ in },
      UIAction(title: "Three", attributes: .disabled) { _ in }, more, group,
    ])
    button.showsMenuAsPrimaryAction = true
    if UserDefaults.standard.bool(forKey: "open") {
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { button.performPrimaryAction() }
    }
    return button
  }
  func updateUIView(_ view: UIButton, context: Context) {}
}

private struct Dots: UIViewRepresentable {
  func makeUIView(context: Context) -> UIPageControl {
    let dots = UIPageControl()
    dots.numberOfPages = 5
    dots.currentPage = 1
    dots.pageIndicatorTintColor = .tertiaryLabel
    dots.currentPageIndicatorTintColor = .label
    return dots
  }
  func updateUIView(_ view: UIPageControl, context: Context) {}
}

/// The picture as the content of a scroll view. With a speed it runs down and up again and states its time.
private struct Feed: View {
  let picture: Image
  @State private var position = ScrollPosition(edge: .top)
  @State private var start = Date()
  private let speed = UserDefaults.standard.double(forKey: "speed")

  var body: some View {
    ScrollView { picture }
      .scrollPosition($position)
      .overlay {
        if speed > 0 {
          TimelineView(.animation) { context in Bits(ticks: Int(context.date.timeIntervalSince(start) * 60)) }
        }
      }
      .task {
        try? await Task.sleep(for: .seconds(1))
        position.scrollTo(y: UserDefaults.standard.double(forKey: "scroll"))
        guard speed > 0 else { return }
        start = Date()
        while !Task.isCancelled {
          let way = (Date().timeIntervalSince(start) * speed).truncatingRemainder(dividingBy: 1600)
          position.scrollTo(y: way < 800 ? way : 1600 - way)
          try? await Task.sleep(for: .milliseconds(8))
        }
      }
  }
}

private struct Page: View {
  let name: String
  @State private var empty = ""
  @State private var text = "Text"
  @State private var number = 3
  @State private var on = true
  @State private var open = true
  @State private var closed = false
  @State private var choice = 1
  @State private var date = Date(timeIntervalSince1970: 1_768_478_400)

  var body: some View {
    switch name {
    case "fields": fields
    case "form": form
    case "disclosure":
      VStack(spacing: 20) {
        DisclosureGroup("Closed", isExpanded: $closed) { Text("Content") }
        DisclosureGroup("Open", isExpanded: $open) { Text("Content") }
      }
      .padding(.horizontal, 24)
    case "progress": progress
    case "date":
      DatePicker("Date", selection: $date).datePickerStyle(.compact).padding(.horizontal, 24)
    case "calendar":
      DatePicker("Date", selection: $date).datePickerStyle(.graphical).padding(.horizontal, 24)
    case "toolbar":
      NavigationStack {
        Color.clear.navigationTitle("Title").navigationBarTitleDisplayMode(.inline).toolbar {
          ToolbarItem(placement: .topBarLeading) { Button("Edit") {} }
          ToolbarItemGroup(placement: .topBarTrailing) {
            Button("Share", systemImage: "square.and.arrow.up") {}
            Button("Add", systemImage: "plus") {}
          }
          ToolbarItemGroup(placement: .bottomBar) {
            Button("Back", systemImage: "chevron.left") {}
            Button("Forward", systemImage: "chevron.right") {}
            Spacer()
            Button("Done") {}
          }
        }
        .containerBackground(.clear, for: .navigation)
      }
    case "search":
      NavigationStack {
        Color.clear.navigationTitle("Title")
          .searchable(text: $empty, placement: .navigationBarDrawer(displayMode: .always))
          .containerBackground(.clear, for: .navigation)
      }
    case "tabs":
      TabView(selection: $choice) {
        Tab("One", systemImage: "heart.fill", value: 1) { Color.clear }
        Tab("Two", systemImage: "star.fill", value: 2) { Color.clear }
        Tab("Three", systemImage: "gearshape.fill", value: 3) { Color.clear }
        Tab(value: 4, role: .search) { Color.clear }
      }
    case "feed":
      TabView(selection: $choice) {
        Tab("One", systemImage: "heart.fill", value: 1) {
          NavigationStack {
            Feed(picture: stored(UserDefaults.standard.string(forKey: "backdrop")!)!)
              .navigationTitle("Title").navigationBarTitleDisplayMode(.inline).toolbar {
                ToolbarItem(placement: .topBarLeading) { Button("Edit") {} }
                ToolbarItem(placement: .topBarTrailing) { Button("Add", systemImage: "plus") {} }
              }
          }
        }
        Tab("Two", systemImage: "star.fill", value: 2) { Color.clear }
        Tab("Three", systemImage: "gearshape.fill", value: 3) { Color.clear }
        Tab(value: 4, role: .search) { Color.clear }
      }
    default:
      MenuButton().fixedSize().padding(.top, 20)
    }
  }

  private var fields: some View {
    VStack(spacing: 20) {
      TextField("Placeholder", text: $empty).textFieldStyle(.roundedBorder)
      TextField("Placeholder", text: $text).textFieldStyle(.roundedBorder)
      TextField("Placeholder", text: $text).textFieldStyle(.roundedBorder).disabled(true)
      SecureField("Password", text: $text).textFieldStyle(.roundedBorder)
      TextField("Plain", text: $empty).textFieldStyle(.plain)
      TextEditor(text: $text).frame(height: 100)
      Stepper("Stepper \(number)", value: $number)
      Stepper("", value: $number, in: 3...9).labelsHidden()
    }
    .padding(.horizontal, 24)
  }

  private var form: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Placeholder", text: $empty)
          SecureField("Password", text: $text)
          Toggle("Toggle", isOn: $on)
          Stepper("Stepper", value: $number)
        } header: {
          Text("Header")
        } footer: {
          Text("Footer")
        }
        Section("Second") {
          NavigationLink("Link") { Text("Page") }
          LabeledContent("Label", value: "Value")
          Picker("Picker", selection: $choice) {
            Text("One").tag(1)
            Text("Two").tag(2)
          }
          DisclosureGroup("Closed", isExpanded: $closed) { Text("Content") }
          DisclosureGroup("Open", isExpanded: $open) { Text("Content") }
          Button("Button") {}
          Button("Delete", role: .destructive) {}
        }
      }
      .scrollContentBackground(UserDefaults.standard.string(forKey: "backdrop") == "plain" ? .automatic : .hidden)
      .containerBackground(.clear, for: .navigation)
    }
  }

  private var progress: some View {
    VStack(spacing: 24) {
      ProgressView(value: 0.4)
      ProgressView("Label", value: 0.4)
      HStack(spacing: 40) {
        ProgressView()
        ProgressView().controlSize(.large)
      }
      Gauge(value: 0.4) { Text("Gauge") } currentValueLabel: { Text("40") }.gaugeStyle(.linearCapacity)
      Gauge(value: 0.4) { Text("Gauge") } currentValueLabel: { Text("40") }.gaugeStyle(.accessoryLinear)
      HStack(spacing: 40) {
        Gauge(value: 0.4) { Text("G") } currentValueLabel: { Text("40") }.gaugeStyle(.accessoryCircular)
        Gauge(value: 0.4) { Text("G") } currentValueLabel: { Text("40") }.gaugeStyle(.accessoryCircularCapacity)
      }
      Dots().fixedSize()
    }
    .padding(.horizontal, 24)
  }
}

@main struct StillsApp: App {
  private let options = UserDefaults.standard

  var body: some Scene {
    WindowGroup {
      let dark = options.string(forKey: "scheme") == "dark"
      ZStack(alignment: .top) {
        if options.string(forKey: "backdrop") == "demo" {
          Scenery(dark: dark)
        } else if let picture = stored(options.string(forKey: "backdrop") ?? "plain") {
          // An overlay, because a picture higher than the screen would stretch the page and move its bars away.
          Color.clear.overlay(alignment: .topLeading) { picture }.ignoresSafeArea()
        } else {
          Color(.systemBackground).ignoresSafeArea()
        }
        Page(name: options.string(forKey: "page") ?? "menu")
      }
      .onAppear {
        announce()
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { writeTree() }
      }
      .statusBarHidden()
      .persistentSystemOverlays(.hidden)
      .preferredColorScheme(dark ? .dark : .light)
    }
  }
}
