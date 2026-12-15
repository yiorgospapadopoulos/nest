import NestKit
import SwiftUI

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
