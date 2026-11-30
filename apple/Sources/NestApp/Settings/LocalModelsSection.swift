import NestKit
import SwiftUI

/// Settings > Accounts' local models (B106, B174): each saved server heads its models, with
/// whether it answers, Start while it does not, Refresh models, and Show models and Remove in
/// its menu; each model under it with whether it is loaded and Remove in its menu; then Add
/// local model and a note on the engine local chats run on.
struct LocalModelsSection: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.local
        let listed = !store.servers.isEmpty || store.hasModels
        SettingsSection(title: "", bare: true) {
            AccountsHeader(title: LocalModelText.sectionTitle) {
                AccountsSymbol(name: Icon.laptop)
            }
            if listed {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(store.servers) { server in
                        LocalServerRow(server: server)
                        ForEach(store.models(of: server)) { model in
                            LocalModelRow(model: model)
                        }
                    }
                    ForEach(store.modelsWithoutServer) { model in
                        LocalModelRow(model: model)
                    }
                }
                .overlay(alignment: .top) { Separator() }
            }
            Button {
                shell.openAddLocal()
            } label: {
                Label(LocalModelText.addTitle, systemImage: Icon.plus)
            }
            .buttonStyle(.nest(.soft))
            .padding(.top, listed ? 10 : 0)
            if listed {
                Text(LocalModelText.accountsNote(engine: store.engine))
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(Palette.t3)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 8)
            }
        }
        .task { await store.load() }
    }
}

/// A saved server: its app and address, how many of its models were added, whether it
/// answers, Start while it does not and Nest can start its app, Refresh models, and its menu.
private struct LocalServerRow: View {
    let server: LocalModelServer
    @Environment(Shell.self) private var shell
    @State private var removing = false

    var body: some View {
        let store = shell.model.local
        let state = LocalModelText.serverState(server)
        let name = LocalModelText.serverTitle(server)
        let refreshing = store.refreshing.contains(server.id)
        SettingsListRow(title: name, styledTitle: title, detail: LocalModelText.serverLine(server))
        {
            EmptyView()
        } trailing: {
            StatusLabel(tone: state.tone, label: state.text, hollow: !server.running)
            if !server.running, let app = server.startApp {
                if store.starting.contains(app) {
                    Fireflies()
                }
                Button(LocalModelText.start(app)) {
                    shell.settingsChange("Could not start \(app.title)") {
                        try await store.start(app)
                    }
                }
                .buttonStyle(.nest(.soft))
                .disabled(store.starting.contains(app))
            }
            if refreshing {
                Fireflies()
            }
            Button(LocalModelText.refresh) {
                shell.settingsChange("Could not refresh the models of \(name)") {
                    try await store.refresh(server.id)
                }
            }
            .buttonStyle(.nest(.soft))
            .disabled(!server.running || refreshing)
            .accessibilityLabel("\(LocalModelText.refresh) of \(name)")
            RowActionsMenu(title: name) {
                Button(LocalModelText.showModels) { shell.openAddLocal(address: server.address) }
                    .disabled(!server.running)
                Button("Remove", role: .destructive) { removing = true }
            }
        }
        .confirmationDialog("Remove \(name)?", isPresented: $removing, titleVisibility: .visible) {
            Button("Remove", role: .destructive) {
                shell.settingsChange("Could not remove \(name)") {
                    try await store.removeServer(server.id)
                }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(LocalModelText.removeServerMessage(server))
        }
    }

    /// The app in semibold before the address in mono; the address alone when the app is
    /// unknown.
    private var title: Text {
        let address = Text(server.address).font(.mono(TypeSize.meta))
        guard let app = server.app else {
            return address.fontWeight(.semibold)
        }
        return Text("\(Text(app).font(.ui(TypeSize.ui, .semibold))) \(address)")
    }
}

/// One local model under its server: the chip mark, its name and context, its state, and
/// its menu. Dimmed and without a state while its server is not running.
private struct LocalModelRow: View {
    let model: LocalModel
    @Environment(Shell.self) private var shell
    @State private var removing = false

