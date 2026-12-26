import SwiftUI
import UIKit

// Full-spectrum iOS 26 / iPadOS 26 control probe pages, compiled into the Motion target so they share
// its Log, 60 Hz Clock (LAYERS) and refraction.png backdrop infrastructure.
// Pages: probe-fields, probe-buttons-all, probe-controls-all, probe-overlays-all,
// probe-overlays-popover, probe-overlays-sheet, probe-overlays-alert, probe-overlays-dialog.
// Every page honours -scheme light|dark and -backdrop plain|grey|refraction (plain is handled in MotionApp).
// ProbeAllTouch.swift drives them and finds each control by its .accessibilityIdentifier.

private struct ClearFormBackground: ViewModifier {
  func body(content: Content) -> some View {
    content
      .scrollContentBackground(.hidden)
      .background(Color.clear)
  }
}

private struct InputPage: View {
  @State private var name = "Alex"
  @State private var empty = ""
  @State private var email = "alex@example.com"
  @State private var password = "password"
  @State private var formPassword = "password"
  @State private var note = "First line\nSecond line"
  @State private var formNote = "Form editor text"
  @State private var search = ""
  @State private var count = 3
  @State private var date = Date(timeIntervalSince1970: 1_768_478_400)
  @State private var choice = 1
  @State private var expanded = false
  @State private var on = true

  var body: some View {
    NavigationStack {
      VStack(spacing: 8) {
        HStack(spacing: 12) {
          TextField("Rounded", text: $empty)
            .textFieldStyle(.roundedBorder)
            .accessibilityIdentifier("tf-rounded")
          SecureField("Secure", text: $password)
            .textFieldStyle(.roundedBorder)
            .accessibilityIdentifier("sf-rounded")
        }
        HStack(spacing: 12) {
          TextField("Plain", text: $name)
            .textFieldStyle(.plain)
            .accessibilityIdentifier("tf-plain")
          TextField("Disabled", text: $name)
            .textFieldStyle(.roundedBorder)
            .disabled(true)
            .accessibilityIdentifier("tf-disabled")
        }
        TextEditor(text: $note)
          .frame(height: 54)
          .accessibilityIdentifier("editor-standalone")

        Form {
          Section {
            TextField("Form Name", text: $email)
              .accessibilityIdentifier("tf-form")
            SecureField("Form Pass", text: $formPassword)
              .accessibilityIdentifier("sf-form")
            TextEditor(text: $formNote)
              .frame(height: 52)
              .accessibilityIdentifier("editor-form")
            Stepper("Stepper \(count)", value: $count)
              .accessibilityIdentifier("stepper")
            DatePicker("Date", selection: $date, displayedComponents: .date)
              .datePickerStyle(.compact)
              .accessibilityIdentifier("date-picker")
            Picker("Picker", selection: $choice) {
              Text("One").tag(1)
              Text("Two").tag(2)
              Text("Three").tag(3)
            }
            .pickerStyle(.menu)
            .accessibilityIdentifier("picker-menu")
            DisclosureGroup("Disclosure", isExpanded: $expanded) {
              Text("Disclosure body")
            }
            .accessibilityIdentifier("disclosure")
            LabeledContent("Labeled", value: "Value")
              .accessibilityIdentifier("labeled-content")
            Toggle("Switch Row", isOn: $on)
              .accessibilityIdentifier("form-toggle")
          } header: {
            Text("Form Rows")
          }
        }
        .modifier(ClearFormBackground())
      }
      .padding(.horizontal, 16)
      .navigationTitle("Fields")
      .navigationBarTitleDisplayMode(.inline)
      .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search")
      .containerBackground(.clear, for: .navigation)
    }
  }
}

private struct ButtonsPage: View {
  @State private var toggleOff = false
  @State private var toggleOn = true

