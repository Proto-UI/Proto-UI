import AppKit
import QuartzCore
import SwiftUI

// Full-spectrum native macOS 26 probe: translucency over plain and refraction.png backdrops, real cursor
// hover glow, 450 ms press and (+80, -20) drag, and 60 Hz CALayer presentation telemetry.
// Compiled by probe-mac.sh with swiftc for macOS 26.0 (no Xcode project needed).
// Launch arguments:
//   -out DIRECTORY -page fields|buttons|controls|navigation|overlays -scheme light|dark
//   -backdrop plain|refraction -backdropImage PATH_TO/refraction.png

private let options = UserDefaults.standard

@MainActor private func screenHeight() -> CGFloat { NSScreen.screens[0].frame.height }

/// Runs in .common modes so timers keep firing inside menus and modal tracking loops.
@MainActor private func later(_ seconds: Double, _ work: @escaping @MainActor () -> Void) {
  RunLoop.main.add(
    Timer(timeInterval: max(seconds, 0.001), repeats: false) { _ in MainActor.assumeIsolated { work() } },
    forMode: .common)
}

@MainActor private func round2(_ value: CGFloat) -> Double {
  abs(value) < 1e9 ? (Double(value) * 100).rounded() / 100 : -1
}

/// Converts an AppKit screen NSRect (bottom-left origin) to screen top-left origin rect in points.
@MainActor private func topLeftRect(_ r: NSRect) -> CGRect {
  CGRect(x: r.minX, y: screenHeight() - r.maxY, width: r.width, height: r.height)
}

@MainActor private func topLeftPoint(_ p: NSPoint) -> CGPoint {
  CGPoint(x: p.x, y: screenHeight() - p.y)
}

// MARK: - Layer telemetry (same log format as Motion.swift, boxes in top-left screen points)

@MainActor private final class LayerLog: NSObject {
  static let shared = LayerLog()
  private var file: FileHandle?
  private let start = CACurrentMediaTime()
  private var numbers: [ObjectIdentifier: Int] = [:]
  private var kept: [CALayer] = []
  private var seen: [String: String] = [:]

  func open(path: String) {
    file?.closeFile()
    if !FileManager.default.fileExists(atPath: path) {
      FileManager.default.createFile(atPath: path, contents: nil)
    }
    file = try? FileHandle(forWritingTo: URL(filePath: path))
    _ = try? file?.seekToEnd()
    write("start", CommandLine.arguments.dropFirst().joined(separator: " "))
  }

  func write(_ key: String, _ value: String, at time: CFTimeInterval = CACurrentMediaTime()) {
    guard let file else { return }
    let ms = (time - start) * 1000
    let text = String(format: "%.1f\t%@\t%@\n", ms, key, value)
    try? file.write(contentsOf: Data(text.utf8))
  }

  private func note(_ name: String, _ value: String) {
    if seen[name] != value {
      seen[name] = value
      write(name, value)
    }
  }

  private func visit(_ layer: CALayer, root: CALayer, win: NSWindow) {
    guard !layer.isHidden else { return }
    let shown = layer.presentation() ?? layer
    let screenRect = win.convertToScreen(shown.convert(shown.bounds, to: nil))
    if screenRect.width > 3, screenRect.height > 3, screenRect.width < 4000 {
      let oid = ObjectIdentifier(layer)
      let number: Int
      if let existing = numbers[oid] {
        number = existing
      } else {
        number = numbers.count
        numbers[oid] = number
        kept.append(layer)
        let owner = layer.delegate.map { "\(type(of: $0))" } ?? "-"
        write("layer \(number)", "\(type(of: layer)) of \(owner)")
      }
      let turn = shown.affineTransform()
      let values = [
        screenRect.midX, screenHeight() - screenRect.midY, screenRect.width, screenRect.height,
        turn.a, turn.b, turn.c, turn.d, turn.tx, turn.ty,
      ].map { String(format: "%.3f", $0) } + [String(format: "%.3f", shown.opacity)]
      note("at \(number)", values.joined(separator: " "))
    }
    for child in layer.sublayers ?? [] { visit(child, root: root, win: win) }
  }

  @objc func tick(_ link: CADisplayLink) {
    for win in NSApp.windows where win.isVisible {
      guard let layer = win.contentView?.layer else { continue }
      visit(layer, root: layer, win: win)
    }
  }
}

// MARK: - Tagged control boxes

@MainActor private enum TagRegistry {
  private final class WeakBox {
    weak var view: NSView?
    init(_ view: NSView) { self.view = view }
  }
  private static var boxes: [String: WeakBox] = [:]

  static func register(_ tag: String, view: NSView) { boxes[tag] = WeakBox(view) }

  /// Screen top-left rect in points for a tagged view.
  static func rect(_ tag: String) -> CGRect? {
    guard let view = boxes[tag]?.view, !view.isHiddenOrHasHiddenAncestor, let win = view.window else { return nil }
    let inWin = view.convert(view.bounds, to: nil)
    return topLeftRect(win.convertToScreen(inWin))
  }

  static func all() -> [String: CGRect] {
    var out: [String: CGRect] = [:]
    for tag in boxes.keys { if let r = rect(tag) { out[tag] = r } }
    return out
  }
}

private final class TagNSView: NSView {
  var tagName = ""
  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    MainActor.assumeIsolated { TagRegistry.register(tagName, view: self) }
  }
}

private struct TagBox: NSViewRepresentable {
  let tag: String
  init(_ tag: String) { self.tag = tag }
  @MainActor func makeNSView(context: Context) -> NSView {
    let v = TagNSView()
    v.tagName = tag
    TagRegistry.register(tag, view: v)
    return v
  }
  @MainActor func updateNSView(_ view: NSView, context: Context) {
    if let v = view as? TagNSView { v.tagName = tag }
  }
  func sizeThatFits(_ proposal: ProposedViewSize, nsView: NSView, context: Context) -> CGSize? {
    CGSize(width: proposal.width ?? 0, height: proposal.height ?? 0)
  }
}