    var body: some View {
        let store = shell.model.local
        SettingsListRow(
            title: model.name, styledTitle: Text(model.name).font(.ui(TypeSize.ui)),
            detail: LocalModelText.modelDetail(model), warning: model.memoryWarning,
            dimmed: !model.running
        ) {
            SettingsBadge(symbol: Icon.localModel)
        } trailing: {
            if let state = LocalModelText.modelState(model) {
                StatusLabel(tone: state.tone, label: state.text, hollow: state.tone != .review)
            }
            RowActionsMenu(title: model.name) {
                Button("Remove", role: .destructive) { removing = true }
            }
        }
        .padding(.leading, 18)
        .help(model.weakReason ?? "")
        .confirmationDialog(
            "Remove \(model.name)?", isPresented: $removing, titleVisibility: .visible
        ) {
            Button("Remove", role: .destructive) {
                shell.settingsChange("Could not remove \(model.name)") {
                    try await store.remove(model.id)
                }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Chats on it keep their history; choose another model to go on with them.")
        }
    }
}

/// The Add local model sheet over Settings or the setup guide, with a scrim, as its other
/// forms.
struct AddLocalModal: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        if let flow = shell.addLocal {
            ZStack(alignment: .top) {
                Palette.scrim
                    .ignoresSafeArea()
                    .onTapGesture { shell.addLocal = nil }
                AddLocalSheet(flow: flow).padding(.vertical, 36)
                Button("Close") { shell.addLocal = nil }
                    .keyboardShortcut(.cancelAction)
                    .opacity(0)
                    .frame(width: 0, height: 0)
                    .accessibilityHidden(true)
            }
        }
    }
}

/// Find on this Mac (running models to choose, saved servers, downloaded ones with Start) or
/// Enter address (the address, Check, an optional key and what the check found), then Add.
struct AddLocalSheet: View {
    @Bindable var flow: AddLocalFlow
    @Environment(Shell.self) private var shell

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 12) {
                Text(LocalModelText.addTitle).font(.ui(TypeSize.body, .semibold))
                SegmentPicker(
                    options: [
                        (AddLocalFlow.Tab.find, LocalModelText.findTitle),
                        (.address, LocalModelText.addressTitle),
                    ],
                    selection: flow.tab
                ) { flow.tab = $0 }
                if flow.tab == .find {
                    findHeader
                } else {
                    AddressFields(flow: flow)
                }
            }
            .padding(EdgeInsets(top: 18, leading: 20, bottom: 12, trailing: 20))
            // A long list scrolls inside the sheet; a short one keeps the sheet short.
            ViewThatFits(in: .vertical) {
                lists
                ScrollView { lists }
            }
            HStack(spacing: 8) {
                Spacer()
                Button("Cancel") { shell.addLocal = nil }
                    .buttonStyle(.nest())
                Button(flow.addTitle) { add() }
                    .buttonStyle(.nest(.primary))
                    .disabled(!flow.canAdd)
                    .keyboardShortcut(.defaultAction)
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 14)
            .overlay(alignment: .top) { Separator() }
            .padding(.top, 6)
        }
        .font(.ui(TypeSize.ui))
        .foregroundStyle(Palette.t1)
        .frame(width: 560)
        .sheetSurface()
    }

    private var lists: some View {
        VStack(alignment: .leading, spacing: 0) {
            if flow.tab == .find {
                FindLists(flow: flow)
            } else if flow.total > 0 {
                ModelList(flow: flow)
            }
        }
    }

    private var findHeader: some View {
        HStack(spacing: 8) {
            Text(LocalModelText.findNote)
                .font(.ui(TypeSize.meta))
                .foregroundStyle(Palette.t2)
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
            if flow.finding {
                Fireflies()
            }
            Button {
                shell.settingsChange("Could not look for local models") { try await flow.find() }
            } label: {
                Label("Look again", systemImage: Icon.refresh)
            }
            .buttonStyle(.nest(.plain))
            .disabled(flow.finding)
        }
    }

    private func add() {
        let flow = flow
        shell.settingsChange("Could not add the models") {
            try await flow.add()
            shell.addLocal = nil
        }
    }
}

/// Running, with a checkbox each, or the ports tried when nothing runs; then the saved
/// servers Find does not look for, and the downloaded models with Start where Nest can start
/// their app.
private struct FindLists: View {
    let flow: AddLocalFlow
    @Environment(Shell.self) private var shell

    var body: some View {
        SheetLabel(text: LocalModelText.runningTitle)
        if let found = flow.found {
            if flow.noneFound {
                NoneFound(flow: flow, ports: found.ports)
            } else {
                ModelList(flow: flow)
            }
            if !found.saved.isEmpty {
                SheetLabel(text: LocalModelText.savedTitle).padding(.top, 8)
                ForEach(found.saved) { server in
                    SavedServerRow(flow: flow, server: server)
                }
            }
            if !found.downloaded.isEmpty {
                SheetLabel(text: LocalModelText.downloadedTitle).padding(.top, 8)
                ForEach(found.downloaded) { model in
                    DownloadedRow(flow: flow, model: model)
                }
            }
        }
    }
}

