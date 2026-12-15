import NestKit
import SwiftUI

/// Settings > Accounts' local models (B106, B174): each saved server heads its models, with
/// whether it runs, Start while it does not and its menu; each model under it with its week,
/// its size on disk and its menu.
struct LocalModelsSection: View {
    let week: AccountWeek?
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.local
        let listed = !store.servers.isEmpty || store.hasModels
        VStack(alignment: .leading, spacing: 0) {
            SettingsHeading(
                title: LocalModelText.sectionTitle,
                detail: LocalModelText.runsOn(engine: store.engine),
                help: LocalModelText.accountsNote(engine: store.engine)
            ) {
                AddLink(title: LocalModelText.addTitle) { shell.openAddLocal() }
            }
            if listed {
                ForEach(store.servers) { server in
                    LocalServerRow(server: server)
                    ForEach(store.models(of: server)) { model in
                        LocalModelRow(model: model, week: week)
                    }
                }
                ForEach(store.modelsWithoutServer) { model in
                    LocalModelRow(model: model, week: week)
                }
            }
        }
        .task { await store.load() }
    }
}

/// A saved server: its app and address, whether it runs, Start while it does not and Nest can
/// start its app, and its menu.
private struct LocalServerRow: View {
    let server: LocalModelServer
    @Environment(Shell.self) private var shell
    @State private var removing = false

    var body: some View {
        let store = shell.model.local
        let name = LocalModelText.serverTitle(server)
        AccountColumns(
            name: {
                EngineName(title: name, detail: server.app == nil ? nil : server.address) {
                    Image(systemName: Icon.terminal)
                        .font(.system(size: 10, weight: .medium))
                        .foregroundStyle(Palette.t1)
                        .accessibilityHidden(true)
                }
                .settingsHelp(LocalModelText.serverLine(server))
            },
            trailing: {
                state(store)
                RowActionsMenu(title: name, bare: true) {
                    Button(LocalModelText.refresh) { refresh(name) }
                        .disabled(!server.running || store.refreshing.contains(server.id))
                    Button(LocalModelText.showModels) {
                        shell.openAddLocal(address: server.address)
                    }
                    .disabled(!server.running)
                    Divider()
                    Button("Remove", role: .destructive) { removing = true }
                }
            }
        )
        .frame(minHeight: SettingsColumns.row)
        .overlay(alignment: .top) { Separator() }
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

    @ViewBuilder private func state(_ store: LocalModelsStore) -> some View {
        let state = LocalModelText.serverState(server)
        if store.refreshing.contains(server.id) {
            Fireflies()
        }
        if !server.running, let app = server.startApp {
            if store.starting.contains(app) {
                Fireflies()
            }
            Button("Start") {
                shell.settingsChange("Could not start \(app.title)") { try await store.start(app) }
            }
            .buttonStyle(.nest(.soft))
            .disabled(store.starting.contains(app))
            .help(state.text)
            .accessibilityLabel(LocalModelText.start(app))
        } else {
            if server.running {
                StatusDot(tone: state.tone, size: 6)
            }
            Text(state.text)
        }
    }

    private func refresh(_ name: String) {
        let store = shell.model.local
        shell.settingsChange("Could not refresh the models of \(name)") {
            try await store.refresh(server.id)
        }
    }
}

/// One local model under its server: its week, its size on disk, what stands against it, and
/// its menu. Dimmed while its server is not running.
private struct LocalModelRow: View {
    let model: LocalModel
    let week: AccountWeek?
    @Environment(Shell.self) private var shell
    @State private var removing = false

    var body: some View {
        let store = shell.model.local
        AccountColumns(
            name: {
                EngineName(title: model.name)
                    .settingsHelp(help)
                    .opacity(model.running ? 1 : 0.45)
            },
            week: { WeekTokens(tokens: week?.localModel(model.name)) },
            limit: { if let size = model.size { Text(StorageText.bytes(size)) } },
            trailing: {
                if let risk = LocalModelText.risk(model) {
                    SettingsRisk(text: risk.text, help: risk.help)
                }
                RowActionsMenu(title: model.name, bare: true) {
                    Button("Remove", role: .destructive) { removing = true }
                }
            }
        )
        .frame(minHeight: SettingsColumns.row)
        .overlay(alignment: .top) { Separator() }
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

    /// Its context and whether its server has it loaded.
    private var help: String? {
        let parts = [LocalModelText.modelDetail(model), LocalModelText.modelState(model)?.text]
            .compactMap { $0 }
        return parts.isEmpty ? nil : parts.joined(separator: ", ")
    }
}
