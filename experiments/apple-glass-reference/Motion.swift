import ImageIO
import SwiftUI
import UIKit

// The system's own controls on a plain page, for films of their motion. MotionTouch.swift touches them.
// Launch arguments: -page controls|menu|popover|alert|sheet|more|wheels|detents|glow|magnet|magnet-alert|bars,
// -scheme light|dark, -backdrop refraction (the page is plain without it), -speed 0.1 (every window ten times slower),
// -hold SECONDS (how long a popover, alert or sheet stays open and closed), -parts YES (also writes down
// where the knob is in every frame: middle x, middle y, width, height, opacity; LAYERS does so for every
// layer that moves, with its own transform).
//
// The 20 squares at the top state the time of each frame in milliseconds, highest bit first, black for
// 0. They run in a window of their own, which keeps its speed. Documents/motion.txt has one line per
// touch and per change of state: milliseconds on the same clock, name, value.

@MainActor enum Log {
  static let start = CACurrentMediaTime()
  static let file: FileHandle? = {
    let place = URL.documentsDirectory.appending(path: "motion.txt")
    if !FileManager.default.fileExists(atPath: place.path) {
      FileManager.default.createFile(atPath: place.path, contents: nil)
    }
    let file = try? FileHandle(forWritingTo: place)
    _ = try? file?.seekToEnd()
    return file
  }()

  static func add(_ name: String, _ value: String, at time: CFTimeInterval = CACurrentMediaTime()) {
    let line = String(format: "%.1f", (time - start) * 1000) + "\t\(name)\t\(value)\n"
    try? file?.write(contentsOf: Data(line.utf8))
  }
}

extension UIApplication {
  /// Every touch passes here before any control sees it.
  @objc fileprivate func motionSendEvent(_ event: UIEvent) {
    for touch in event.allTouches ?? [] where touch.phase != .stationary {
      let place = touch.location(in: nil)
      let names: [UITouch.Phase: String] = [.began: "down", .moved: "move", .ended: "up", .cancelled: "cancel"]
      Log.add("touch \(names[touch.phase] ?? "other")", "\(place.x) \(place.y)", at: touch.timestamp)
    }
    motionSendEvent(event)
  }
}

@MainActor private final class Clock: NSObject {
  static let shared = Clock()
  private var window: UIWindow?
  private var squares: [CALayer] = []
  private var link: CADisplayLink?
  private let speed = UserDefaults.standard.object(forKey: "speed") == nil ? 1 : UserDefaults.standard.float(forKey: "speed")

  func start(in scene: UIWindowScene) {
    guard window == nil else { return }
    let clock = UIWindow(windowScene: scene)
    clock.windowLevel = UIWindow.Level(rawValue: 100_000)
    clock.isUserInteractionEnabled = false
    clock.backgroundColor = .clear
    clock.isHidden = false
    window = clock
    squares = (0..<20).map { index in
      let square = CALayer()
      square.frame = CGRect(x: 75 + index * 12, y: 16, width: 12, height: 12)
      clock.layer.addSublayer(square)
      return square
    }
    link = CADisplayLink(target: self, selector: #selector(tick))
    link?.add(to: .main, forMode: .common)
    NotificationCenter.default.addObserver(
      self, selector: #selector(appeared), name: UIWindow.didBecomeVisibleNotification, object: nil)
    slowAll()
  }

  @objc private func appeared(_ note: Notification) {
    if let window = note.object as? UIWindow { slow(window) }
  }

  private func slowAll() {
    for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
      scene.windows.forEach(slow)
    }
  }

  /// Changes the speed without a jump in the time of the layer.
  private func slow(_ other: UIWindow) {
    guard other !== window, other.layer.speed != speed else { return }
    let now = CACurrentMediaTime()
    let local = other.layer.convertTime(now, from: nil)
    other.layer.timeOffset = local
    other.layer.beginTime = now
    other.layer.speed = speed
    Log.add("window", "\(type(of: other)) speed \(speed)")
  }

  private var seen: [String: String] = [:]

  /// Writes a value when it differs from the frame before.
  private func note(_ name: String, _ value: String) {
    if seen[name] != value {
      seen[name] = value
      Log.add(name, value)
    }
  }

  /// Where the moving parts of the controls are on the screen in this frame, and what the slider says.
  private func parts(below view: UIView, of control: String?) {
    var control = control
    if let slider = view as? UISlider {
      control = "slider"
      note("slider state", "\(slider.value) tracking \(slider.isTracking)")
    } else if view is UISwitch {
      control = "switch"
    } else if view is UISegmentedControl {
      control = "segments"
    }
    if let control, let shown = view.layer.presentation(), let root = view.window?.layer.presentation() {
      let box = shown.convert(shown.bounds, to: root)
      if (30...140).contains(box.width), (18...60).contains(box.height) {
        let frame = [box.midX, box.midY, box.width, box.height].map { String(format: "%.3f", $0) }
        note(
          "part \(control) \(type(of: view)) \(ObjectIdentifier(view).hashValue & 0xffffff)",
          (frame + [String(format: "%.3f", shown.opacity)]).joined(separator: " "))
      }
    }
    for child in view.subviews { parts(below: child, of: control) }
  }

  private var numbers: [ObjectIdentifier: Int] = [:]
  private var kept: [CALayer] = []

  /// Every layer once, then each time that its box on the screen or its own transform changes.
  private func layers(below layer: CALayer, in root: CALayer) {
    guard !layer.isHidden else { return }
    let shown = layer.presentation() ?? layer
    let box = shown.convert(shown.bounds, to: root)
    if box.width > 4, box.height > 4, box.width < 390 {
      let number = numbers[ObjectIdentifier(layer)] ?? numbers.count
      if numbers[ObjectIdentifier(layer)] == nil {
        numbers[ObjectIdentifier(layer)] = number
        kept.append(layer)
        let owner = layer.delegate.map { "\(type(of: $0))" } ?? "-"
        Log.add("layer \(number)", "\(type(of: layer)) of \(owner)")
      }
      let turn = shown.affineTransform()
      let values = [box.midX, box.midY, box.width, box.height, turn.a, turn.b, turn.c, turn.d, turn.tx, turn.ty]
      note("at \(number)", values.map { String(format: "%.3f", $0) }.joined(separator: " ") + String(format: " %.3f", shown.opacity))
    }
    for child in layer.sublayers ?? [] { layers(below: child, in: root) }
  }

  @objc private func tick(_ link: CADisplayLink) {
    slowAll()
    if UserDefaults.standard.string(forKey: "parts") == "LAYERS" {
      for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
        for other in scene.windows where other !== window {
          layers(below: other.layer, in: other.layer.presentation() ?? other.layer)
        }
      }
    }
    if UserDefaults.standard.bool(forKey: "parts") {
      for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
        for other in scene.windows where other !== window { parts(below: other, of: nil) }
      }
    }
    let time = Int((link.targetTimestamp - Log.start) * 1000)
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    for (index, square) in squares.enumerated() {
      square.backgroundColor = UIColor(white: CGFloat(time >> (19 - index) & 1), alpha: 1).cgColor
    }
    CATransaction.commit()
  }
}

