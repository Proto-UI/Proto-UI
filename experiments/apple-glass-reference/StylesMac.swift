import AppKit
import SwiftUI

// Shows the parts of macOS as apps use them, without any styling of our own.
// Launch arguments: -out DIRECTORY -page NAME -scheme light|dark. The names are the cases of Page.

private let options = UserDefaults.standard

/// Also runs while a menu or a modal alert is open.
@MainActor private func later(_ seconds: Double, _ work: @escaping @MainActor () -> Void) {
  RunLoop.main.add(
    Timer(timeInterval: seconds, repeats: false) { _ in MainActor.assumeIsolated { work() } }, forMode: .common)
}

/// One line of JSON per view of every window, with places on the screen from its top left corner.
@MainActor private func describe() -> Data {
  var lines: [String] = []
  func round(_ value: CGFloat) -> Double { abs(value) < 1e9 ? (Double(value) * 100).rounded() / 100 : -1 }
  func add(_ values: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: values, options: .sortedKeys) {
      lines.append(String(decoding: data, as: UTF8.self))
    }
  }
  let height = NSScreen.screens[0].frame.height
  func box(_ rect: NSRect) -> [Double] {
    [round(rect.minX), round(height - rect.maxY), round(rect.width), round(rect.height)]
  }
  func hex(_ color: NSColor, _ view: NSView) -> String {
    var text = ""
    view.effectiveAppearance.performAsCurrentDrawingAppearance {
      if let c = color.usingColorSpace(.sRGB) {
        let level = { (value: CGFloat) in Int((min(max(value, 0), 1) * 255).rounded()) }
        text = String(
          format: "#%02x%02x%02x %.3f", level(c.redComponent), level(c.greenComponent), level(c.blueComponent),
          Double(c.alphaComponent))
      }
    }
    return text
  }
  func visit(_ view: NSView, _ depth: Int) {
    guard !view.isHiddenOrHasHiddenAncestor, let window = view.window else { return }
    var values: [String: Any] = [
      "class": "\(type(of: view))", "depth": depth,
      "frame": box(window.convertToScreen(view.convert(view.alignmentRect(forFrame: view.bounds), to: nil))),
    ]
    if let radius = view.layer?.cornerRadius, radius > 0 { values["radius"] = round(radius) }
    if let control = view as? NSControl {
      values["size"] = control.controlSize.rawValue
      values["enabled"] = control.isEnabled
      if let font = control.font {
        values["points"] = round(font.pointSize)
        values["font"] = font.fontName
      }
    }
    if let field = view as? NSTextField {
      values["text"] = field.stringValue
      if let color = field.textColor { values["color"] = hex(color, field) }
    }
    if let button = view as? NSButton {
      values["text"] = button.title
      values["bezel"] = button.bezelStyle.rawValue
    }
    add(values)
    view.subviews.forEach { visit($0, depth + 1) }
  }
  for window in NSApp.windows where window.isVisible {
    add([
      "window": "\(type(of: window))", "title": window.title, "frame": box(window.frame), "key": window.isKeyWindow,
      "scale": Double(window.backingScaleFactor),
    ])
    if let view = window.contentView?.superview ?? window.contentView { visit(view, 1) }
  }
  return Data((lines.joined(separator: "\n") + "\n").utf8)
}

/// The mode with two pixels per point, if the display has one.
@MainActor private func sharpen() {
  let display = CGMainDisplayID()
  let all = [kCGDisplayShowDuplicateLowResolutionModes: true] as CFDictionary
  let modes = (CGDisplayCopyAllDisplayModes(display, all) as? [CGDisplayMode]) ?? []
  let sharp = modes.filter { $0.pixelWidth == 2 * $0.width && $0.width >= 900 }.max { $0.width < $1.width }
  print("modes", modes.map { "\($0.width)x\($0.height)@\($0.pixelWidth / max($0.width, 1))" }, "taken", sharp != nil)
  if let sharp { print("result", CGDisplaySetDisplayMode(display, sharp, nil).rawValue) }
}

@MainActor private final class Delegate: NSObject, NSApplicationDelegate {
  private var cover: NSWindow?

