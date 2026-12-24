import CoreHaptics
import UIKit

// Writes down every haptic that this app or the system's controls in it ask for (-haptics YES). The simulator has no
// haptic hardware, so nothing vibrates; what counts is the call. Each wrapped method runs its original.
// `control()` calls every public generator first: only a log that holds those calls can show that a
// control asks for none.

@MainActor enum Haptics {
  private typealias Plain = @convention(c) (AnyObject, Selector) -> Void
  private typealias Object = @convention(c) (AnyObject, Selector, AnyObject?) -> Void
  private typealias Number = @convention(c) (AnyObject, Selector, Double) -> Void
  private typealias Whole = @convention(c) (AnyObject, Selector, Int) -> Void
  private typealias NumberPlace = @convention(c) (AnyObject, Selector, Double, CGPoint) -> Void
  private typealias WholePlace = @convention(c) (AnyObject, Selector, Int, CGPoint) -> Void
  private typealias Place = @convention(c) (AnyObject, Selector, CGPoint) -> Void
  private typealias Start = @convention(c) (AnyObject, Selector, Double, UnsafeMutableRawPointer?) -> Bool
  private typealias StartNow = @convention(c) (AnyObject, Selector, UnsafeMutableRawPointer?) -> Bool

  nonisolated private static func note(_ object: AnyObject, _ selector: Selector, _ value: String) {
    let time = CACurrentMediaTime()
    let style = (object as? UIImpactFeedbackGenerator).map { "\($0)" } ?? ""
    // The names of the callers tell which control asked.
    let callers = Thread.callStackSymbols.dropFirst(2).prefix(14).map { line in
      line.split(separator: " ", omittingEmptySubsequences: true).dropFirst(3).prefix(2).joined(separator: " ")
    }
    let text = "\(type(of: object)) \(selector) \(value) \(style.replacingOccurrences(of: "\n", with: " "))\t\(callers.joined(separator: " < "))"
    DispatchQueue.main.async { Log.add("haptic", text, at: time) }
  }

  /// Wraps one method that the class itself declares. Only shapes of arguments listed here are safe to call.
  private static func wrap(_ type: AnyClass, _ method: Method) -> Bool {
    let selector = method_getName(method)
    guard let encoding = method_getTypeEncoding(method) else { return false }
    let shape = String(cString: encoding).filter { !$0.isNumber }
    let old = method_getImplementation(method)
    let block: Any
    switch shape {
    case "v@:":
      let call = unsafeBitCast(old, to: Plain.self)
      block = { note($0, selector, ""); call($0, selector) } as @convention(block) (AnyObject) -> Void
    case "v@:@":
      let call = unsafeBitCast(old, to: Object.self)
      block =
        { note($0, selector, $1.map { "\(Swift.type(of: $0)) \($0)" } ?? "nil"); call($0, selector, $1) }
        as @convention(block) (AnyObject, AnyObject?) -> Void
    case "v@:d":
      let call = unsafeBitCast(old, to: Number.self)
      block = { note($0, selector, "\($1)"); call($0, selector, $1) } as @convention(block) (AnyObject, Double) -> Void
    case "v@:q":
      let call = unsafeBitCast(old, to: Whole.self)
      block = { note($0, selector, "\($1)"); call($0, selector, $1) } as @convention(block) (AnyObject, Int) -> Void
    case "v@:{CGPoint=dd}":
      let call = unsafeBitCast(old, to: Place.self)
      block = { note($0, selector, "\($1)"); call($0, selector, $1) } as @convention(block) (AnyObject, CGPoint) -> Void
    case "v@:d{CGPoint=dd}":
      let call = unsafeBitCast(old, to: NumberPlace.self)
      block =
        { note($0, selector, "\($1) \($2)"); call($0, selector, $1, $2) }
        as @convention(block) (AnyObject, Double, CGPoint) -> Void
    case "v@:q{CGPoint=dd}":
      let call = unsafeBitCast(old, to: WholePlace.self)
      block =
        { note($0, selector, "\($1) \($2)"); call($0, selector, $1, $2) }
        as @convention(block) (AnyObject, Int, CGPoint) -> Void
    case "B@:d^@":
      let call = unsafeBitCast(old, to: Start.self)
      block =
        { note($0, selector, "\($1)"); return call($0, selector, $1, $2) }
        as @convention(block) (AnyObject, Double, UnsafeMutableRawPointer?) -> Bool
    case "B@:^@":
      let call = unsafeBitCast(old, to: StartNow.self)
      block =
        { note($0, selector, ""); return call($0, selector, $1) }
        as @convention(block) (AnyObject, UnsafeMutableRawPointer?) -> Bool
    default:
      return false
    }
    method_setImplementation(method, imp_implementationWithBlock(block))
    return true
  }