  var body: some View {
    VStack(spacing: 26) {
      HStack(spacing: 14) {
        Button("Glass") {}
          .buttonStyle(.glass)
          .accessibilityIdentifier("btn-glass")
        Button("Prominent") {}
          .buttonStyle(.glassProminent)
          .accessibilityIdentifier("btn-glass-prominent")
        Button("Clear") {}
          .buttonStyle(.glass(.clear))
          .accessibilityIdentifier("btn-glass-clear")
      }

      HStack(spacing: 14) {
        Button("Bordered") {}
          .buttonStyle(.bordered)
          .accessibilityIdentifier("btn-bordered")
        Button("B Prominent") {}
          .buttonStyle(.borderedProminent)
          .accessibilityIdentifier("btn-bordered-prominent")
        Button("Borderless") {}
          .buttonStyle(.borderless)
          .accessibilityIdentifier("btn-borderless")
      }

      HStack(spacing: 14) {
        Button("Plain") {}
          .buttonStyle(.plain)
          .accessibilityIdentifier("btn-plain")
        Button("Delete", role: .destructive) {}
          .buttonStyle(.bordered)
          .accessibilityIdentifier("btn-dest-bordered")
        Button("Erase", role: .destructive) {}
          .buttonStyle(.glass)
          .accessibilityIdentifier("btn-dest-glass")
      }

      HStack(spacing: 14) {
        Button("Off Bord") {}
          .buttonStyle(.bordered)
          .disabled(true)
          .accessibilityIdentifier("btn-disabled-bordered")
        Button("Off Glass") {}
          .buttonStyle(.glass)
          .disabled(true)
          .accessibilityIdentifier("btn-disabled-glass")
        Button("Icon", systemImage: "plus") {}
          .buttonStyle(.glass)
          .labelStyle(.iconOnly)
          .buttonBorderShape(.circle)
          .accessibilityIdentifier("btn-icon-glass")
      }

      HStack(spacing: 16) {
        Toggle("Bold", systemImage: "bold", isOn: $toggleOff)
          .toggleStyle(.button)
          .buttonStyle(.bordered)
          .accessibilityIdentifier("toggle-btn-bordered")
        Toggle("Italic", systemImage: "italic", isOn: $toggleOn)
          .toggleStyle(.button)
          .buttonStyle(.glass)
          .accessibilityIdentifier("toggle-btn-glass")
      }

      // Neighbours at exact 8 pt and 24 pt gaps: spillover / bleed during a hold or hover is measured here.
      HStack(spacing: 0) {
        Button("Hold8") {}.accessibilityIdentifier("nbr-src-8")
        Button("N8") {}.padding(.leading, 8).accessibilityIdentifier("nbr-8")
        Button("N24") {}.padding(.leading, 24).accessibilityIdentifier("nbr-24")
      }
      .buttonStyle(.glass)
      .accessibilityIdentifier("neighbor-glass-group")
    }
    .controlSize(.large)
    .padding(.horizontal, 16)
    .padding(.top, 24)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
  }
}

private struct ControlsPage: View {
  @State private var on = true
  @State private var off = false
  @State private var value = 0.45
  @State private var choice = 1
  @State private var date = Date(timeIntervalSince1970: 1_768_478_400)

  var body: some View {
    VStack(spacing: 26) {
      HStack(spacing: 40) {
        Toggle("On", isOn: $on)
          .accessibilityIdentifier("switch-on")
        Toggle("Off", isOn: $off)
          .accessibilityIdentifier("switch-off")
      }
      Slider(value: $value)
        .accessibilityIdentifier("slider")
      Picker("Segments", selection: $choice) {
        Text("One").tag(1)
        Text("Two").tag(2)
        Text("Three").tag(3)
      }
      .pickerStyle(.segmented)
      .accessibilityIdentifier("picker-segmented")
      Picker("Menu", selection: $choice) {
        Text("One").tag(1)
        Text("Two").tag(2)
        Text("Three").tag(3)
      }
      .pickerStyle(.menu)
      .accessibilityIdentifier("picker-menu")
      HStack(spacing: 32) {
        ProgressView(value: 0.45)
          .frame(width: 180)
          .accessibilityIdentifier("progress-linear")
        ProgressView()
          .accessibilityIdentifier("progress-circular")
      }
      HStack(spacing: 32) {
        Gauge(value: 0.45) { Text("G") }
          .gaugeStyle(.linearCapacity)
          .frame(width: 140)
          .accessibilityIdentifier("gauge-linear")
        Gauge(value: 0.45) { Text("G") }
          .gaugeStyle(.accessoryCircular)
          .accessibilityIdentifier("gauge-circular")
      }
      DatePicker("Date", selection: $date, displayedComponents: .date)
        .datePickerStyle(.compact)
        .accessibilityIdentifier("date-picker")
      HStack(spacing: 16) {
        Button("Glass", systemImage: "star") {}.buttonStyle(.glass).accessibilityIdentifier("ctrl-glass")
        Button("Bordered") {}.buttonStyle(.bordered).accessibilityIdentifier("ctrl-bordered")
      }
    }
    .padding(.horizontal, 24)
    .padding(.top, 40)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
  }
}

private struct OverlaysPage: View {
  let initialOverlay: String
  @State private var popoverOpen = false
  @State private var sheetOpen = false
  @State private var alertOpen = false
  @State private var dialogOpen = false
  @State private var tab = 1
  @State private var popText = "Inside"
  @State private var sheetText = "Sheet text"
  @State private var switchOn = true