/// AppKit part in its own size (NSSearchField, NSComboBox, NSPopUpButton).
private struct Native: NSViewRepresentable {
  var width: CGFloat?
  let make: @MainActor () -> NSView
  init(width: CGFloat? = nil, _ make: @escaping @MainActor () -> NSView) {
    self.width = width
    self.make = make
  }
  @MainActor func makeNSView(context: Context) -> NSView { make() }
  @MainActor func updateNSView(_ view: NSView, context: Context) {}
  func sizeThatFits(_ proposal: ProposedViewSize, nsView: NSView, context: Context) -> CGSize? {
    let size = nsView.fittingSize
    return CGSize(width: width ?? size.width, height: size.height)
  }
}

/// Finds native NSButtons (system alerts, dialogs) by title, returning top-left screen rects.
@MainActor private func findButtons(titles: [String]) -> [String: CGRect] {
  var found: [String: CGRect] = [:]
  func walk(_ view: NSView, win: NSWindow) {
    if let button = view as? NSButton, titles.contains(button.title) {
      let r = topLeftRect(win.convertToScreen(button.convert(button.bounds, to: nil)))
      if r.width > 10 { found[button.title] = r }
    }
    for sub in view.subviews { walk(sub, win: win) }
  }
  for win in NSApp.windows where win.isVisible {
    if let content = win.contentView { walk(content, win: win) }
  }
  return found
}

/// Screen top-left rects for native tab selectors (NSTabViewButton / tab-bar NSButtons), not content panes.
@MainActor private func findTabSelectors() -> [String: CGRect] {
  let labels = ["General", "Privacy", "Advanced"]
  let ids = ["tab-general", "tab-privacy", "tab-advanced"]
  var candidates: [(title: String, rect: CGRect)] = []
  func walk(_ view: NSView, win: NSWindow) {
    let cls = NSStringFromClass(type(of: view))
    let title = (view as? NSButton)?.title ?? ""
    let isSelector = cls.contains("TabViewButton") || (view is NSButton && labels.contains(title) && view.bounds.height <= 48)
    if isSelector, view.bounds.width > 12, view.bounds.height > 6 {
      let r = topLeftRect(win.convertToScreen(view.convert(view.bounds, to: nil)))
      if r.width > 10, r.height > 6 { candidates.append((title, r)) }
    }
    for sub in view.subviews { walk(sub, win: win) }
  }
  for win in NSApp.windows where win.isVisible {
    if let content = win.contentView { walk(content, win: win) }
  }
  var found: [String: CGRect] = [:]
  for (i, label) in labels.enumerated() {
    if let hit = candidates.first(where: { $0.title == label }) { found[ids[i]] = hit.rect }
  }
  let ordered = candidates.map(\.rect).sorted { $0.minX < $1.minX }
  for (i, id) in ids.enumerated() where found[id] == nil && i < ordered.count {
    found[id] = ordered[i]
  }
  return found
}

// MARK: - Real cursor driver (CGEvent HID tap + NSEvent fallback)

@MainActor private final class Cursor {
  let hidAccess: Bool
  let axTrusted: Bool
  private(set) var hidPosted = 0
  private(set) var fallbackSent = 0
  private let log: LayerLog
  private weak var cover: NSWindow?

  init(log: LayerLog, cover: NSWindow?) {
    self.log = log
    self.cover = cover
    hidAccess = CGPreflightPostEventAccess()
    axTrusted = AXIsProcessTrusted()
    log.write("cursor", "preflight \(hidAccess) axTrusted \(axTrusted)")
    print("cursor HID preflight:", hidAccess, "AX trusted:", axTrusted)
  }

  private func cgPoint(_ p: NSPoint) -> CGPoint { CGPoint(x: p.x, y: screenHeight() - p.y) }

  private func targetWindow(at p: NSPoint) -> NSWindow? {
    for win in NSApp.windows.reversed() where win !== cover && win.isVisible && win.frame.contains(p) {
      return win
    }
    return nil
  }