/// Tells the clock about the scene of the page.
private struct Anchor: UIViewRepresentable {
  final class View: UIView {
    override func didMoveToWindow() {
      super.didMoveToWindow()
      if let scene = window?.windowScene { Clock.shared.start(in: scene) }
    }
  }
  func makeUIView(context: Context) -> View { View() }
  func updateUIView(_ view: View, context: Context) {}
}

private struct Controls: View {
  var buttons = true
  @State private var on = true
  @State private var off = false
  @State private var value = 0.5
  @State private var choice = 0

  var body: some View {
    HStack(spacing: 24) {
      Toggle("", isOn: $on).labelsHidden()
      Toggle("", isOn: $off).labelsHidden()
    }
    .onChange(of: on) { Log.add("switch 0", "\(on)") }
    .onChange(of: off) { Log.add("switch 1", "\(off)") }
    Slider(value: $value).frame(width: 300).onChange(of: value) { Log.add("slider", "\(value)") }
    Picker("", selection: $choice) {
      Text("One").tag(0)
      Text("Two").tag(1)
      Text("Three").tag(2)
    }
    .pickerStyle(.segmented).frame(width: 300).onChange(of: choice) { Log.add("segments", "\(choice)") }
    if buttons {
      HStack(spacing: 16) {
        Button("Button") { Log.add("button", "glass") }.buttonStyle(.glass)
        Button("Button") { Log.add("button", "prominent") }.buttonStyle(.glassProminent)
      }
      .controlSize(.large)
    }
  }
}

/// Controls that may ask for haptics, beside those of the first page.
private struct More: View {
  let wheels: Bool
  @State private var step = 0.5
  @State private var count = 0
  @State private var wheel = 5
  @State private var date = Date(timeIntervalSince1970: 1_700_000_000)

  var body: some View {
    if wheels {
      Picker("", selection: $wheel) { ForEach(0..<20) { Text("Row \($0)").tag($0) } }
        .pickerStyle(.wheel).frame(width: 300, height: 200).onChange(of: wheel) { Log.add("wheel", "\(wheel)") }
      DatePicker("", selection: $date).datePickerStyle(.wheel).labelsHidden()
        .onChange(of: date) { Log.add("date", "\(date)") }
    } else {
      Slider(value: $step, in: 0...1, step: 0.1).frame(width: 300)
        .onChange(of: step) { Log.add("step slider", "\(step)") }
      Stepper("", value: $count, in: 0...3).labelsHidden().onChange(of: count) { Log.add("stepper", "\(count)") }
      Text("Hold me").padding(20).background(.gray.opacity(0.2)).contextMenu {
        Button("First") { Log.add("context", "First") }
        Button("Second") { Log.add("context", "Second") }
      }
      Text("Long press").padding(20).background(.gray.opacity(0.2)).onLongPressGesture { Log.add("long press", "done") }
    }
  }
}