  private static func inherits(_ type: AnyClass, from parent: AnyClass) -> Bool {
    var next: AnyClass? = type
    while let current = next {
      if current == parent { return true }
      next = class_getSuperclass(current)
    }
    return false
  }

  /// `-1` when the system does not have the method.
  private static func answer(_ type: AnyClass?, _ name: String, with value: Int) {
    guard let type, let method = class_getInstanceMethod(type, Selector((name))) else {
      Log.add("haptic support", "\(name) not found")
      return
    }
    let old = unsafeBitCast(method_getImplementation(method), to: (@convention(c) (AnyObject, Selector) -> Int).self)
    var told = false
    let block: @convention(block) (AnyObject) -> Int = { object in
      if !told {
        told = true
        let real = old(object, Selector((name))) & 0xff
        DispatchQueue.main.async { Log.add("haptic support", "\(name) really \(real), answered \(value)") }
      }
      return value
    }
    method_setImplementation(method, imp_implementationWithBlock(block))
  }

  static func watch() {
    let real = CHHapticEngine.capabilitiesForHardware()
    Log.add("haptic support", "CHHapticEngine really \(real.supportsHaptics)")
    answer(UIDevice.self, "_feedbackSupportLevel", with: 2)
    answer(object_getClass(real), "supportsHaptics", with: 1)

    var count: UInt32 = 0
    guard let list = objc_copyClassList(&count) else { return }
    defer { free(UnsafeMutableRawPointer(list)) }
    let players = ["CHHapticEngine", "CHHapticPatternPlayer", "CHHapticAdvancedPatternPlayer", "PatternPlayer", "AdvancedPatternPlayer"]
    let verbs = ["Occurred", "selectionChanged", "prepare", "playFeedback", "_play", "startAtTime", "startAndReturnError"]
    for index in 0..<Int(count) {
      let type: AnyClass = list[index]
      let name = NSStringFromClass(type)
      guard inherits(type, from: UIFeedbackGenerator.self) || players.contains(name) || name.hasPrefix("_UIFeedback") else { continue }
      var number: UInt32 = 0
      guard let methods = class_copyMethodList(type, &number) else { continue }
      for item in 0..<Int(number) {
        let selector = NSStringFromSelector(method_getName(methods[item]))
        guard verbs.contains(where: selector.contains) else { continue }
        let shape = method_getTypeEncoding(methods[item]).map { String(cString: $0) } ?? "?"
        Log.add(wrap(type, methods[item]) ? "haptic wrapped" : "haptic left out", "\(name) \(selector) \(shape)")
      }
      free(methods)
    }
  }

  /// Every public generator once.
  static func control() {
    Log.add("haptic control", "begin")
    for style in [UIImpactFeedbackGenerator.FeedbackStyle.light, .medium, .heavy, .soft, .rigid] {
      let impact = UIImpactFeedbackGenerator(style: style)
      impact.prepare()
      impact.impactOccurred()
      impact.impactOccurred(intensity: 0.5)
    }
    UISelectionFeedbackGenerator().selectionChanged()
    for kind in [UINotificationFeedbackGenerator.FeedbackType.success, .warning, .error] {
      UINotificationFeedbackGenerator().notificationOccurred(kind)
    }
    do {
      let engine = try CHHapticEngine()
      try engine.start()
      let tap = CHHapticEvent(eventType: .hapticTransient, parameters: [], relativeTime: 0)
      try engine.makePlayer(with: CHHapticPattern(events: [tap], parameters: [])).start(atTime: 0)
    } catch {
      Log.add("haptic control", "CoreHaptics: \(error)")
    }
    DispatchQueue.main.async { Log.add("haptic control", "end") }
  }
}