  private func post(_ type: CGEventType, at p: NSPoint, clickCount: Int64 = 1) {
    let cg = cgPoint(p)
    if type == .mouseMoved || type == .leftMouseDragged { CGWarpMouseCursorPosition(cg) }
    if let event = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: cg, mouseButton: .left) {
      event.setIntegerValueField(.mouseEventClickState, value: clickCount)
      if hidAccess {
        event.post(tap: .cghidEventTap)
        hidPosted += 1
        return
      }
    }
    // Fallback when Accessibility/EventTap permission is restricted: synthesize NSEvent into AppKit.
    let nsType: NSEvent.EventType =
      switch type {
      case .leftMouseDown: .leftMouseDown
      case .leftMouseUp: .leftMouseUp
      case .leftMouseDragged: .leftMouseDragged
      default: .mouseMoved
      }
    let win = targetWindow(at: p)
    let winLocation = win?.convertPoint(fromScreen: p) ?? p
    let pressure: Float = nsType == .leftMouseUp || nsType == .mouseMoved ? 0 : 1
    if let ev = NSEvent.mouseEvent(
      with: nsType, location: winLocation, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
      windowNumber: win?.windowNumber ?? 0, context: nil, eventNumber: fallbackSent, clickCount: Int(clickCount),
      pressure: pressure)
    {
      fallbackSent += 1
      if nsType == .leftMouseDown {
        // Schedule release BEFORE mouse-down so a synchronous AppKit tracking loop can always consume it,
        // and run it on common + event-tracking modes. Enqueue via postEvent so callers never deadlock.
        let winRef = win
        releaseTimer(upAfter: 0.9, window: winRef, point: p)
      }
      // Enqueue into the event queue where AppKit's main loop and NSControl tracking loops pull events.
      NSApp.postEvent(ev, atStart: false)
    }
  }

  func moveSmooth(from a: NSPoint, to b: NSPoint, steps: Int = 6) {
    for i in 1...max(steps, 1) {
      let t = CGFloat(i) / CGFloat(max(steps, 1))
      let p = NSPoint(x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t)
      post(.mouseMoved, at: p)
    }
  }

  func down(at p: NSPoint) {
    post(.leftMouseDown, at: p)
    let t = topLeftPoint(p)
    log.write("touch down", "\(t.x) \(t.y)")
  }

  func drag(from a: NSPoint, to b: NSPoint) {
    for i in 1...8 {
      let s = CGFloat(i) / 8
      let p = NSPoint(x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s)
      post(.leftMouseDragged, at: p)
      let t = topLeftPoint(p)
      log.write("touch move", "\(t.x) \(t.y)")
    }
  }

  func up(at p: NSPoint) {
    post(.leftMouseUp, at: p)
    let t = topLeftPoint(p)
    log.write("touch up", "\(t.x) \(t.y)")
  }

  private func releaseTimer(upAfter delay: TimeInterval, window win: NSWindow?, point p: NSPoint) {
    let box = ReleaseBox()
    let timer = Timer(timeInterval: delay, repeats: false) { [weak self] _ in
      MainActor.assumeIsolated {
        guard let self, !box.fired else { return }
        box.fired = true
        let loc = win?.convertPoint(fromScreen: p) ?? p
        let up = NSEvent.mouseEvent(
          with: .leftMouseUp, location: loc, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
          windowNumber: win?.windowNumber ?? 0, context: nil, eventNumber: self.fallbackSent, clickCount: 1,
          pressure: 0)
        self.fallbackSent += 1
        if let up {
          NSApp.postEvent(up, atStart: true)
        }
      }
    }
    RunLoop.main.add(timer, forMode: .common)
    RunLoop.main.add(timer, forMode: .modalPanel)
  }

  func click(at p: NSPoint) {
    post(.mouseMoved, at: p)
    down(at: p)
    later(0.08) { [weak self] in self?.up(at: p) }
  }

  func escape() {
    for type in [CGEventType.keyDown, CGEventType.keyUp] {
      if let ev = CGEvent(keyboardEventSource: nil, virtualKey: 53, keyDown: type == .keyDown) {
        if hidAccess { ev.post(tap: .cghidEventTap) } else if let ns = NSEvent(cgEvent: ev) { NSApp.sendEvent(ns) }
      }
    }
  }
}

private final class ReleaseBox: @unchecked Sendable { var fired = false }

// MARK: - JSONL boxes

@MainActor private func writeBoxes(path: String, extra: [String: CGRect], only: [String: CGRect]? = nil) {
  var boxes = only ?? TagRegistry.all()
  if only == nil { for (key, value) in extra { boxes[key] = value } }
  let mainWin = NSApp.windows.first { $0.isVisible && $0.canBecomeKey }
  let scale = mainWin?.backingScaleFactor ?? NSScreen.screens[0].backingScaleFactor
  var lines: [String] = []
  for id in boxes.keys.sorted() {
    guard let r = boxes[id] else { continue }
    let obj: [String: Any] = [
      "probe": true,
      "id": id,
      "label": id,
      "frame": [round2(r.minX), round2(r.minY), round2(r.width), round2(r.height)],
      "scale": Double(scale),
    ]
    if let data = try? JSONSerialization.data(withJSONObject: obj, options: .sortedKeys) {
      lines.append(String(decoding: data, as: UTF8.self))
    }
  }
  try? Data((lines.joined(separator: "\n") + "\n").utf8).write(to: URL(filePath: path))
}

@MainActor private func sharpen() {
  let display = CGMainDisplayID()
  let all = [kCGDisplayShowDuplicateLowResolutionModes: true] as CFDictionary
  let modes = (CGDisplayCopyAllDisplayModes(display, all) as? [CGDisplayMode]) ?? []
  let sharp = modes.filter { $0.pixelWidth == 2 * $0.width && $0.width >= 900 }.max { $0.width < $1.width }
  print("modes", modes.map { "\($0.width)x\($0.height)@\($0.pixelWidth / max($0.width, 1))" }, "taken", sharp != nil)
  if let sharp { print("result", CGDisplaySetDisplayMode(display, sharp, nil).rawValue) }
}

private final class PageState: ObservableObject {
  @Published var alert = false
  @Published var dialog = false
  @Published var popover = false
  @Published var sheet = false
  @Published var text = "Alex Morgan"
  @Published var empty = ""
  @Published var note = "First line of the note.\nSecond line."
  @Published var on = true
  @Published var off = false
  @Published var count = 2
  @Published var level = 0.4
  @Published var choice = 1
  @Published var tab = 1
  @Published var side: String? = "Inbox"
  @Published var selectedRows: Set<Int> = [1]
  @Published var expanded = true
  @Published var date = Date(timeIntervalSince1970: 1_768_478_400)
}

private let sharedState = PageState()