private struct Page: View {
  let name: String
  @State private var open = false
  private let hold = max(UserDefaults.standard.double(forKey: "hold"), 2)

  var body: some View {
    VStack(spacing: 26) {
      switch name {
      case "menu":
        Menu("Menu") {
          Button("One") { Log.add("menu", "One") }
          Button("Two", systemImage: "heart.fill") { Log.add("menu", "Two") }
          Button("Three", role: .destructive) { Log.add("menu", "Three") }
        }
        .buttonStyle(.glass).controlSize(.large)
      case "popover":
        Button("Button") {}.popover(isPresented: $open) {
          Text("Popover").padding(24).presentationCompactAdaptation(.popover)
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
          Text("Sheet").presentationDetents([.medium])
        }
      case "detents":
        Button("Open") { open = true }.sheet(isPresented: $open) {
          Text("Sheet").presentationDetents([.medium, .large]).presentationDragIndicator(.visible)
        }
      case "glow":
        // One button is pressed; the others are 8 and 24 points away, beside and below it.
        VStack(alignment: .leading, spacing: 0) {
          HStack(spacing: 0) {
            Button("Pressed") {}
            Button("8") {}.padding(.leading, 8)
            Button("24") {}.padding(.leading, 24)
          }
          Button("Below") {}.padding(.top, 8)
          Button("Lower") {}.padding(.top, 24)
          HStack(spacing: 0) {
            Button("Blue") {}
            Button("Next") {}.padding(.leading, 8)
          }
          .buttonStyle(.glassProminent).padding(.top, 60)
          Button {} label: { Text("Wide").frame(width: 200) }.padding(.top, 60)
        }
        .buttonStyle(.glass).controlSize(.large)
      case "magnet":
        HStack(spacing: 16) {
          Button("Blue") {}.buttonStyle(.glassProminent)
          Button("Glass") {}.buttonStyle(.glass)
          Button {} label: { Image(systemName: "heart.fill") }
            .buttonStyle(.glass).buttonBorderShape(.circle).accessibilityLabel("Icon")
        }
        .controlSize(.large).padding(.top, 110)
        Button {} label: { Text("Wide").frame(width: 200) }.buttonStyle(.glass).controlSize(.large)
        Controls(buttons: false)
      case "magnet-alert":
        Button("Open") { open = true }.padding(.top, 60).alert("Title", isPresented: $open) {
          Button("Cancel", role: .cancel) {}
          Button("Continue") {}
        } message: {
          Text("Message")
        }
      case "more": More(wheels: false)
      case "wheels": More(wheels: true)
      default:
        Controls()
      }
    }
    .padding(.top, 70)
    .task {
      Log.add("page", name)
      if UserDefaults.standard.bool(forKey: "haptics") {
        Haptics.watch()
        Haptics.control()
      }
      guard ["popover", "alert", "sheet"].contains(name) else { return }
      for _ in 0..<2 {
        for next in [true, false] {
          try? await Task.sleep(for: .seconds(hold))
          Log.add(name, next ? "open" : "close")
          open = next
        }
      }
    }
  }
}

/// A tab bar and a group of buttons in a toolbar.
private struct Bars: View {
  var body: some View {
    TabView {
      Tab("One", systemImage: "heart.fill") {
        NavigationStack {
          Color.clear.toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
              Button("First", systemImage: "square.and.arrow.up") {}
              Button("Middle", systemImage: "pencil") {}
              Button("Last", systemImage: "trash") {}
            }
          }
        }
      }
      Tab("Two", systemImage: "star.fill") { Color.clear }
      Tab("Three", systemImage: "person.fill") { Color.clear }
    }
  }
}

/// refraction.png, the background that every target shares, pixel for pixel.
private func refraction() -> Image {
  let file = Bundle.main.url(forResource: "refraction", withExtension: "png")!
  let source = CGImageSourceCreateWithURL(file as CFURL, nil)!
  return Image(decorative: CGImageSourceCreateImageAtIndex(source, 0, nil)!, scale: 3)
}

@main struct MotionApp: App {
  init() {
    if let old = class_getInstanceMethod(UIApplication.self, #selector(UIApplication.sendEvent(_:))),
      let new = class_getInstanceMethod(UIApplication.self, #selector(UIApplication.motionSendEvent(_:)))
    {
      method_exchangeImplementations(old, new)
    }
  }

  var body: some Scene {
    WindowGroup {
      ZStack(alignment: .top) {
        if UserDefaults.standard.string(forKey: "backdrop") == "refraction" {
          refraction()
        } else {
          Color(.systemBackground)
        }
        Anchor().frame(width: 1, height: 1)
        if UserDefaults.standard.string(forKey: "page") == "bars" {
          Bars()
        } else {
          Page(name: UserDefaults.standard.string(forKey: "page") ?? "controls")
        }
      }
      .ignoresSafeArea()
      .statusBarHidden()
      .persistentSystemOverlays(.hidden)
      .preferredColorScheme(UserDefaults.standard.string(forKey: "scheme") == "dark" ? .dark : .light)
    }
  }
}
