import ObjectiveC
import SwiftUI
import UIKit
import UserNotifications

// The system's own panels, for films of how they open and close. PanelsTouch.swift touches them.
// Launch arguments of Motion.swift: -page panels -panel popover|popover-arrow|menu|picker-form|picker-button|alert|sheet
// or sheets (medium and large, with a second one on top; -second medium|large) or banner (a notification)
// -parts PANELS -backdrop wallpaper (without it the picture "refraction").

/// Writes down every layer of every window when something about it changes, and every animation that runs on it.
///
/// layer N     class, owner, name, number of its parent
/// at N        middle x, middle y, width, height on the screen; scale x, scale y, shift x, shift y of its own
///             transform; width and height of its bounds; corner radius; opacity
/// more N      filters and the numbers of a glass layer
/// anim N KEY  the animation, with the constants of its spring or curve
@MainActor enum Trace {
  private static var numbers: [ObjectIdentifier: Int] = [:]
  /// Without this a new layer could get the address, and so the number, of a layer that is gone.
  private static var kept: [CALayer] = []
  private static var seen: [String: String] = [:]
  private static var told: Set<String> = []
  private static var names: [String: [String]] = [:]
  private static var lines = ""
  private static var time = 0.0

  static func frame(_ windows: [UIWindow]) {
    time = (CACurrentMediaTime() - Log.start) * 1000
    lines = ""
    for window in windows {
      visit(window.layer, in: window.layer.presentation() ?? window.layer, parent: -1)
    }
    try? Log.file?.write(contentsOf: Data(lines.utf8))
  }

  private static func add(_ name: String, _ value: String) {
    lines += String(format: "%.1f", time) + "\t\(name)\t\(value)\n"
  }

  private static func note(_ name: String, _ value: String) {
    if seen[name] != value {
      seen[name] = value
      add(name, value)
    }
  }

  private static func text(_ values: [CGFloat]) -> String {
    values.map { String(format: "%.3f", $0) }.joined(separator: " ")
  }

  private static func visit(_ layer: CALayer, in root: CALayer, parent: Int) {
    let id = ObjectIdentifier(layer)
    let number = numbers[id] ?? numbers.count
    if numbers[id] == nil {
      numbers[id] = number
      kept.append(layer)
      let owner = layer.delegate.map { "\(type(of: $0))" } ?? "-"
      add("layer \(number)", "\(type(of: layer))\t\(owner)\t\(layer.name ?? "-")\t\(parent)")
    }
    guard !layer.isHidden else { return note("at \(number)", "hidden") }
    let shown = layer.presentation() ?? layer
    let box = shown.convert(shown.bounds, to: root), turn = shown.transform
    note(
      "at \(number)",
      text([
        box.midX, box.midY, box.width, box.height, turn.m11, turn.m22, turn.m41, turn.m42,
        shown.bounds.width, shown.bounds.height, shown.cornerRadius, CGFloat(shown.opacity),
      ]))
    let more = filters(layer, shown) + glass(shown)
    if !more.isEmpty || seen["more \(number)"] != nil { note("more \(number)", more.joined(separator: " ")) }
    for key in layer.animationKeys() ?? [] {
      guard let animation = layer.animation(forKey: key) else { continue }
      let words = describe(animation)
      if told.insert("\(number) \(key) \(words)").inserted { add("anim \(number) \(key)", words) }
    }
    for child in layer.sublayers ?? [] { visit(child, in: root, parent: number) }
  }

  /// NAME.KEY=NUMBER for every number that a filter of the layer has.
  private static func filters(_ layer: CALayer, _ shown: CALayer) -> [String] {
    var words: [String] = []
    for case let filter as NSObject in layer.filters ?? [] {
      guard filter.responds(to: Selector(("name"))), filter.responds(to: Selector(("inputKeys"))),
        let name = filter.value(forKey: "name") as? String, !name.contains("."),
        let keys = filter.value(forKey: "inputKeys") as? [String]
      else { continue }
      for key in keys {
        if let number = shown.value(forKeyPath: "filters.\(name).\(key)") as? NSNumber {
          words.append("\(name).\(key)=\(String(format: "%.4f", number.doubleValue))")
        }
      }
    }
    return words
  }