private struct FieldsPage: View {
  @ObservedObject var state: PageState
  var body: some View {
    HStack(alignment: .top, spacing: 36) {
      VStack(alignment: .leading, spacing: 10) {
        TextField("Rounded Bezel", text: $state.text).textFieldStyle(.roundedBorder).background(TagBox("tf-rounded"))
        TextField("Square Bezel", text: $state.text).textFieldStyle(.squareBorder).background(TagBox("tf-square"))
        TextField("Plain Field", text: $state.empty).textFieldStyle(.plain).background(TagBox("tf-plain"))
        SecureField("Password", text: $state.text).textFieldStyle(.roundedBorder).background(TagBox("secure-field"))
        TextField("Disabled", text: $state.text).disabled(true).background(TagBox("tf-disabled"))
        TextEditor(text: $state.note).frame(width: 300, height: 54).background(TagBox("text-editor"))
        Native(width: 280) {
          let f = NSSearchField()
          f.placeholderString = "Search"
          return f
        }.background(TagBox("nssearchfield"))
        Native(width: 280) {
          let box = NSComboBox()
          box.addItems(withObjectValues: ["One", "Two", "Three"])
          box.selectItem(at: 0)
          return box
        }.background(TagBox("nscombobox"))
      }.frame(width: 310)
      VStack(alignment: .leading, spacing: 10) {
        Stepper("Stepper \(state.count)", value: $state.count).background(TagBox("stepper"))
        Picker("Picker Menu", selection: $state.choice) {
          Text("One").tag(1)
          Text("Two").tag(2)
          Text("Three").tag(3)
        }.pickerStyle(.menu).fixedSize().background(TagBox("picker-menu"))
        Native(width: 160) {
          let pop = NSPopUpButton()
          pop.addItems(withTitles: ["Alpha", "Beta", "Gamma"])
          pop.selectItem(at: 0)
          return pop
        }.background(TagBox("nspopupbutton"))
        DatePicker("Compact", selection: $state.date, displayedComponents: .date).datePickerStyle(.compact)
          .background(TagBox("date-compact"))
        DatePicker("Stepper Field", selection: $state.date).datePickerStyle(.stepperField)
          .background(TagBox("date-stepper"))
        Form {
          Section("Form") {
            TextField("Form Field", text: $state.text).background(TagBox("form-tf"))
            SecureField("Form Pass", text: $state.text).background(TagBox("form-sf"))
            Picker("Form Picker", selection: $state.choice) {
                Text("One").tag(1)
                Text("Two").tag(2)
              }
              .background(TagBox("form-picker"))
          }
        }
        .formStyle(.grouped)
        .scrollContentBackground(.hidden)
        .frame(width: 300, height: 155)
        DatePicker("Graphical", selection: $state.date, displayedComponents: .date).datePickerStyle(.graphical)
          .labelsHidden().frame(width: 240).background(TagBox("date-graphical"))
      }.frame(width: 330)
    }
    .padding(24)
  }
}

private struct ButtonsPage: View {
  @ObservedObject var state: PageState
  var body: some View {
    VStack(alignment: .leading, spacing: 24) {
      HStack(spacing: 14) {
        Button("Bordered") {}.buttonStyle(.bordered).background(TagBox("btn-bordered"))
        Button("Prominent") {}.buttonStyle(.borderedProminent).background(TagBox("btn-bordered-prominent"))
        Button("Glass") {}.buttonStyle(.glass).background(TagBox("btn-glass"))
        Button("Glass Pro") {}.buttonStyle(.glassProminent).background(TagBox("btn-glass-prominent"))
        Button("Borderless") {}.buttonStyle(.borderless).background(TagBox("btn-borderless"))
      }
      HStack(spacing: 14) {
        Button("Plain") {}.buttonStyle(.plain).background(TagBox("btn-plain"))
        Button("Link") {}.buttonStyle(.link).background(TagBox("btn-link"))
        Button("Delete", role: .destructive) {}.buttonStyle(.bordered).background(TagBox("btn-dest-bordered"))
        Button("Erase", role: .destructive) {}.buttonStyle(.glass).background(TagBox("btn-dest-glass"))
        Button("Off Bord") {}.buttonStyle(.bordered).disabled(true).background(TagBox("btn-disabled-bordered"))
        Button("Off Glass") {}.buttonStyle(.glass).disabled(true).background(TagBox("btn-disabled-glass"))
      }
      HStack(spacing: 14) {
        Button("IconCircle", systemImage: "plus") {}.labelStyle(.iconOnly).buttonStyle(.glass).buttonBorderShape(.circle)
          .accessibilityLabel("IconCircle").background(TagBox("btn-icon-circle"))
        Button("IconBordered", systemImage: "star") {}.labelStyle(.iconOnly).buttonStyle(.bordered)
          .background(TagBox("btn-icon-bordered"))
        Toggle("Bold", systemImage: "bold", isOn: $state.on).toggleStyle(.button).buttonStyle(.bordered)
          .background(TagBox("toggle-bordered"))
        Toggle("Italic", systemImage: "italic", isOn: $state.off).toggleStyle(.button).buttonStyle(.glass)
          .background(TagBox("toggle-glass"))
      }
      HStack(spacing: 20) {
        Toggle("Checkbox", isOn: $state.on).toggleStyle(.checkbox).background(TagBox("checkbox"))
        Toggle("Off Box", isOn: $state.off).toggleStyle(.checkbox).background(TagBox("checkbox-off"))
        Picker("", selection: $state.choice) {
          Text("Radio A").tag(1)
          Text("Radio B").tag(2)
          Text("Radio C").tag(3)
        }.pickerStyle(.radioGroup).labelsHidden().background(TagBox("radio-group"))
      }
      HStack(spacing: 0) {
        Button("Hold8") {}.background(TagBox("nbr-src-8"))
        Button("N8") {}.padding(.leading, 8).background(TagBox("nbr-8"))
        Button("N24") {}.padding(.leading, 24).background(TagBox("nbr-24"))
      }
      .buttonStyle(.glass)
    }
    .padding(28)
  }
}

