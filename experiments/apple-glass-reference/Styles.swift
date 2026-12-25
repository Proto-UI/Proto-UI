import SwiftUI
import UIKit

// Shows the parts of iOS as apps use them, without any styling of our own.
// Launch arguments: -page NAME -scheme light|dark. The names are the cases of Page.

/// The page behind dialogs, sheets and popovers.
private struct Account: View {
  @State private var name = "Alex Morgan"
  @State private var mail = ""
  @State private var on = true
  @State private var plan = 1

  var body: some View {
    Form {
      Section {
        TextField("Name", text: $name)
        TextField("Email", text: $mail)
      }
      Section("Notifications") {
        Toggle("Messages", isOn: $on)
        Picker("Sound", selection: $plan) {
          Text("Chime").tag(1)
          Text("Glass").tag(2)
        }
      }
      Section {
        Button("Sign Out", role: .destructive) {}
      }
    }
  }
}

private struct Fields: View {
  var focus = false
  var error = false
  var off = false
  @State private var empty = ""
  @State private var name = "Alex Morgan"
  @State private var password = "password"
  @State private var note = "The first line of a note.\nThe second line."
  @State private var on = true
  @State private var count = 2
  @State private var level = 0.4
  @FocusState private var focused: Bool

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Name", text: $name)
          TextField("Email", text: $empty).focused($focused)
          SecureField("Password", text: $password)
        } header: {
          Text("Account")
        } footer: {
          if error {
            Text("Enter an email address.").foregroundStyle(.red)
          } else {
            Text("Your email address is only used to sign in.")
          }
        }
        Section("Note") { TextEditor(text: $note).frame(height: 80) }
        Section {
          LabeledContent("Label", value: "Value")
          Toggle("Toggle", isOn: $on)
          Stepper("Stepper: \(count)", value: $count)
          Slider(value: $level) { Text("Slider") } minimumValueLabel: { Image(systemName: "speaker") } maximumValueLabel: {
            Image(systemName: "speaker.wave.3")
          }
          Button("Button") {}
          Button("Delete", role: .destructive) {}
        }
      }
      .disabled(off)
      .navigationTitle("Settings").navigationBarTitleDisplayMode(.inline)
    }
    .onAppear { if focus { focused = true } }
  }
}

private struct Pickers: View {
  @State private var choice = 1
  @State private var date = Date(timeIntervalSince1970: 1_768_478_400)
  @State private var open = true
  @State private var closed = false

  private func picker(_ title: String) -> some View {
    Picker(title, selection: $choice) {
      Text("One").tag(1)
      Text("Two").tag(2)
      Text("Three").tag(3)
    }
  }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          picker("Menu").pickerStyle(.menu)
          picker("Link").pickerStyle(.navigationLink)
          DatePicker("Date", selection: $date)
        }
        Section { picker("Segments").pickerStyle(.segmented) }
        Section("Inline") { picker("Inline").pickerStyle(.inline).labelsHidden() }
        Section {
          DisclosureGroup("Closed", isExpanded: $closed) { Text("Content") }
          DisclosureGroup("Open", isExpanded: $open) {
            Text("First")
            Text("Second")
          }
        }
      }
      .navigationTitle("Pickers").navigationBarTitleDisplayMode(.inline)
    }
  }
}

private struct Dates: View {
  let wheel: Bool
  @State private var date = Date(timeIntervalSince1970: 1_768_478_400)
  @State private var choice = 2

  var body: some View {
    Form {
      if wheel {
        Section { DatePicker("Date", selection: $date).datePickerStyle(.wheel).labelsHidden() }
        Section {
          Picker("Number", selection: $choice) { ForEach(1..<9, id: \.self) { Text("Row \($0)").tag($0) } }
            .pickerStyle(.wheel)
        }
      } else {
        Section { DatePicker("Date", selection: $date).datePickerStyle(.graphical) }
      }
    }
  }
}

/// The Toggle that looks like a button, off, on and disabled, in each style of button and in a toolbar.
private struct ButtonToggles: View {
  @State private var off = false
  @State private var on = true

  private func pair(_ style: some PrimitiveButtonStyle) -> some View {
    HStack(spacing: 12) {
      Toggle("Bold", systemImage: "bold", isOn: $off)
      Toggle("Bold", systemImage: "bold", isOn: $on)
      Toggle("Off", isOn: $off).disabled(true)
      Toggle("On", isOn: $on).disabled(true)
    }
    .toggleStyle(.button).buttonStyle(style)
  }

  private func icons(_ style: some PrimitiveButtonStyle) -> some View {
    HStack(spacing: 12) {
      Toggle("Bold", systemImage: "bold", isOn: $off)
      Toggle("Bold", systemImage: "bold", isOn: $on)
    }
    .toggleStyle(.button).labelStyle(.iconOnly).buttonStyle(style).buttonBorderShape(.circle)
  }