  /// The numbers that a class of the glass declares for itself, for the layer and for its effect.
  private static func glass(_ shown: CALayer) -> [String] {
    let type = "\(Swift.type(of: shown))"
    guard type.contains("SDF") || type.contains("Backdrop") else { return [] }
    var words = declared(shown, "")
    if shown.responds(to: Selector(("effect"))), let effect = shown.value(forKey: "effect") as? NSObject {
      words.append("effect=\(Swift.type(of: effect))")
      words += declared(effect, "effect.")
    }
    return words
  }

  private static func declared(_ object: NSObject, _ prefix: String) -> [String] {
    var words: [String] = []
    var type: AnyClass? = object_getClass(object)
    while let current = type, current != NSObject.self, current != CALayer.self {
      let title = NSStringFromClass(current)
      if names[title] == nil {
        var count: UInt32 = 0
        var found: [String] = []
        if let list = class_copyPropertyList(current, &count) {
          for index in 0..<Int(count) {
            let kind = property_getAttributes(list[index]).map { String(cString: $0) } ?? ""
            if kind.hasPrefix("Td") || kind.hasPrefix("Tf") { found.append(String(cString: property_getName(list[index]))) }
          }
          free(list)
        }
        names[title] = found
      }
      for name in names[title]! {
        if let number = object.value(forKey: name) as? NSNumber {
          words.append("\(prefix)\(name)=\(String(format: "%.4f", number.doubleValue))")
        }
      }
      type = class_getSuperclass(current)
    }
    return words
  }

  private static func short(_ any: Any?) -> String {
    guard let any else { return "nil" }
    return String("\(any)".replacingOccurrences(of: "\n", with: " ").prefix(120))
  }

  private static func describe(_ animation: CAAnimation) -> String {
    var words = ["\(type(of: animation))"]
    if let animation = animation as? CAPropertyAnimation {
      words.append("path=\(animation.keyPath ?? "nil") additive=\(animation.isAdditive)")
    }
    if let animation = animation as? CASpringAnimation {
      words.append("mass=\(animation.mass) stiffness=\(animation.stiffness) damping=\(animation.damping)")
      words.append("velocity=\(animation.initialVelocity)")
    }
    if let animation = animation as? CABasicAnimation {
      words.append("from=\(short(animation.fromValue)) to=\(short(animation.toValue))")
    }
    if let animation = animation as? CAKeyframeAnimation {
      words.append("values=\(animation.values?.count ?? 0)")
      words.append("from=\(short(animation.values?.first)) to=\(short(animation.values?.last))")
    }
    if let curve = animation.timingFunction {
      var a: [Float] = [0, 0], b: [Float] = [0, 0]
      curve.getControlPoint(at: 1, values: &a)
      curve.getControlPoint(at: 2, values: &b)
      words.append("curve=\(a[0]),\(a[1]),\(b[0]),\(b[1])")
    }
    words.append("begin=\(animation.beginTime) duration=\(animation.duration) speed=\(animation.speed)")
    if let group = animation as? CAAnimationGroup {
      words += (group.animations ?? []).map { "[\(describe($0))]" }
    }
    return words.joined(separator: " ")
  }
}

/// Asks for notifications and posts one for each press. The system draws them outside of the app.
struct Banners: View {
  final class Shown: NSObject, UNUserNotificationCenterDelegate {
    func userNotificationCenter(_: UNUserNotificationCenter, willPresent _: UNNotification) async
      -> UNNotificationPresentationOptions { [.banner, .list] }
  }
  @State private var shown = Shown()
  @State private var count = 0

  var body: some View {
    VStack(spacing: 40) {
      Button("Ask") {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert]) { granted, _ in
          Task { @MainActor in Log.add("granted", "\(granted)") }
        }
      }
      Button("Post") {
        count += 1
        let content = UNMutableNotificationContent()
        content.title = "Message \(count)"
        content.body = count % 2 == 0 ? "Short text" : "A longer text that needs a second line of the banner to be shown"
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "\(count)", content: content, trigger: nil))
        Log.add("post", "\(count)")
      }
    }
    .buttonStyle(.glass).controlSize(.large)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background { Wallpaper(dark: UserDefaults.standard.string(forKey: "scheme") == "dark") }
    .onAppear { UNUserNotificationCenter.current().delegate = shown }
  }
}