private struct ControlsPage: View {
  @ObservedObject var state: PageState
  var body: some View {
    HStack(alignment: .top, spacing: 40) {
      VStack(alignment: .leading, spacing: 20) {
        HStack(spacing: 24) {
          Toggle("Switch On", isOn: $state.on).toggleStyle(.switch).background(TagBox("switch-on"))
          Toggle("Switch Off", isOn: $state.off).toggleStyle(.switch).background(TagBox("switch-off"))
        }
        Slider(value: $state.level).frame(width: 280).background(TagBox("slider"))
        Picker("", selection: $state.choice) {
          Text("One").tag(1)
          Text("Two").tag(2)
          Text("Three").tag(3)
        }.pickerStyle(.segmented).frame(width: 280).labelsHidden().background(TagBox("segmented"))
        DisclosureGroup("Disclosure Closed", isExpanded: .constant(false)) { Text("Hidden") }
          .background(TagBox("disclosure-closed"))
        DisclosureGroup("Disclosure Open", isExpanded: $state.expanded) { Text("Body text") }
          .background(TagBox("disclosure-open"))
      }.frame(width: 320)
      VStack(alignment: .leading, spacing: 22) {
        ProgressView("Loading", value: 0.4).frame(width: 280).background(TagBox("progress-bar"))
        ProgressView().progressViewStyle(.circular).background(TagBox("progress-spinner"))
        Gauge(value: 0.4) { Text("Gauge") }.gaugeStyle(.linearCapacity).frame(width: 240)
          .background(TagBox("gauge-linear"))
        Gauge(value: 0.4) { Text("Gauge") }.frame(width: 240)
          .background(TagBox("gauge-default"))
        Button("Point Here") {}.buttonStyle(.bordered).help("Shows what this button does")
          .background(TagBox("tooltip-target"))
        Text("Tooltip appears while pointer rests here").font(.caption).foregroundStyle(.secondary)
      }.frame(width: 320)
    }
    .padding(28)
  }
}

private struct RowItem: Identifiable {
  let id: Int
  let name: String
  let kind: String
}

private struct NavigationPage: View {
  @ObservedObject var state: PageState
  private let rows = [
    RowItem(id: 1, name: "Report", kind: "Document"), RowItem(id: 2, name: "Photo", kind: "Picture"),
    RowItem(id: 3, name: "Song", kind: "Audio"), RowItem(id: 4, name: "Clip", kind: "Film"),
  ]
  var body: some View {
    VStack(spacing: 14) {
      NavigationSplitView {
        List(selection: $state.side) {
          Section("Mail") {
            Label("Inbox", systemImage: "tray").badge(3).tag("Inbox").background(TagBox("sidebar-inbox"))
            Label("Sent", systemImage: "paperplane").tag("Sent").background(TagBox("sidebar-sent"))
          }
          Section("Folders") { Label("Work", systemImage: "folder").tag("Work").background(TagBox("sidebar-work")) }
        }
        .listStyle(.sidebar)
        .navigationSplitViewColumnWidth(190)
      } detail: {
        VStack(spacing: 8) {
          Table(rows, selection: $state.selectedRows) {
            TableColumn("Name", value: \.name)
            TableColumn("Kind", value: \.kind)
          }
          .frame(width: 420, height: 170)
          .background(TagBox("table"))
          HStack(spacing: 14) {
            Button("Reply", systemImage: "arrowshape.turn.up.left") {}.background(TagBox("bar-reply"))
            Button("Archive", systemImage: "archivebox") {}.buttonStyle(.bordered).background(TagBox("bar-archive"))
          }
        }
      }
      .frame(width: 640, height: 230)
      .toolbar {
        ToolbarItemGroup {
          Button("First") {}.background(TagBox("toolbar-first"))
          Button("Middle") {}.background(TagBox("toolbar-middle"))
          Button("Last") {}.background(TagBox("toolbar-last"))
        }
      }
      TabView(selection: $state.tab) {
        Tab("General", systemImage: "gearshape", value: 1) {
          Text("General pane").frame(width: 500, height: 70)
        }
        Tab("Privacy", systemImage: "hand.raised", value: 2) {
          Text("Privacy pane").frame(width: 500, height: 70)
        }
        Tab("Advanced", systemImage: "slider.horizontal.3", value: 3) {
          Text("Advanced pane").frame(width: 500, height: 70)
        }
      }
      .frame(width: 560, height: 130)
    }
    .padding(12)
  }
}

