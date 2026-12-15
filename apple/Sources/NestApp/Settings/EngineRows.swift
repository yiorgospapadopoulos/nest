import AppKit
import NestKit
import SwiftUI

/// The engines past Claude and Codex (B107), one row each.
struct OtherEnginesSection: View {
    let setups: [EngineSetup]
    let week: AccountWeek?

    var body: some View {
        SettingsSection(title: "Other engines") {
            MoreEngineRows(setups: setups, week: week, inAccounts: true)
        }
    }
}

/// The rows themselves, as Settings > Accounts and the setup guide's Engine step show them.
struct MoreEngineRows: View {
    let setups: [EngineSetup]
    var week: AccountWeek?
    /// In Settings > Accounts' columns, with the week and the limits.
    var inAccounts = false
    var label = "Other engines"
    /// Under the engine's accounts, which show the week and the limits.
    var setupOnly = false
    @Environment(Shell.self) private var shell

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(setups, id: \.name) { setup in
                MoreEngineRow(
                    setup: setup, week: week, inAccounts: inAccounts || setupOnly,
                    setupOnly: setupOnly)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(label)
        // A sign-in in Terminal sends no event, so the engines are asked again on the way back.
        .onReceive(
            NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)
        ) { _ in
            Task { await shell.providers.load(refresh: true) }
        }
    }
}

/// An engine's mark, name and version, its week and closest limit in Accounts, then its state
/// or its one action, and a warning when Nest cannot stop its git. The engine runs on its
/// account in use, the first one unless another was chosen before.
private struct MoreEngineRow: View {
    let setup: EngineSetup
    let week: AccountWeek?
    let inAccounts: Bool
    var setupOnly = false
    @Environment(Shell.self) private var shell
    @State private var addingKey = false
    @State private var key = ""
    @State private var removingKey = false

    private var account: EngineAccount? {
        shell.model.accounts.accounts(of: setup.name).first(where: \.active)
    }

    private var accountID: String { account?.id ?? "\(setup.name)-main" }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if inAccounts {
                columns
            } else {
                HStack(spacing: 10) {
                    name.padding(.leading, -21)
                    Spacer(minLength: 8)
                    HStack(spacing: 8) { trailing }
                }
                .font(.ui(TypeSize.button))
                .foregroundStyle(Palette.t2)
                .padding(.vertical, 5)
            }
            if let failure = setup.failure {
                SettingsFailure(text: failure)
            }
        }
        .frame(minHeight: inAccounts ? SettingsColumns.row : 29)
        .overlay(alignment: .top) { Separator() }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(setup.title)
        .confirmationDialog(
            "Remove the \(setup.title) key?", isPresented: $removingKey,
            titleVisibility: .visible
        ) {
            Button("Remove", role: .destructive) { removeKey() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("\(setup.title) chats cannot run until you save a key again.")
        }
    }

    private var name: some View {
        EngineName(title: setup.title, detail: setup.version) {
            EngineMark(provider: setup.name, size: 14)
        }
    }

    private var columns: some View {
        let tokens = week?.engine(setup.name)
        // An engine that cannot run and did not this week says nothing about it.
        let shown = !setupOnly && (setup.ready || (tokens ?? 0) > 0)
        return AccountColumns(
            name: { name },
            week: { if shown { WeekTokens(tokens: tokens) } },
            limit: {
                if setupOnly {
                    EmptyView()
                } else if let account, !account.limits.isEmpty {
                    AccountLimits(account: account)
                } else if shown, !addingKey {
                    Text("Limits not reported").lineLimit(1)
                }
            },
            trailing: { trailing })
    }

    /// The state is a word only where no button says it.
    @ViewBuilder private var trailing: some View {
        if let warning = setup.gitWarning {
            SettingsRisk(text: EngineSetup.gitWarningShort, help: warning)
        }
        if setup.installing {
            Fireflies()
        }
        switch setup.action {
        case .none:
            // The warning stands in a ready engine's place; under its accounts, only a state
            // that stops it running shows.
            if !(setup.ready && (setup.gitWarning != nil || setupOnly)) {
                Text(setup.state).settingsHelp(setup.stateHelp)
            }
        case .removeKey:
            Text(setup.state)
            RowActionsMenu(title: setup.title, bare: true) {
                Button("Remove key", role: .destructive) { removingKey = true }
            }
        case .signIn where setupOnly:
            // Each account row above has its own Sign in.
            EmptyView()
        default:
            action.settingsHelp(setup.stateHelp ?? setup.state)
        }
    }

    @ViewBuilder private var action: some View {
        switch setup.action {
        case .none, .removeKey:
            EmptyView()
        case .install(let again):
            Button(again ? "Install again" : "Install") { install() }
                .buttonStyle(.nest(.soft))
        case .signIn(let command):
            // The login runs where the daemon does, so not in this Mac's Terminal.
            if shell.isRemote {
                Button("Copy sign-in command") { shell.copyText(command) }
                    .buttonStyle(.nest(.soft))
            } else {
                Button("Sign in") { openTerminal(command) }
                    .buttonStyle(.nest(.soft))
            }
        case .addKey(let placeholder):
            if addingKey {
                CardField(
                    placeholder: placeholder, text: $key, submit: saveKey, focusOnAppear: true,
                    secure: true
                )
                .frame(width: 220)
                Button("Save") { saveKey() }
                    .buttonStyle(.nest(.soft))
                    .disabled(key.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            } else {
                Button("Add key") { addingKey = true }
                    .buttonStyle(.nest(.soft))
            }
        }
    }

    private func install() {
        let providers = shell.providers
        let name = setup.name
        shell.settingsChange("Could not install \(setup.title)") {
            try await providers.install(name)
        }
    }

    /// The key goes to the daemon only, which keeps it in the Keychain; the field empties.
    private func saveKey() {
        let typed = key
        guard !typed.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        key = ""
        addingKey = false
        let store = shell.model.accounts
        let providers = shell.providers
        let id = accountID
        shell.settingsChange("Could not save the key") {
            try await store.saveKey(id, key: typed)
            await providers.load()
        }
    }

    private func removeKey() {
        let store = shell.model.accounts
        let providers = shell.providers
        let id = accountID
        shell.settingsChange("Could not remove the key") {
            try await store.removeKey(id)
            await providers.load()
        }
    }

    /// Asks the daemon for the account's login command, which may differ from the
    /// engine's for an added account, then runs it in Terminal.
    private func openTerminal(_ fallback: String) {
        let store = shell.model.accounts
        let id = accountID
        shell.settingsChange("Could not open Terminal") {
            let started = try await store.startSignIn(id)
            try await TerminalSignIn.run(started.loginCommand ?? fallback)
        }
    }
}