  func applicationDidFinishLaunching(_ notification: Notification) {
    NSApp.setActivationPolicy(.regular)
    sharpen()
    let dark = options.string(forKey: "scheme") == "dark"
    NSApp.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
    // A plain area behind the windows, so that shadows and glass do not show the picture of the desktop.
    later(0.4) {
      let screen = NSScreen.screens[0].frame
      let cover = NSWindow(contentRect: screen, styleMask: [.borderless], backing: .buffered, defer: false)
      cover.isReleasedWhenClosed = false
      cover.backgroundColor = NSColor(srgbRed: dark ? 0.16 : 0.8, green: dark ? 0.18 : 0.83, blue: dark ? 0.2 : 0.86, alpha: 1)
      cover.orderBack(nil)
      self.cover = cover
      NSApp.activate(ignoringOtherApps: true)
      for window in NSApp.windows where window !== cover && window.canBecomeKey {
        window.center()
        window.makeKeyAndOrderFront(nil)
      }
    }
    later(3) {
      let out = URL(filePath: options.string(forKey: "out") ?? "/tmp").appending(path: "ready")
      try? describe().write(to: out)
    }
  }
}

/// An AppKit part in its own size.
private struct Native: NSViewRepresentable {
  var width: CGFloat?
  var opens = false
  let make: @MainActor () -> NSView

  init(width: CGFloat? = nil, opens: Bool = false, _ make: @escaping @MainActor () -> NSView) {
    self.width = width
    self.opens = opens
    self.make = make
  }

  func makeNSView(context: Context) -> NSView {
    let view = make()
    if opens, let control = view as? NSControl { later(1.5) { control.performClick(nil) } }
    return view
  }
  func updateNSView(_ view: NSView, context: Context) {}
  func sizeThatFits(_ proposal: ProposedViewSize, nsView: NSView, context: Context) -> CGSize? {
    let size = nsView.fittingSize
    return CGSize(width: width ?? size.width, height: size.height)
  }
}

@MainActor private func sampleMenu() -> NSMenu {
  let menu = NSMenu()
  func add(_ title: String, _ symbol: String?, _ key: String = "") -> NSMenuItem {
    let item = NSMenuItem(title: title, action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: key)
    if let symbol { item.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil) }
    menu.addItem(item)
    return item
  }
  _ = add("New", "square.and.pencil", "n")
  _ = add("Duplicate", "plus.square.on.square", "d")
  menu.addItem(.separator())
  add("Show Titles", nil).state = .on
  let more = add("Sort By", nil)
  more.submenu = NSMenu()
  more.submenu?.addItem(withTitle: "Name", action: nil, keyEquivalent: "")
  menu.addItem(.sectionHeader(title: "Section"))
  menu.autoenablesItems = false
  add("Not Available", nil).isEnabled = false
  menu.addItem(.separator())
  _ = add("Delete", "trash")
  return menu
}

private struct FormPage: View {
  let grouped: Bool
  @State private var name = "Alex Morgan"
  @State private var empty = ""
  @State private var note = "The first line of a note."
  @State private var on = true
  @State private var count = 2
  @State private var level = 0.4
  @State private var choice = 1
  @State private var date = Date(timeIntervalSince1970: 1_768_478_400)

  private func picker(_ title: String) -> some View {
    Picker(title, selection: $choice) {
      Text("One").tag(1)
      Text("Two").tag(2)
      Text("Three").tag(3)
    }
  }

  @ViewBuilder private var content: some View {
    Section {
      TextField("Name", text: $name)
      TextField("Email", text: $empty, prompt: Text("name@example.com"))
      SecureField("Password", text: $name)
    } header: {
      Text("Account")
    } footer: {
      Text("Your email address is only used to sign in.")
    }
    Section {
      Toggle("Toggle", isOn: $on)
      Stepper("Stepper: \(count)", value: $count)
      Slider(value: $level) { Text("Slider") }
      picker("Menu")
      picker("Segments").pickerStyle(.segmented)
      picker("Radio").pickerStyle(.radioGroup)
      DatePicker("Date", selection: $date)
      LabeledContent("Button") { Button("Change…") {} }
    }
  }

  var body: some View {
    if grouped {
      Form { content }.formStyle(.grouped).frame(width: 520, height: 640)
    } else {
      Form { content }.formStyle(.columns).padding(20).frame(width: 520)
    }
  }
}