private struct OverlaysPage: View {
  @ObservedObject var state: PageState
  var body: some View {
    VStack(spacing: 24) {
      HStack(spacing: 20) {
        Button("Options") {}.buttonStyle(.glass)
          .popover(isPresented: $state.popover, arrowEdge: .bottom) {
            VStack(spacing: 12) {
              Text("Popover Options").font(.headline)
              TextField("Label", text: $state.text).textFieldStyle(.roundedBorder).background(TagBox("popover-field"))
              HStack(spacing: 12) {
                Button("Apply") {}.buttonStyle(.glassProminent).background(TagBox("popover-button"))
                Button("Glass") {}.buttonStyle(.glass).background(TagBox("popover-glass"))
              }
            }
            .padding(16).frame(width: 270)
          }
          .background(TagBox("open-popover"))
        Menu("Menu") {
          Button("New Item") {}
          Button("Duplicate") {}
          Divider()
          Button("Delete", role: .destructive) {}
        }
        .background(TagBox("menu-trigger"))
        Button("Show Alert") { state.alert = true }.buttonStyle(.borderedProminent).background(TagBox("open-alert"))
      }
      HStack(spacing: 20) {
        Button("Dialog") { state.dialog = true }.background(TagBox("open-dialog"))
        Button("Sheet") { state.sheet = true }.buttonStyle(.bordered).background(TagBox("open-sheet"))
      }
      Text("Triggers open overlays; the sequencer probes their controls one by one.")
        .font(.caption).foregroundStyle(.secondary)
    }
    .frame(width: 620, height: 220)
    .alert("Delete This Note?", isPresented: $state.alert) {
      Button("Cancel", role: .cancel) {}
      Button("Continue") {}
      Button("Delete", role: .destructive) {}
    } message: {
      Text("This cannot be undone.")
    }
    .confirmationDialog("Choose Action", isPresented: $state.dialog, titleVisibility: .visible) {
      Button("Continue") {}
      Button("Duplicate") {}
      Button("Delete", role: .destructive) {}
      Button("Cancel", role: .cancel) {}
    }
    .sheet(isPresented: $state.sheet) {
      VStack(spacing: 14) {
        Text("Sheet Title").font(.headline)
        TextField("Sheet Field", text: $state.text).background(TagBox("sheet-field"))
        HStack(spacing: 14) {
          Button("Sheet Glass") {}.buttonStyle(.glass).background(TagBox("sheet-button"))
          Button("Done") { state.sheet = false }.buttonStyle(.borderedProminent).background(TagBox("sheet-done"))
        }
      }
      .padding(24).frame(width: 360, height: 220)
    }
  }
}

private struct ProbeRoot: View {
  let page: String
  let backdrop: String
  let backdropImage: String
  @ObservedObject var state: PageState

  var body: some View {
    ZStack {
      if backdrop == "refraction", !backdropImage.isEmpty, let img = NSImage(contentsOfFile: backdropImage) {
        Image(nsImage: img).resizable().scaledToFill().opacity(0.94)
      } else {
        Color(nsColor: NSColor(srgbRed: 0.82, green: 0.83, blue: 0.85, alpha: 1))
      }
      Group {
        switch page {
        case "fields": FieldsPage(state: state)
        case "buttons": ButtonsPage(state: state)
        case "controls": ControlsPage(state: state)
        case "navigation": NavigationPage(state: state)
        default: OverlaysPage(state: state)
        }
      }
    }
    .preferredColorScheme(options.string(forKey: "scheme") == "dark" ? .dark : .light)
  }
}

// MARK: - Application delegate and probe sequencer

@MainActor private final class Delegate: NSObject, NSApplicationDelegate {
  private var cover: NSWindow?
  private var mainWindow: NSWindow?
  private var link: CADisplayLink?
  private let state = sharedState
  private let page = options.string(forKey: "page") ?? "fields"
  private let scheme = options.string(forKey: "scheme") ?? "light"
  private let backdrop = options.string(forKey: "backdrop") ?? "plain"
  private var outDir = "/tmp"
  private var activeStem: String?
  private var activeItems: [Item]?
  private var activeBoxProvider: (() -> [String: CGRect])?
  private var cursor: Cursor?
  private var lastPoint = NSPoint(x: 40, y: 40)

  private typealias RectFn = @MainActor () -> CGRect?
  private typealias Item = (id: String, rect: RectFn)
  private typealias GroupPlan = (
    name: String, open: @MainActor () -> Void, close: @MainActor () -> Void, items: @MainActor () -> [Item]
  )

  private var combo: String { "\(page)-\(scheme)-\(backdrop)" }

