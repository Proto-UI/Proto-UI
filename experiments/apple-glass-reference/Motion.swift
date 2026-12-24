import SwiftUI
import UIKit

// The system's own controls on a plain page, for films of their motion. MotionTouch.swift touches them.
// Launch arguments: -page controls|menu|popover|alert|sheet, -speed 0.1 (every window ten times slower),
// -hold SECONDS (how long a popover, alert or sheet stays open and closed).
//
// The 20 squares at the top state the time of each frame in milliseconds, highest bit first, black for
// 0. They run in a window of their own, which keeps its speed. Documents/motion.txt has one line per
// touch and per change of state: milliseconds on the same clock, name, value.

@MainActor private enum Log {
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

  @objc private func tick(_ link: CADisplayLink) {
    slowAll()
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
    HStack(spacing: 16) {
      Button("Button") { Log.add("button", "glass") }.buttonStyle(.glass)
      Button("Button") { Log.add("button", "prominent") }.buttonStyle(.glassProminent)
    }
    .controlSize(.large)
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
        Color(.systemBackground)
        Anchor().frame(width: 1, height: 1)
        Page(name: UserDefaults.standard.string(forKey: "page") ?? "controls")
      }
      .ignoresSafeArea()
      .statusBarHidden()
      .persistentSystemOverlays(.hidden)
      .preferredColorScheme(.light)
    }
  }
}