private struct FieldsPage: View {
  let focus: Bool
  @State private var empty = ""
  @State private var text = "Text"
  @FocusState private var focused: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      TextField("Placeholder", text: $empty)
      TextField("Placeholder", text: $text).focused($focused)
      TextField("Placeholder", text: $text).disabled(true)
      TextField("Large", text: $text).controlSize(.large)
      TextField("Square", text: $text).textFieldStyle(.squareBorder)
      TextField("Plain", text: $text).textFieldStyle(.plain)
      SecureField("Password", text: $text)
      Native(width: 300) {
        let field = NSSearchField()
        field.placeholderString = "Search"
        return field
      }
      Native(width: 300) {
        let box = NSComboBox()
        box.addItems(withObjectValues: ["One", "Two", "Three"])
        box.selectItem(at: 0)
        return box
      }
      Native(width: 300) {
        let field = NSTokenField()
        field.objectValue = ["One", "Two"]
        return field
      }
      TextEditor(text: $text).frame(height: 60)
    }
    .frame(width: 300).padding(24)
    .onAppear { later(1) { focused = focus } }
  }
}

private struct ChoicesPage: View {
  @State private var on = true
  @State private var off = false
  @State private var choice = 1
  @State private var count = 2.0

  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      HStack(spacing: 20) {
        Toggle("Off", isOn: $off)
        Toggle("On", isOn: $on)
        Native {
          let box = NSButton(checkboxWithTitle: "Mixed", target: nil, action: nil)
          box.allowsMixedState = true
          box.state = .mixed
          return box
        }
        Toggle("Disabled", isOn: $on).disabled(true)
      }
      Picker("", selection: $choice) {
        Text("One").tag(1)
        Text("Two").tag(2)
        Text("Three").tag(3)
      }
      .pickerStyle(.radioGroup).labelsHidden()
      HStack(spacing: 20) {
        Toggle("Switch", isOn: $on).toggleStyle(.switch)
        Toggle("Off", isOn: $off).toggleStyle(.switch)
        Toggle("Small", isOn: $on).toggleStyle(.switch).controlSize(.small)
      }
      HStack(spacing: 20) {
        Picker("Pop-up", selection: $choice) {
          Text("One").tag(1)
          Text("Two").tag(2)
        }
        .fixedSize()
        Menu("Pull-down") { Button("One") {} }.fixedSize()
        Stepper("Stepper", value: $count)
      }
      Slider(value: $count, in: 0...4)
      Slider(value: $count, in: 0...4, step: 1)
      Picker("", selection: $choice) {
        Text("One").tag(1)
        Text("Two").tag(2)
        Text("Three").tag(3)
      }
      .pickerStyle(.segmented).labelsHidden()
      HStack(spacing: 20) {
        Toggle("Bold", systemImage: "bold", isOn: $on).toggleStyle(.button)
        Toggle("Italic", systemImage: "italic", isOn: $off).toggleStyle(.button)
      }
    }
    .frame(width: 380).padding(24)
  }
}

private struct DatesPage: View {
  @State private var date = Date(timeIntervalSince1970: 1_768_478_400)
  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      DatePicker("Compact", selection: $date).datePickerStyle(.compact)
      DatePicker("Stepper", selection: $date).datePickerStyle(.stepperField)
      DatePicker("Field", selection: $date).datePickerStyle(.field)
      DatePicker("Graphical", selection: $date).datePickerStyle(.graphical)
    }
    .padding(24)
  }
}

private struct DisclosurePage: View {
  @State private var open = true
  @State private var closed = false
  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      DisclosureGroup("Closed", isExpanded: $closed) { Text("Content") }
      DisclosureGroup("Open", isExpanded: $open) {
        VStack(alignment: .leading) {
          Text("First")
          Text("Second")
        }
      }
      GroupBox("Group") { Text("Content").frame(maxWidth: .infinity, alignment: .leading) }
      Native {
        let button = NSButton(title: "", target: nil, action: nil)
        button.setButtonType(.pushOnPushOff)
        button.bezelStyle = .disclosure
        return button
      }
      Form {
        DisclosureGroup("In a Form", isExpanded: $open) { LabeledContent("Label", value: "Value") }
      }
      .formStyle(.grouped).frame(height: 150)
    }
    .frame(width: 380).padding(24)
  }
}