  var body: some View {
    TabView(selection: $tab) {
      Tab("One", systemImage: "house", value: 1) {
        NavigationStack {
          Form {
            Section("Actions") {
              Button("Open Popover") { popoverOpen = true }
                .accessibilityIdentifier("open-popover")
              Button("Open Alert") { alertOpen = true }
                .accessibilityIdentifier("open-alert")
              Button("Open Dialog") { dialogOpen = true }
                .accessibilityIdentifier("open-dialog")
              Button("Open Sheet") { sheetOpen = true }
                .accessibilityIdentifier("open-sheet")
            }
            Section("Rows") {
              Text("List Row One")
                .accessibilityIdentifier("list-row-1")
              Text("List Row Two")
                .accessibilityIdentifier("list-row-2")
              Label("Context Target", systemImage: "photo")
                .accessibilityIdentifier("context-target")
                .contextMenu {
                  Button("Copy", systemImage: "doc.on.doc") {}
                  Button("Share", systemImage: "square.and.arrow.up") {}
                  Button("Delete", systemImage: "trash", role: .destructive) {}
                }
              Menu {
                Button("Menu One") {}
                Button("Menu Two") {}
                Button("Delete", role: .destructive) {}
              } label: {
                Label("Menu", systemImage: "ellipsis.circle")
              }
              .accessibilityIdentifier("menu-trigger")
              Toggle("Row Switch", isOn: $switchOn)
                .accessibilityIdentifier("list-switch")
            }
          }
          .modifier(ClearFormBackground())
          .navigationTitle("Overlays")
          .navigationBarTitleDisplayMode(.inline)
          .containerBackground(.clear, for: .navigation)
          .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
              Button("Share", systemImage: "square.and.arrow.up") {}
                .accessibilityIdentifier("toolbar-share")
              Button("Add", systemImage: "plus") {}
                .accessibilityIdentifier("toolbar-add")
              Button("Done") {}
                .accessibilityIdentifier("toolbar-done")
            }
          }
        }
      }
      Tab("Two", systemImage: "star", value: 2) { Color.clear }
      Tab("Three", systemImage: "person", value: 3) { Color.clear }
    }
    .background(Color.clear)
    .popover(isPresented: $popoverOpen) {
      VStack(spacing: 16) {
        Text("Popover Title").font(.headline).accessibilityIdentifier("popover-body")
        TextField("Popover Field", text: $popText)
          .textFieldStyle(.roundedBorder)
          .accessibilityIdentifier("popover-field")
        HStack(spacing: 14) {
          Button("Glass") {}.buttonStyle(.glass).accessibilityIdentifier("popover-glass")
          Button("Action") {}.buttonStyle(.bordered).accessibilityIdentifier("popover-button")
        }
      }
      .padding(20)
      .frame(width: 300)
      .presentationCompactAdaptation(.popover)
    }
    .sheet(isPresented: $sheetOpen) {
      NavigationStack {
        Form {
          TextField("Sheet Field", text: $sheetText)
            .accessibilityIdentifier("sheet-field")
          Button("Sheet Glass") {}.buttonStyle(.glass).accessibilityIdentifier("sheet-glass")
          Button("Sheet Bordered") {}.buttonStyle(.bordered).accessibilityIdentifier("sheet-button")
        }
        .navigationTitle("Sheet")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .confirmationAction) { Button("Done") { sheetOpen = false } }
        }
      }
      .presentationDetents([.medium])
      .presentationDragIndicator(.visible)
    }
    .alert("Delete Item?", isPresented: $alertOpen) {
      Button("Cancel", role: .cancel) {}
      Button("Continue") {}
      Button("Delete", role: .destructive) {}
    } message: {
      Text("Alert message")
    }
    .confirmationDialog("Choose Action", isPresented: $dialogOpen, titleVisibility: .visible) {
      Button("Action One") {}
      Button("Action Two") {}
      Button("Delete", role: .destructive) {}
      Button("Cancel", role: .cancel) {}
    }
    .task {
      Log.add("page", "probe-overlays-all \(initialOverlay)")
      guard !initialOverlay.isEmpty else { return }
      try? await Task.sleep(for: .milliseconds(700))
      switch initialOverlay {
      case "popover": popoverOpen = true
      case "sheet": sheetOpen = true
      case "alert": alertOpen = true
      case "dialog": dialogOpen = true
      default: break
      }
    }
  }
}

struct ProbeAllRoot: View {
  let name: String

  var body: some View {
    switch name {
    case "probe-fields": InputPage()
    case "probe-buttons-all": ButtonsPage()
    case "probe-controls-all": ControlsPage()
    case "probe-overlays-popover": OverlaysPage(initialOverlay: "popover")
    case "probe-overlays-sheet": OverlaysPage(initialOverlay: "sheet")
    case "probe-overlays-alert": OverlaysPage(initialOverlay: "alert")
    case "probe-overlays-dialog": OverlaysPage(initialOverlay: "dialog")
    default: OverlaysPage(initialOverlay: "")
    }
  }
}