  func applicationDidFinishLaunching(_ notification: Notification) {
    NSApp.setActivationPolicy(.regular)
    let dark = scheme == "dark"
    NSApp.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
    outDir = options.string(forKey: "out") ?? "/tmp"
    let backdropImage = options.string(forKey: "backdropImage") ?? ""

    later(0.3) {
      let screen = NSScreen.screens[0].frame
      let cover = NSWindow(contentRect: screen, styleMask: [.borderless], backing: .buffered, defer: false)
      cover.isReleasedWhenClosed = false
      cover.contentView = self.backdropView(dark: dark, imagePath: backdropImage)
      cover.orderBack(nil)
      self.cover = cover
      NSApp.activate(ignoringOtherApps: true)
      for win in NSApp.windows where win !== cover && win.canBecomeKey {
        win.isOpaque = false
        win.backgroundColor = NSColor.white.withAlphaComponent(dark ? 0.06 : 0.08)
        win.setContentSize(NSSize(width: 980, height: 740))
        win.setFrameOrigin(NSPoint(x: 60, y: 40))
        win.makeKeyAndOrderFront(nil)
        self.mainWindow = win
      }
      if let win = self.mainWindow {
        let log = LayerLog.shared
        log.open(path: self.outDir + "/\(self.combo).layers.log")
        let display = win.displayLink(target: log, selector: #selector(LayerLog.tick(_:)))
        display.add(to: .main, forMode: .common)
        self.link = display
        self.cursor = Cursor(log: log, cover: cover)
      }
      sharpen()
      later(2.8) {
        if let cursor = self.cursor {
          cursor.moveSmooth(from: NSPoint(x: 30, y: 30), to: NSPoint(x: 8, y: 8), steps: 2)
        }
        self.laterRestThenStart()
      }
    }
  }

  private func backdropView(dark: Bool, imagePath: String) -> NSView {
    if backdrop == "refraction", !imagePath.isEmpty, let img = NSImage(contentsOfFile: imagePath) {
      let view = NSImageView(frame: NSScreen.screens[0].frame)
      view.image = img
      view.imageScaling = .scaleAxesIndependently
      return view
    }
    let view = NSView(frame: NSScreen.screens[0].frame)
    view.wantsLayer = true
    view.layer?.backgroundColor = NSColor(
      srgbRed: dark ? 0.16 : 0.82, green: dark ? 0.18 : 0.83, blue: dark ? 0.2 : 0.85, alpha: 1).cgColor
    return view
  }

  /// Move pointer off the window onto plain cover background so `-rest.png` has no lingering hover.
  private func parkCursor() {
    cursor?.moveSmooth(
      from: lastPoint, to: NSPoint(x: 12, y: screenHeight() - 180), steps: 4)
    lastPoint = NSPoint(x: 12, y: screenHeight() - 180)
  }

  private func laterRestThenStart() {
    saveBoxes()
    capture("rest")
    later(0.8) {
      self.saveBoxes()
      self.runBaseProbe()
    }
  }

  private func saveBoxes() {
    let stem = activeStem ?? combo
    if let activeBoxProvider {
      writeBoxes(path: outDir + "/\(stem).jsonl", extra: [:], only: activeBoxProvider())
    } else if let activeItems {
      writeBoxes(path: outDir + "/\(stem).jsonl", extra: [:], only: currentRects(activeItems))
    } else {
      // Base JSONL carries controls present on the resting underlying page (plus tab selectors), never overlay boxes.
      var base = TagRegistry.all()
      if page == "navigation" {
        for (k, v) in findTabSelectors() { base[k] = v }
      }
      writeBoxes(path: outDir + "/\(stem).jsonl", extra: [:], only: base)
    }
  }

  private func capture(_ suffix: String, stem: String? = nil) {
    let path = outDir + "/\(stem ?? activeStem ?? combo)-\(suffix).png"
    let process = Process()
    process.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
    process.arguments = ["-x", path]
    try? process.run()
    // Non-blocking: mouse stays on the control while screencapture writes the lossless PNG.
  }

  private func staticTargets() -> [String] {
    switch page {
    case "fields":
      return [
        "tf-rounded", "tf-square", "tf-plain", "secure-field", "tf-disabled", "text-editor", "nssearchfield",
        "nscombobox", "stepper", "picker-menu", "nspopupbutton", "date-compact", "date-stepper", "form-tf", "form-sf",
        "form-picker", "date-graphical",
      ]
    case "buttons":
      return [
        "btn-bordered", "btn-bordered-prominent", "btn-glass", "btn-glass-prominent", "btn-borderless", "btn-plain",
        "btn-link", "btn-dest-bordered", "btn-dest-glass", "btn-disabled-bordered", "btn-disabled-glass",
        "btn-icon-circle", "btn-icon-bordered", "toggle-bordered", "toggle-glass", "checkbox", "checkbox-off",
        "radio-group", "nbr-src-8", "nbr-8", "nbr-24",
      ]
    case "controls":
      return [
        "switch-on", "switch-off", "slider", "segmented", "disclosure-closed", "disclosure-open", "progress-bar",
        "progress-spinner", "gauge-linear", "gauge-default", "tooltip-target",
      ]
    case "navigation":
      return [
        "sidebar-inbox", "sidebar-sent", "sidebar-work", "table", "bar-reply", "bar-archive", "toolbar-first",
        "toolbar-middle", "toolbar-last", "tab-general", "tab-privacy", "tab-advanced",
      ]
    default:
      return [
        "open-popover", "menu-trigger", "open-alert", "open-dialog", "open-sheet",
      ]
    }
  }

  private func runBaseProbe() {
    if page == "navigation" {
      let nonTabs = staticTargets().filter { !$0.hasPrefix("tab-") }
      let items: [Item] = nonTabs.map { id in (id: id, rect: { TagRegistry.rect(id) }) }
      runList(items, index: 0) {
        self.runTabs(index: 0)
      }
      return
    }
    let items: [Item] = staticTargets().map { id in (id: id, rect: { TagRegistry.rect(id) }) }
    runList(items, index: 0) {
      if self.page == "overlays" {
        self.runOverlayGroup(self.overlayPlan(), index: 0)
      } else {
        self.finish()
      }
    }
  }

  /// Select and probe each native tab selector (General, Privacy, Advanced) in turn, with its own rest baseline.
  private func runTabs(index: Int) {
    let ids = ["tab-general", "tab-privacy", "tab-advanced"]
    guard index < ids.count else {
      activeStem = nil
      activeBoxProvider = nil
      finish()
      return
    }
    let id = ids[index]
    state.tab = index + 1
    activeStem = "navigation-\(id)-\(scheme)-\(backdrop)"
    activeBoxProvider = { findTabSelectors() }
    later(0.5) {
      self.parkCursor()
      later(0.5) {
        self.saveBoxes()
        self.capture("rest", stem: self.activeStem)
        self.runControlSteps(id: id, resolve: { findTabSelectors()[id] }, holdHover: 0.5) {
          self.runTabs(index: index + 1)
        }
      }
    }
  }

  private func overlayPlan() -> [GroupPlan] {
    [
      GroupPlan(
        name: "popover",
        open: { self.state.popover = true },
        close: { self.state.popover = false },
        items: {
          ["popover-field", "popover-button", "popover-glass"].compactMap { key in
            TagRegistry.rect(key).map { _ in (id: key, rect: { TagRegistry.rect(key) }) }
          }
        }),
      GroupPlan(
        name: "alert",
        open: { self.state.alert = true },
        close: { self.state.alert = false },
        items: { self.alertItems(prefix: "alert") }),
      GroupPlan(
        name: "dialog",
        open: { self.state.dialog = true },
        close: { self.state.dialog = false },
        items: { self.alertItems(prefix: "dialog") }),
      GroupPlan(
        name: "sheet",
        open: { self.state.sheet = true },
        close: { self.state.sheet = false },
        items: {
          ["sheet-field", "sheet-button", "sheet-done"].compactMap { key in
            TagRegistry.rect(key).map { _ in (id: key, rect: { TagRegistry.rect(key) }) }
          }
        }),
      GroupPlan(
        name: "menu",
        open: { self.openMenu() },
        close: { self.cursor?.escape() },
        items: { self.menuItems() }),
    ]
  }

  private func alertItems(prefix: String) -> [Item] {
    let titles = prefix == "dialog" ? ["Cancel", "Continue", "Duplicate"] : ["Cancel", "Continue", "Delete"]
    let found = findButtons(titles: titles)
    var out: [Item] = []
    for title in titles {
      guard found[title] != nil else { continue }
      let id = "\(prefix)-\(title.lowercased())"
      let titleCopy = title
      out.append((id, { findButtons(titles: [titleCopy])[titleCopy] }))
    }
    return out
  }

  private func openMenu() {
    if let r = TagRegistry.rect("menu-trigger") {
      cursor?.click(at: NSPoint(x: r.midX, y: screenHeight() - r.midY))
    }
  }

  private func menuItems() -> [Item] {
    var menuWin: NSWindow?
    for win in NSApp.windows.reversed() where win.isVisible && win !== cover && win !== mainWindow {
      if String(describing: type(of: win)).contains("Menu") || win.styleMask.contains(.borderless) {
        if win.frame.height > 50 && win.frame.height < 500 && win.frame.width > 80 { menuWin = win; break }
      }
    }
    guard let win = menuWin else { return [] }
    var out: [Item] = []
    for (i, name) in ["new-item", "duplicate", "delete"].enumerated() {
      let id = "menu-\(name)"
      out.append((
        id,
        {
          guard win.isVisible else { return nil }
          return CGRect(
            x: win.frame.minX + 10, y: screenHeight() - win.frame.maxY + 24 + CGFloat(i) * 26,
            width: max(win.frame.width - 20, 40), height: 24)
        }))
    }
    return out
  }

  private func runOverlayGroup(_ plan: [GroupPlan], index: Int) {
    guard index < plan.count else { finish(); return }
    let group = plan[index]
    group.open()
    later(1.3) {
      let items = group.items()
      // Capture this open overlay's own resting baseline and matching JSONL before hovering controls,
      // so glow compares open-overlay states against the open overlay rather than the underlying page.
      let stem = "overlays-\(group.name)-\(self.scheme)-\(self.backdrop)"
      self.activeStem = stem
      self.activeItems = items
      LayerLog.shared.write("overlay", stem)
      self.parkCursor()
      later(0.5) {
        self.saveBoxes()
        self.capture("rest", stem: stem)
        self.runList(items, index: 0) {
          group.close()
          later(0.8) {
            LayerLog.shared.write("overlay", "base")
            self.activeStem = nil
            self.activeItems = nil
            self.runOverlayGroup(plan, index: index + 1)
          }
        }
      }
    }
  }

  private func currentRects(_ items: [Item]) -> [String: CGRect] {
    var out: [String: CGRect] = [:]
    for item in items {
      if let r = item.rect(), r.width > 2, r.height > 2 { out[item.id] = r }
    }
    return out
  }

  private func runList(_ targets: [Item], index: Int, onDone: @escaping @MainActor () -> Void) {
    guard index < targets.count else { onDone(); return }
    let item = targets[index]
    runControlSteps(id: item.id, resolve: item.rect, holdHover: item.id == "tooltip-target" ? 2.6 : 0.5) {
      self.runList(targets, index: index + 1, onDone: onDone)
    }
  }

  /// hover PNG -> mouse down 450 ms -> pressed PNG -> drag (+80, -20) held -> dragged PNG -> mouse up -> settle.
  private func runControlSteps(
    id: String, resolve: @escaping RectFn, holdHover: Double,
    then: @escaping @MainActor () -> Void
  ) {
    guard let cursor else { then(); return }
    saveBoxes()
    guard let rect = resolve(), rect.width > 2, rect.height > 2, rect.minX >= 0, rect.minY >= 0 else {
      print("skip missing target", id)
      later(0.1) { then() }
      return
    }
    func appPoint(_ topPt: CGPoint) -> NSPoint { NSPoint(x: topPt.x, y: screenHeight() - topPt.y) }
    let start = appPoint(CGPoint(x: rect.midX, y: rect.midY))
    cursor.moveSmooth(from: lastPoint, to: start, steps: 8)
    lastPoint = start
    later(holdHover) {
      self.capture("hover-\(id)")
      later(0.5) {
        cursor.down(at: start)
        later(0.45) {
          self.capture("pressed-\(id)")
          later(0.45) {
            let end = NSPoint(x: start.x + 80, y: start.y - 20)
            cursor.drag(from: start, to: end)
            self.lastPoint = end
            later(0.2) {
              self.capture("dragged-\(id)")
              later(0.5) {
                cursor.up(at: end)
                later(0.8) { then() }
              }
            }
          }
        }
      }
    }
  }

  private func finish() {
    saveBoxes()
    LayerLog.shared.write("done", "\(combo) hid \(cursor?.hidPosted ?? 0) fallback \(cursor?.fallbackSent ?? 0)")
    try? Data().write(to: URL(filePath: outDir + "/\(combo).done"))
    later(0.3) { NSApp.terminate(nil) }
  }
}

@main struct ProbeMacApp: App {
  @NSApplicationDelegateAdaptor private var delegate: Delegate

  var body: some Scene {
    WindowGroup(options.string(forKey: "page") ?? "probe") {
      ProbeRoot(
        page: options.string(forKey: "page") ?? "fields",
        backdrop: options.string(forKey: "backdrop") ?? "plain",
        backdropImage: options.string(forKey: "backdropImage") ?? "",
        state: sharedState)
    }
    .windowResizability(.contentSize)
  }
}