  var body: some View {
    NavigationStack {
      VStack(spacing: 16) {
        HStack(spacing: 12) {
          Toggle("Bold", systemImage: "bold", isOn: $off)
          Toggle("Bold", systemImage: "bold", isOn: $on)
        }
        .toggleStyle(.button)
        pair(.bordered)
        pair(.glass)
        pair(.glass).controlSize(.small)
        pair(.glass).controlSize(.large)
        HStack(spacing: 24) { icons(.bordered); icons(.glass) }
        Picker("", selection: .constant(1)) {
          Text("One").tag(1)
          Text("Two").tag(2)
          Text("Three").tag(3)
        }
        .pickerStyle(.segmented)
      }
      .padding(16)
      .toolbar {
        ToolbarItemGroup(placement: .topBarTrailing) {
          Toggle("Bold", systemImage: "bold", isOn: $on)
          Toggle("Italic", systemImage: "italic", isOn: $off)
        }
      }
    }
  }
}

private struct Buttons: View {
  private func row(_ title: String, _ size: ControlSize) -> some View {
    VStack(spacing: 10) {
      Text(title).font(.caption).foregroundStyle(.secondary)
      HStack(spacing: 10) {
        Button("Plain") {}.buttonStyle(.borderless)
        Button("Gray") {}.buttonStyle(.bordered).tint(.gray)
        Button("Tinted") {}.buttonStyle(.bordered)
        Button("Filled") {}.buttonStyle(.borderedProminent)
      }
      HStack(spacing: 10) {
        Button("Glass") {}.buttonStyle(.glass)
        Button("Filled") {}.buttonStyle(.glassProminent)
        Button("Add", systemImage: "plus") {}.buttonStyle(.glass).labelStyle(.iconOnly).buttonBorderShape(.circle)
        Button("Off") {}.buttonStyle(.bordered).disabled(true)
        Button("Off") {}.buttonStyle(.borderedProminent).disabled(true)
      }
    }
    .controlSize(size)
  }

  var body: some View {
    VStack(spacing: 28) {
      row("Small", .small)
      row("Regular", .regular)
      row("Large", .large)
      Button {} label: { Text("Continue").frame(maxWidth: .infinity) }.buttonStyle(.borderedProminent).controlSize(.large)
      Button {} label: { Text("Not Now").frame(maxWidth: .infinity) }.buttonStyle(.bordered).controlSize(.large)
      Button(role: .destructive) {} label: { Text("Delete").frame(maxWidth: .infinity) }
        .buttonStyle(.bordered).controlSize(.large)
    }
    .padding(24)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}

private struct Search: View {
  @State private var text = "Ap"
  @State private var active = true

  var body: some View {
    NavigationStack {
      List(["Apple", "Apricot", "Avocado"], id: \.self) { Text($0) }
        .navigationTitle("Fruit")
        .searchable(text: $text, isPresented: $active, prompt: "Search")
        .searchSuggestions {
          Label("Apple", systemImage: "magnifyingglass").searchCompletion("Apple")
          Label("Apricot", systemImage: "magnifyingglass").searchCompletion("Apricot")
        }
    }
  }
}

private struct Checklist: View {
  let editing: Bool
  @State private var chosen: Set<String> = ["Two", "Three"]
  private let names = ["One", "Two", "Three", "Four"]

  var body: some View {
    NavigationStack {
      if editing {
        List(names, id: \.self, selection: $chosen) { Text($0) }
          .environment(\.editMode, .constant(.active))
          .navigationTitle("Select").navigationBarTitleDisplayMode(.inline)
      } else {
        // The way Settings shows more than one choice: a tick at the end of the row.
        List(names, id: \.self) { name in
          Button {} label: {
            HStack {
              Text(name).foregroundStyle(Color.primary)
              Spacer()
              if chosen.contains(name) { Image(systemName: "checkmark").fontWeight(.semibold) }
            }
          }
        }
        .navigationTitle("Choose").navigationBarTitleDisplayMode(.inline)
      }
    }
  }
}

private struct Plain: View {
  var body: some View {
    NavigationStack {
      List {
        Section("Today") {
          ForEach(["One", "Two"], id: \.self) { name in
            NavigationLink { Text(name) } label: {
              Label {
                VStack(alignment: .leading) {
                  Text(name)
                  Text("Second line").font(.subheadline).foregroundStyle(.secondary)
                }
              } icon: {
                Image(systemName: "folder")
              }
            }
            .badge(3)
          }
        }
        Section("Yesterday") {
          Text("Three")
          Text("Four")
        }
      }
      .listStyle(.plain)
      .navigationTitle("Plain List")
    }
  }
}

private struct Progress: View {
  var body: some View {
    Form {
      Section {
        ProgressView("Loading", value: 0.4)
        ProgressView(value: 0.4)
        HStack {
          Text("Circle")
          Spacer()
          ProgressView()
        }
      }
      Section {
        Gauge(value: 0.4) { Text("Gauge") } currentValueLabel: { Text("40 %") } minimumValueLabel: {
          Text("0")
        } maximumValueLabel: {
          Text("100")
        }
        HStack(spacing: 30) {
          Gauge(value: 0.4) { Text("G") } currentValueLabel: { Text("40") }.gaugeStyle(.accessoryCircular)
          Gauge(value: 0.4) { Text("G") } currentValueLabel: { Text("40") }.gaugeStyle(.accessoryCircularCapacity)
        }
      }
    }
  }
}

/// Opens one dialog, sheet or popover half a second after the page appears.
private struct Presented: View {
  let name: String
  @State private var open = false
  @State private var text = ""
  @State private var on = true
  @State private var size = 1