private struct ProgressPage: View {
  var body: some View {
    VStack(alignment: .leading, spacing: 18) {
      ProgressView("Loading", value: 0.4)
      ProgressView(value: 0.4).controlSize(.small)
      HStack(spacing: 30) {
        ProgressView()
        ProgressView().controlSize(.small)
        ProgressView(value: 0.4).progressViewStyle(.circular)
      }
      Gauge(value: 0.4) { Text("Gauge") }
      Native(width: 200) {
        let level = NSLevelIndicator()
        level.levelIndicatorStyle = .continuousCapacity
        level.maxValue = 10
        level.doubleValue = 4
        return level
      }
      Native(width: 200) {
        let level = NSLevelIndicator()
        level.levelIndicatorStyle = .discreteCapacity
        level.maxValue = 5
        level.warningValue = 3
        level.criticalValue = 5
        level.doubleValue = 4
        return level
      }
      Native {
        let level = NSLevelIndicator()
        level.levelIndicatorStyle = .rating
        level.maxValue = 5
        level.doubleValue = 3
        return level
      }
    }
    .frame(width: 320).padding(24)
  }
}

private struct ButtonsPage: View {
  private let sizes: [ControlSize] = [.mini, .small, .regular, .large, .extraLarge]
  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      ForEach(sizes.indices, id: \.self) { index in
        HStack(spacing: 12) {
          Button("Push") {}
          Button("Default") {}.buttonStyle(.borderedProminent)
          Button("Delete", role: .destructive) {}
          Button("Off") {}.disabled(true)
          Button("Glass") {}.buttonStyle(.glass)
          Button("Filled") {}.buttonStyle(.glassProminent)
          Button("Add", systemImage: "plus") {}.labelStyle(.iconOnly).buttonStyle(.glass).buttonBorderShape(.circle)
          Button("Plain") {}.buttonStyle(.borderless)
          Button("Link") {}.buttonStyle(.link)
        }
        .controlSize(sizes[index])
      }
      HelpLink {}
    }
    .padding(24)
  }
}

private struct SegmentsPage: View {
  @State private var choice = 1
  private var parts: some View {
    Picker("", selection: $choice) {
      Text("One").tag(1)
      Text("Two").tag(2)
      Text("Three").tag(3)
    }
    .labelsHidden()
  }
  var body: some View {
    VStack(spacing: 20) {
      parts.pickerStyle(.segmented)
      parts.pickerStyle(.segmented).controlSize(.large)
      parts.pickerStyle(.palette)
      TabView {
        Tab("General", systemImage: "gearshape") { Text("General").frame(width: 300, height: 100) }
        Tab("Privacy", systemImage: "hand.raised") { Text("Privacy") }
      }
    }
    .frame(width: 380).padding(24)
  }
}

private struct Row: Identifiable {
  let id: Int
  let name: String
  let kind: String
}

private struct TablePage: View {
  @State private var chosen: Set<Int> = [2]
  private let rows = [
    Row(id: 1, name: "Report", kind: "Document"), Row(id: 2, name: "Photo", kind: "Picture"),
    Row(id: 3, name: "Song", kind: "Audio"), Row(id: 4, name: "Clip", kind: "Film"),
  ]
  var body: some View {
    Table(rows, selection: $chosen) {
      TableColumn("Name", value: \.name)
      TableColumn("Kind", value: \.kind)
    }
    .frame(width: 460, height: 240)
  }
}

private struct SidebarPage: View {
  let search: Bool
  @State private var chosen: String? = "Inbox"
  @State private var text = "re"
  @State private var active = true

  var body: some View {
    let split = NavigationSplitView {
      List(selection: $chosen) {
        Section("Mail") {
          Label("Inbox", systemImage: "tray").badge(3).tag("Inbox")
          Label("Sent", systemImage: "paperplane").tag("Sent")
        }
        Section("Folders") { Label("Work", systemImage: "folder").tag("Work") }
      }
      .navigationSplitViewColumnWidth(200)
    } detail: {
      List(["First", "Second", "Third"], id: \.self) { Text($0) }
        .navigationTitle("Inbox")
        .toolbar {
          ToolbarItemGroup {
            Button("Reply", systemImage: "arrowshape.turn.up.left") {}
            Button("Archive", systemImage: "archivebox") {}
          }
          ToolbarSpacer(.fixed)
          ToolbarItem { Button("New", systemImage: "square.and.pencil") {} }
        }
    }
    .frame(width: 760, height: 380)
    if search {
      split.searchable(text: $text, isPresented: $active, prompt: "Search").searchSuggestions {
        Text("Report").searchCompletion("Report")
        Text("Receipt").searchCompletion("Receipt")
      }
    } else {
      split
    }
  }
}