/// The ports Find tried, with Enter address as a link to that tab.
private struct NoneFound: View {
    let flow: AddLocalFlow
    let ports: [Int]

    var body: some View {
        var link = AttributedString(LocalModelText.addressTitle)
        link.link = Self.address
        link.foregroundColor = Palette.link
        return Text(AttributedString(LocalModelText.noneFound(ports: ports) + " ") + link + ".")
            .font(.ui(TypeSize.meta))
            .foregroundStyle(Palette.t3)
            .fixedSize(horizontal: false, vertical: true)
            .environment(
                \.openURL,
                OpenURLAction { _ in
                    flow.tab = .address
                    return .handled
                }
            )
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 20)
            .padding(.vertical, 8)
            .overlay(alignment: .top) { Separator() }
    }

    /// Only this view opens it, to switch tabs.
    private static let address = URL(string: "nest-sheet:address")
}

/// A saved server Find does not look for: its address, how many of its models were added,
/// whether it answers, and Show models while it does.
private struct SavedServerRow: View {
    let flow: AddLocalFlow
    let server: LocalModelServer
    @Environment(Shell.self) private var shell

    var body: some View {
        let state = LocalModelText.savedState(server)
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 1) {
                Text(server.address).font(.mono(TypeSize.meta))
                Text(LocalModelText.serverLine(server))
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(Palette.t3)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            StatusLabel(tone: state.tone, label: state.text, hollow: !server.running)
            if server.running {
                Button(LocalModelText.showModels) {
                    shell.settingsChange("Could not check the address") {
                        try await flow.showSaved(server)
                    }
                }
                .buttonStyle(.nest(.soft))
                .accessibilityLabel("\(LocalModelText.showModels) of \(server.address)")
            }
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 8)
        .overlay(alignment: .top) { Separator() }
    }
}

/// A model on disk that no running server serves, with Start where Nest can start its app.
private struct DownloadedRow: View {
    let flow: AddLocalFlow
    let model: DownloadedModel
    @Environment(Shell.self) private var shell

    var body: some View {
        HStack(spacing: 10) {
            SettingsCheckBox(on: false).opacity(0.4)
            VStack(alignment: .leading, spacing: 1) {
                Text(model.name).foregroundStyle(Palette.t2)
                Text(LocalModelText.downloaded(model))
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(Palette.t3)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let app = model.start {
                Button(LocalModelText.start(app)) {
                    shell.settingsChange("Could not start \(app.title)") {
                        try await flow.start(app)
                    }
                }
                .buttonStyle(.nest(.soft))
                .disabled(flow.store.starting.contains(app))
            }
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 8)
        .overlay(alignment: .top) { Separator() }
    }
}

/// One list: search with All and None, the chat models, the models that cannot chat greyed
/// at the end with their kind, and what "Good at tools" means.
private struct ModelList: View {
    @Bindable var flow: AddLocalFlow

    var body: some View {
        HStack(spacing: 8) {
            FindField(placeholder: flow.searchLabel, text: $flow.query, size: TypeSize.ui)
                .padding(.horizontal, 8)
                .frame(height: 26)
                .background(Palette.soft, in: .rounded(7))
            Button("All") { flow.chooseAll() }
                .buttonStyle(.nest(.plain))
            Button("None") { flow.chooseNone() }
                .buttonStyle(.nest(.plain))
        }
        .padding(.horizontal, 20)
        .padding(.bottom, 8)
        ForEach(flow.shown) { model in
            FoundRow(flow: flow, model: model)
        }
        if flow.shown.isEmpty && flow.shownOthers.isEmpty {
            Text(LocalModelText.noMatch)
                .font(.ui(TypeSize.meta))
                .foregroundStyle(Palette.t3)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 20)
                .padding(.vertical, 8)
                .overlay(alignment: .top) { Separator() }
        }
        if !flow.shownOthers.isEmpty {
            SheetLabel(text: LocalModelText.othersTitle).padding(.top, 8)
            ForEach(flow.shownOthers) { model in
                OtherRow(model: model)
            }
        }
        Text(LocalModelText.toolsNote)
            .font(.ui(TypeSize.meta))
            .foregroundStyle(Palette.t3)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 20)
            .padding(.vertical, 8)
            .overlay(alignment: .top) { Separator() }
    }
}