/// One button that opens one panel, over the background that every target shares.
struct Panels: View {
  private let kind = UserDefaults.standard.string(forKey: "panel") ?? "popover"
  @State private var open = false
  @State private var second = false
  @State private var on = true
  @State private var size = 1
  @State private var fruit = "Banana"
  private let fruits = ["Apple", "Banana", "Blueberry", "Cherry", "Grape", "Mango", "Orange"]

  private func shows(_ name: String) -> Binding<Bool> {
    Binding(get: { open && kind == name }, set: { if !$0 { open = false } })
  }

  private var form: some View {
    Form {
      Toggle("Show Titles", isOn: $on)
      Picker("Size", selection: $size) {
        Text("Small").tag(1)
        Text("Large").tag(2)
      }
      Button("Done") { open = false }
    }
  }

  private var choice: some View {
    Picker("Fruit", selection: $fruit) {
      ForEach(fruits, id: \.self) { Text($0).tag($0) }
    }
    .pickerStyle(.menu)
  }

  @ViewBuilder private var scenery: some View {
    if UserDefaults.standard.string(forKey: "backdrop") == "wallpaper" {
      Wallpaper(dark: UserDefaults.standard.string(forKey: "scheme") == "dark")
    } else {
      Color.clear.overlay(alignment: .top) { picture("refraction") }.ignoresSafeArea()
    }
  }

  private var opener: some View {
    Button("Open") { open = true }.buttonStyle(.glass).controlSize(.large)
  }

  @ViewBuilder private var content: some View {
    switch kind {
    case "menu":
      Menu("Open") {
        Button("One") { Log.add("menu", "One") }
        Button("Two") {}
        Button("Three", role: .destructive) {}
      }
      .buttonStyle(.glass).controlSize(.large)
    case "picker-form":
      Form { choice }.scrollContentBackground(.hidden)
    case "picker-button":
      choice.buttonStyle(.glass).controlSize(.large)
    case "popover-arrow":
      opener.popover(isPresented: shows("popover-arrow")) {
        form.frame(width: 300, height: 190).presentationCompactAdaptation(.popover)
      }
    case "alert":
      opener.alert("Delete This Note?", isPresented: shows("alert")) {
        Button("Delete", role: .destructive) {}
        Button("Cancel", role: .cancel) {}
      } message: {
        Text("You can’t undo this action.")
      }
    case "sheet":
      opener.sheet(isPresented: shows("sheet")) {
        NavigationStack {
          form.navigationTitle("New Event").navigationBarTitleDisplayMode(.inline)
        }
        .presentationDetents([.medium])
      }
    case "sheets":
      opener.sheet(isPresented: shows("sheets")) {
        NavigationStack {
          VStack { form; Button("More") { second = true }.padding(30) }
            .navigationTitle("First").navigationBarTitleDisplayMode(.inline)
        }
        .presentationDetents([.medium, .large])
        .sheet(isPresented: $second) {
          NavigationStack {
            Button("Back") { second = false }
              .navigationTitle("Second").navigationBarTitleDisplayMode(.inline)
          }
          .presentationDetents(UserDefaults.standard.string(forKey: "second") == "large" ? [.large] : [.medium, .large])
        }
      }
    default:
      Color.clear
    }
  }

  var body: some View {
    NavigationStack {
      content.frame(maxWidth: .infinity, maxHeight: .infinity)
        .background { scenery }
        .toolbar {
          ToolbarItem(placement: .topBarTrailing) {
            if kind == "popover" {
              Button("Open", systemImage: "ellipsis") { open = true }.popover(isPresented: shows("popover")) {
                form.frame(width: 300, height: 190).presentationCompactAdaptation(.popover)
              }
            }
          }
        }
    }
    .onChange(of: open) { Log.add("open", "\(open)") }
    .task { Log.add("page", kind) }
  }
}