private struct SmallForm: View {
  @State private var on = true
  @State private var text = ""
  @State private var size = 1
  var body: some View {
    Form {
      TextField("Title", text: $text)
      Toggle("Show Titles", isOn: $on)
      Picker("Size", selection: $size) {
        Text("Small").tag(1)
        Text("Large").tag(2)
      }
    }
  }
}

/// Opens one dialog, sheet or popover shortly after the window appears.
private struct Presented: View {
  let name: String
  @State private var open = false
  @State private var text = ""

  private func shows(_ page: String) -> Binding<Bool> {
    Binding(get: { open && name == page }, set: { if !$0 { open = false } })
  }

  var body: some View {
    VStack {
      Text("Window").font(.title2)
      Button("Options") {}.popover(isPresented: shows("popover"), arrowEdge: .bottom) {
        SmallForm().padding(16).frame(width: 260)
      }
    }
    .frame(width: 620, height: 420)
    .alert("Update Installed", isPresented: shows("alert-1")) {
      Button("OK") {}
    } message: {
      Text("The new version is ready to use.")
    }
    .alert("Delete This Note?", isPresented: shows("alert-2")) {
      Button("Delete", role: .destructive) {}
      Button("Cancel", role: .cancel) {}
    } message: {
      Text("You can’t undo this action.")
    }
    .alert("Save Changes?", isPresented: shows("alert-3")) {
      Button("Save") {}
      Button("Don’t Save", role: .destructive) {}
      Button("Cancel", role: .cancel) {}
    } message: {
      Text("Your changes are lost if you don’t save them.")
    }
    .alert("New Folder", isPresented: shows("alert-field")) {
      TextField("Name", text: $text)
      Button("Create") {}
      Button("Cancel", role: .cancel) {}
    } message: {
      Text("Enter a name for this folder.")
    }
    .confirmationDialog("Delete the photo?", isPresented: shows("dialog")) {
      Button("Delete from Album") {}
      Button("Delete Photo", role: .destructive) {}
      Button("Cancel", role: .cancel) {}
    }
    .sheet(isPresented: shows("sheet")) {
      NavigationStack {
        SmallForm().formStyle(.grouped)
          .navigationTitle("New Event")
          .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Cancel") {} }
            ToolbarItem(placement: .confirmationAction) { Button("Add") {} }
          }
      }
      .frame(width: 400, height: 240)
    }
    .onAppear {
      later(1.2) {
        open = true
        if name == "alert-app" {
          let alert = NSAlert()
          alert.messageText = "Empty the Trash?"
          alert.informativeText = "You can’t undo this action."
          alert.addButton(withTitle: "Empty Trash").hasDestructiveAction = true
          alert.addButton(withTitle: "Cancel")
          alert.showsSuppressionButton = true
          alert.showsHelp = true
          alert.runModal()
        }
      }
    }
  }
}

private struct MenuPage: View {
  var body: some View {
    Text("Window").frame(width: 520, height: 420).onAppear {
      later(1.5) {
        guard let window = NSApp.keyWindow, let view = window.contentView else { return }
        sampleMenu().popUp(positioning: nil, at: NSPoint(x: 120, y: view.isFlipped ? 60 : 360), in: view)
      }
    }
  }
}

/// A menu with the rows of the website's menu bar demo, over the wallpaper or a plain window, first row pointed at.
private struct PointedMenu: View {
  let plain: Bool
  var short = false
  var body: some View {
    Backdrop(plain: plain).frame(width: 520, height: 420).onAppear {
      let menu = NSMenu()
      menu.autoenablesItems = false
      menu.addItem(withTitle: "New Tab", action: nil, keyEquivalent: "t")
      menu.addItem(withTitle: "New Window", action: nil, keyEquivalent: "n")
      if !short {
        menu.addItem(withTitle: "New Private Window", action: nil, keyEquivalent: "").isEnabled = false
        menu.addItem(.separator())
        menu.addItem(withTitle: "Print…", action: nil, keyEquivalent: "p")
      }
      later(1.5) {
        guard let window = NSApp.keyWindow, let view = window.contentView else { return }
        let place = NSPoint(x: 120, y: view.isFlipped ? 100 : 320)
        let screen = window.convertPoint(toScreen: view.convert(place, to: nil))
        let top = NSScreen.screens[0].frame.height - screen.y
        for step in 0..<6 {
          later(0.4 + Double(step) * 0.05) {
            let at = CGPoint(x: screen.x + 40 + CGFloat(step) * 2, y: top + 17)
            CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: at, mouseButton: .left)?
              .post(tap: .cghidEventTap)
          }
        }
        menu.popUp(positioning: nil, at: place, in: view)
      }
    }
  }
}