/// A small grey label over the sheet's rows.
private struct SheetLabel: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.ui(11, .semibold))
            .foregroundStyle(Palette.t2)
            .padding(.horizontal, 20)
            .padding(.top, 4)
            .padding(.bottom, 6)
    }
}

/// A model a server offers: its checkbox, name and line, a warning in the wait colour when
/// it may fail as an agent, and its tag.
private struct FoundRow: View {
    let flow: AddLocalFlow
    let model: FoundModel

    var body: some View {
        let on = flow.isSelected(model)
        let place = LocalModelText.foundPlace(model, withServer: flow.withServer)
        Button {
            flow.toggle(model)
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                SettingsCheckBox(on: on)
                    .alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 4 }
                    .opacity(flow.canToggle(model) ? 1 : 0.5)
                VStack(alignment: .leading, spacing: 1) {
                    Text(model.name)
                    if !place.isEmpty {
                        Text(place)
                            .font(.ui(TypeSize.meta))
                            .foregroundStyle(Palette.t3)
                    }
                    ForEach(
                        [LocalModelText.warning(model), model.memoryWarning].compactMap { $0 },
                        id: \.self
                    ) { warning in
                        WarningLine(text: warning).padding(.top, 2)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if let tag = LocalModelText.tag(model) {
                    Text(tag)
                        .font(.ui(TypeSize.meta))
                        .foregroundStyle(model.added ? Palette.t3 : StatusTone.review.color)
                }
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 8)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!flow.canToggle(model))
        .overlay(alignment: .top) { Separator() }
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// A model that cannot chat: greyed, with its kind, never chosen.
private struct OtherRow: View {
    let model: OtherModel

    var body: some View {
        HStack(spacing: 10) {
            SettingsCheckBox(on: false)
            Text(model.name).frame(maxWidth: .infinity, alignment: .leading)
            if let kind = LocalModelText.kind(model.kind) {
                Text(kind)
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(Palette.t3)
            }
        }
        .opacity(0.45)
        .padding(.horizontal, 20)
        .padding(.vertical, 8)
        .overlay(alignment: .top) { Separator() }
    }
}

/// Where the model provider runs with Check, the optional key, and the line saying what
/// answered.
private struct AddressFields: View {
    @Bindable var flow: AddLocalFlow
    @Environment(Shell.self) private var shell

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(LocalModelText.addressLabel)
                .font(.ui(TypeSize.meta))
                .foregroundStyle(Palette.t2)
            HStack(spacing: 8) {
                CardField(
                    placeholder: "", text: $flow.address, label: LocalModelText.addressLabel,
                    submit: check)
                if flow.checking {
                    Fireflies()
                }
                Button("Check", action: check)
                    .buttonStyle(.nest(.soft))
                    .disabled(!flow.canCheck)
            }
            Text(LocalModelText.addressHint)
                .font(.ui(TypeSize.meta))
                .foregroundStyle(Palette.t3)
                .fixedSize(horizontal: false, vertical: true)
        }
        VStack(alignment: .leading, spacing: 4) {
            Text(LocalModelText.keyLabel)
                .font(.ui(TypeSize.meta))
                .foregroundStyle(Palette.t2)
            CardField(
                placeholder: flow.keySaved ? "Saved" : "None", text: $flow.key,
                label: LocalModelText.keyLabel, secure: true)
        }
        if let line = flow.checkLine {
            if line.ok {
                // A sentence, so it wraps inside the sheet, its mark on the first line.
                HStack(alignment: .firstTextBaseline, spacing: 5) {
                    StatusMark(tone: .review, hollow: false, slot: false, animates: false)
                        .alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 4 }
                    Text(line.text).fixedSize(horizontal: false, vertical: true)
                }
                .font(.ui(TypeSize.meta))
                .foregroundStyle(StatusTone.review.color)
                .accessibilityElement(children: .combine)
                .accessibilityLabel(line.text)
            } else {
                SettingsFailure(text: line.text)
            }
        }
    }

    private func check() {
        let flow = flow
        shell.settingsChange("Could not check the address") { try await flow.checkAddress() }
    }
}

/// A warning in the wait colour after the warning sign, such as a model weak at tools or
/// too big for this Mac's memory (B106).
struct WarningLine: View {
    let text: String

    var body: some View {
        Label(text, systemImage: Icon.warning)
            .labelStyle(TightLabelStyle())
            .font(.ui(TypeSize.meta))
            .foregroundStyle(StatusTone.waiting.color)
            .fixedSize(horizontal: false, vertical: true)
    }
}
