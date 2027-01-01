import ImageIO
import SwiftUI
import UIKit

// The system's own controls on a plain page, for films of their motion. MotionTouch.swift touches them.
// Launch arguments: -page controls|menu|popover|alert|sheet|glow|magnet|magnet-alert|bars|touch|touch-sheet|panels|banner,
// -scheme light|dark, -backdrop refraction|grey|wallpaper (page "panels")|NAME of a picture (the page is plain without it), -speed 0.1 (every window ten times slower),
// -slow YES (the animations of UIKit ten times slower, also those that no window speed reaches),
// -hold SECONDS (how long a popover, alert or sheet stays open and closed), -parts YES (also writes down
// where the knob is in every frame: middle x, middle y, width, height, opacity; LAYERS does so for every
// layer that moves, with its own transform; PANELS writes down much more, see Panels.swift).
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
    if UserDefaults.standard.bool(forKey: "slow") { slowSystem() }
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

  /// Turns on "Slow Animations" of the simulator, ten times slower. A menu runs its own springs from the clock
  /// of the screen, so the speed of its window does not reach them. The state lives while this app holds the name.
  private func slowSystem() {
    typealias Register = @convention(c) (UnsafePointer<CChar>, UnsafeMutablePointer<Int32>) -> UInt32
    typealias Set = @convention(c) (Int32, UInt64) -> UInt32
    typealias Post = @convention(c) (UnsafePointer<CChar>) -> UInt32
    typealias Drag = @convention(c) () -> Float
    let all = UnsafeMutableRawPointer(bitPattern: -2)
    guard let register = dlsym(all, "notify_register_check"), let set = dlsym(all, "notify_set_state"),
      let post = dlsym(all, "notify_post")
    else { return Log.add("slow", "no notify") }
    let name = "com.apple.UIKit.SimulatorSlowMotionAnimationState"
    var token: Int32 = 0
    let results = [
      unsafeBitCast(register, to: Register.self)(name, &token),
      unsafeBitCast(set, to: Set.self)(token, 1),
      unsafeBitCast(post, to: Post.self)(name),
    ]
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
      let drag = dlsym(all, "UIAnimationDragCoefficient").map { unsafeBitCast($0, to: Drag.self)() }
      Log.add("slow", "notify \(results) drag \(drag.map { "\($0)" } ?? "unknown")")
    }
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
    if UserDefaults.standard.string(forKey: "parts") == "PANELS" {
      let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
      Trace.frame(scenes.flatMap(\.windows).filter { $0 !== window })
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
      default:
        Controls()
      }
    }
    .padding(.top, 70)
    .task {
      Log.add("page", name)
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

/// The system's glass buttons at fixed places for the set "touch". -items holds "NAME,X,Y,WIDTH,HEIGHT ...": the middle
/// and the size; "system" has a word and finds its size itself. -look regular|clear|blue|red. Glass around a button
/// of another style does not react to the finger, so every shape is a button in the system's own style, with a letter
/// in its middle. "probe-empty" has no word and "probe-faint" an invisible one: they show which label reacts.
private struct Touched: View {
  private let items = (UserDefaults.standard.string(forKey: "items") ?? "").split(separator: " ").map {
    $0.split(separator: ",").map(String.init)
  }
  private let look = UserDefaults.standard.string(forKey: "look") ?? "regular"

  private func button(_ field: [String]) -> some View {
    Button {
      Log.add("activated", field[0])
    } label: {
      // The style adds 20 points on the left and right, and 15 above and below.
      let width = CGFloat(Double(field[3])!) - 40, height = CGFloat(Double(field[4])!) - 30
      switch field[0] {
      case "system": Text("Glass")
      case "probe-empty": Color.clear.frame(width: width, height: height)
      case "probe-faint": Text("A").foregroundStyle(.clear).frame(width: width, height: height)
      default: Text("A").frame(width: width, height: height)
      }
    }
    .buttonBorderShape(.capsule).controlSize(.large)
  }

  @ViewBuilder private func item(_ field: [String]) -> some View {
    let place = CGPoint(x: Double(field[1])!, y: Double(field[2])!)
    switch look {
    case "blue": button(field).buttonStyle(.glassProminent).tint(.blue).position(place)
    case "red": button(field).buttonStyle(.glassProminent).tint(.red).position(place)
    case "clear": button(field).buttonStyle(.glass(.clear)).position(place)
    default: button(field).buttonStyle(.glass).position(place)
    }
  }

  var body: some View {
    ZStack { ForEach(items, id: \.self) { item($0) } }.frame(width: 390, height: 844)
  }
}

/// A sheet that is already open, with a glass button in it.
private struct TouchedSheet: View {
  @State private var open = false
  var body: some View {
    Color.clear.onAppear { open = true }.sheet(isPresented: $open) {
      Button("Glass") { Log.add("activated", "sheet button") }.buttonStyle(.glass).controlSize(.large)
        .presentationDetents([.medium, .large])
    }
  }
}

/// A tab bar and a group of buttons in a toolbar.
private struct Bars: View {
  /// A tab view covers what is behind it, so the picture lies in every tab.
  @ViewBuilder private var ground: some View {
    if let name = UserDefaults.standard.string(forKey: "backdrop") {
      Color.clear.overlay(alignment: .top) { picture(name) }.ignoresSafeArea()
    } else {
      Color.clear
    }
  }

  var body: some View {
    TabView {
      Tab("One", systemImage: "heart.fill") {
        NavigationStack {
          ground.toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
              Button("First", systemImage: "square.and.arrow.up") {}
              Button("Middle", systemImage: "pencil") {}
              Button("Last", systemImage: "trash") {}
            }
          }
        }
      }
      Tab("Two", systemImage: "star.fill") { ground }
      Tab("Three", systemImage: "person.fill") { ground }
    }
  }
}

/// A picture of the bundle, pixel for pixel; refraction.png is the background that every target shares.
func picture(_ name: String) -> Image {
  let file = Bundle.main.url(forResource: name, withExtension: "png")!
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
    // Every start of the app begins a new clock and new numbers for the layers.
    Log.add("start", CommandLine.arguments.dropFirst().joined(separator: " "))
  }

  var body: some Scene {
    WindowGroup {
      ZStack(alignment: .top) {
        switch UserDefaults.standard.string(forKey: "backdrop") {
        case nil, "plain", "wallpaper": Color(.systemBackground)
        case "grey": Color(red: 128 / 255, green: 128 / 255, blue: 128 / 255)
        case let name?: Color.clear.overlay(alignment: .top) { picture(name) }
        }
        Anchor().frame(width: 1, height: 1)
        switch UserDefaults.standard.string(forKey: "page") {
        case "bars": Bars()
        case "touch": Touched()
        case "touch-sheet": TouchedSheet()
        case "panels": Panels()
        case "banner": Banners()
        case let name? where name.hasPrefix("probe-"): ProbeAllRoot(name: name)
        case let name: Page(name: name ?? "controls")
        }
      }
      .ignoresSafeArea()
      .statusBarHidden()
      .persistentSystemOverlays(.hidden)
      .preferredColorScheme(UserDefaults.standard.string(forKey: "scheme") == "dark" ? .dark : .light)
    }
  }
}