private struct Backdrop: View {
  let plain: Bool
  /// The picture with hard edges tells the blur and the bend of the glass, which the wallpaper is too smooth for.
  private var picture: NSImage? { options.string(forKey: "picture").flatMap(NSImage.init(contentsOfFile:)) }
  var body: some View {
    if plain {
      Color.clear
    } else if options.string(forKey: "page")?.hasSuffix("busy") == true, let picture {
      Color.clear.overlay(alignment: .topLeading) { Image(nsImage: picture).interpolation(.none) }.clipped()
    } else {
      Wallpaper(dark: options.string(forKey: "scheme") == "dark")
    }
  }
}

/// A pop-up button with a tick and two sections with a header, open.
private struct SectionedPopUp: View {
  let plain: Bool
  var body: some View {
    Native(width: 192, opens: true) {
      let button = NSPopUpButton()
      button.removeAllItems()
      button.menu?.addItem(.sectionHeader(title: "Fruits"))
      button.addItems(withTitles: ["Apple", "Banana", "Blueberry"])
      button.menu?.addItem(.separator())
      button.menu?.addItem(.sectionHeader(title: "Vegetables"))
      button.addItems(withTitles: ["Carrot", "Broccoli", "Spinach"])
      button.selectItem(withTitle: "Apple")
      return button
    }
    .frame(width: 520, height: 420)
    .background { Backdrop(plain: plain) }
  }
}

/// A popover over the picture with hard edges, to see whether its glass is that of a menu.
private struct BusyPopover: View {
  @State private var open = false
  var body: some View {
    Button("Options") {}
      .popover(isPresented: $open, arrowEdge: .bottom) { Text("Popover").frame(width: 220, height: 140) }
      .padding(.top, 40)
      .frame(width: 520, height: 420, alignment: .top)
      .background { Backdrop(plain: false) }
      .onAppear { later(1.5) { open = true } }
  }
}

private struct HelpPage: View {
  var body: some View {
    Button("Point Here") {}.help("Shows what this button does")
      .frame(width: 420, height: 260)
      .onAppear {
        later(1) {
          guard let window = NSApp.keyWindow else { return }
          let height = NSScreen.screens[0].frame.height
          let middle = CGPoint(x: window.frame.midX, y: height - (window.frame.minY + 130))
          for step in 0..<6 {
            let place = CGPoint(x: middle.x - 12 + CGFloat(step) * 2, y: middle.y)
            CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: place, mouseButton: .left)?
              .post(tap: .cghidEventTap)
          }
        }
      }
  }
}

private struct Page: View {
  let name: String
  var body: some View {
    switch name {
    case "grouped": FormPage(grouped: true)
    case "columns": FormPage(grouped: false)
    case "fields": FieldsPage(focus: false)
    case "focus": FieldsPage(focus: true)
    case "choices": ChoicesPage()
    case "dates": DatesPage()
    case "disclosure": DisclosurePage()
    case "progress": ProgressPage()
    case "buttons": ButtonsPage()
    case "segments": SegmentsPage()
    case "table": TablePage()
    case "sidebar": SidebarPage(search: false)
    case "search": SidebarPage(search: true)
    case "menu": MenuPage()
    case "help": HelpPage()
    case "pointed": PointedMenu(plain: false)
    case "pointed-plain": PointedMenu(plain: true)
    case "pointed-busy": PointedMenu(plain: false)
    case "short-busy": PointedMenu(plain: false, short: true)
    case "sections-busy": SectionedPopUp(plain: false)
    case "popover-busy": BusyPopover()
    case "sections": SectionedPopUp(plain: false)
    case "sections-plain": SectionedPopUp(plain: true)
    case "popup":
      Native(opens: true) {
        let button = NSPopUpButton()
        button.addItems(withTitles: ["One", "Two", "Three"])
        button.selectItem(at: 1)
        return button
      }
      .frame(width: 420, height: 260)
    default: Presented(name: name)
    }
  }
}

@main struct StylesMacApp: App {
  @NSApplicationDelegateAdaptor private var delegate: Delegate

  var body: some Scene {
    WindowGroup("Styles") {
      Page(name: options.string(forKey: "page") ?? "grouped")
    }
    .windowResizability(.contentSize)
  }
}