  private func shows(_ page: String) -> Binding<Bool> {
    Binding(get: { open && name == page }, set: { if !$0 { open = false } })
  }

  var body: some View {
    NavigationStack {
      Account()
        .navigationTitle("Account").navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .topBarTrailing) {
            Button("Options", systemImage: "ellipsis") {}
              .popover(isPresented: shows("popover")) {
                Form {
                  Toggle("Show Titles", isOn: $on)
                  Picker("Size", selection: $size) {
                    Text("Small").tag(1)
                    Text("Large").tag(2)
                  }
                  TextField("Label", text: $text)
                }
                .frame(width: 300, height: 220)
                .presentationCompactAdaptation(.popover)
              }
          }
        }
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
          Button("Cancel", role: .cancel) {}
          Button("Create") {}
        } message: {
          Text("Enter a name for this folder.")
        }
        .confirmationDialog("Delete the photo?", isPresented: shows("dialog"), titleVisibility: .visible) {
          Button("Delete from Album") {}
          Button("Delete Photo", role: .destructive) {}
          Button("Cancel", role: .cancel) {}
        }
        .sheet(isPresented: shows("sheet-medium")) { form.presentationDetents([.medium, .large]) }
        .sheet(isPresented: shows("sheet-large")) { form }
    }
    .task {
      try? await Task.sleep(for: .milliseconds(500))
      open = true
    }
  }

  private var form: some View {
    NavigationStack {
      Form {
        TextField("Title", text: $text)
        Toggle("All Day", isOn: $on)
        Picker("Calendar", selection: $size) {
          Text("Home").tag(1)
          Text("Work").tag(2)
        }
      }
      .navigationTitle("New Event").navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button(role: .close) {} }
        ToolbarItem(placement: .confirmationAction) { Button(role: .confirm) {} }
      }
    }
  }
}

private struct Code: View {
  @State private var code = "123"
  @FocusState private var focused: Bool

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Code", text: $code).textContentType(.oneTimeCode).keyboardType(.numberPad).focused($focused)
        } footer: {
          Text("Enter the code from the message.")
        }
      }
      .navigationTitle("Verification").navigationBarTitleDisplayMode(.inline)
    }
    .onAppear { focused = true }
  }
}

private struct Page: View {
  let name: String

  var body: some View {
    switch name {
    case "fields": Fields()
    case "focus": Fields(focus: true)
    case "error": Fields(error: true)
    case "disabled": Fields(off: true)
    case "pickers": Pickers()
    case "dates": Dates(wheel: false)
    case "wheel": Dates(wheel: true)
    case "buttons": Buttons()
    case "toggles": ButtonToggles()
    case "search": Search()
    case "progress": Progress()
    case "checklist": Checklist(editing: false)
    case "select": Checklist(editing: true)
    case "plain": Plain()
    case "code": Code()
    case "empty":
      ContentUnavailableView {
        Label("No Mail", systemImage: "tray")
      } description: {
        Text("New mail appears here.")
      } actions: {
        Button("Refresh") {}
      }
    case "context":
      Image(systemName: "photo").font(.system(size: 60)).frame(width: 160, height: 120)
        .background(.blue.opacity(0.2), in: .rect(cornerRadius: 16)).accessibilityIdentifier("Photo")
        .contextMenu {
          Button("Copy", systemImage: "doc.on.doc") {}
          Button("Share", systemImage: "square.and.arrow.up") {}
          Divider()
          Button("Delete", systemImage: "trash", role: .destructive) {}
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    default: Presented(name: name)
    }
  }
}

@main struct StylesApp: App {
  private let options = UserDefaults.standard

  var body: some Scene {
    WindowGroup {
      Page(name: options.string(forKey: "page") ?? "fields")
        .onAppear {
          announce()
          DispatchQueue.main.asyncAfter(deadline: .now() + 2) { ViewTree.write() }
        }
        .statusBarHidden()
        .persistentSystemOverlays(.hidden)
        .preferredColorScheme(options.string(forKey: "scheme") == "dark" ? .dark : .light)
    }
  }
}
