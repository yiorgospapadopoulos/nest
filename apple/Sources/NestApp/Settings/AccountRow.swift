import NestKit
import SwiftUI

/// What a row asks before it signs out of or removes its account.
private enum AccountConfirmation: Identifiable {
    case signOut, remove

    var id: Self { self }
}

/// One account: the radio mark, its engine's mark, title and plan, its week, its 5 hour and weekly limits
/// and its menu; or what signing in waits on.
struct AccountRow: View {
    let account: EngineAccount
    let week: AccountWeek?
    @Environment(Shell.self) private var shell
    @State private var renaming = false
    @State private var resettingLimit: EngineAccount?
    @State private var confirming: AccountConfirmation?

    var body: some View {
        AccountColumns(
            name: { name },
            week: { WeekTokens(tokens: week?.account(account.id)) },
            limit: {
                if account.signedIn == true { AccountLimits(account: account) }
            },
            trailing: { trailing }
        )
        .frame(minHeight: 58)
        .overlay(alignment: .top) { Separator() }
        .contentShape(Rectangle())
        .onTapGesture { activate(account.id) }
        .focusable(interactions: .activate)
        .onKeyPress(.space) {
            activate(account.id)
            return .handled
        }
        .onKeyPress(keys: [.upArrow, .downArrow]) { press in
            let offset = press.key == .upArrow ? -1 : 1
            guard let next = shell.model.accounts.neighbour(of: account.id, by: offset) else {
                return .ignored
            }
            activate(next)
            return .handled
        }
        .modifier(AccountConfirmations(account: account, confirming: $confirming))
        .limitResetConfirmation($resettingLimit)
    }

    private var name: some View {
        HStack(spacing: 8) {
            SettingsRadio(on: account.active)
                .accessibilityElement()
                .accessibilityLabel(
                    "Use \(account.title) for \(AccountText.engine(account.provider))"
                )
                .accessibilityAddTraits(account.active ? [.isButton, .isSelected] : .isButton)
                .accessibilityAction { activate(account.id) }
            EngineMark(provider: account.provider, size: 16)
            if renaming {
                InlineField(
                    label: "Name", initial: account.name ?? account.title,
                    font: .ui(TypeSize.body), center: false, done: finishRename)
            } else {
                Text(account.title)
                    .font(.ui(TypeSize.body))
                    .foregroundStyle(Palette.t1)
                    .lineLimit(1)
                if let plan = AccountText.plan(account) {
                    Text(plan).lineLimit(1).layoutPriority(1)
                }
            }
        }
        .settingsHelp(AccountText.detail(account))
    }

    /// Signing in waits on the terminal or the browser; signed out, Sign in; then the menu.
    @ViewBuilder private var trailing: some View {
        let store = shell.model.accounts
        if account.signingIn {
            Fireflies()
            Text(AccountText.finishSignIn(account.provider))
            Button("Cancel") {
                shell.settingsChange("Could not cancel signing in") {
                    try await store.cancelSignIn(account.id)
                }
            }
            .buttonStyle(.nest(.soft))
        } else {
            let signedIn = account.signedIn == true
            if !signedIn {
                // With local models, signing in is a choice, not a need (B106).
                let optional = shell.model.local.signInOptional
                Text(AccountText.state(account, optional: optional))
                if !shell.isRemote {
                    Button("Sign in") { shell.signIn(account.id) }
                        .buttonStyle(.nest(optional ? .soft : .primary))
                }
            }
            RowActionsMenu(title: account.title, bare: true) {
                Button("Rename…") { renaming = true }
                if account.offersLimitReset {
                    Button("\(AccountText.limitResetRow)…") { resettingLimit = account }
                }
                if signedIn {
                    Button("Sign out") { confirming = .signOut }
                }
                if !account.first {
                    Divider()
                    Button("Remove", role: .destructive) { confirming = .remove }
                }
            }
            .disabled(store.isBusy(account.id))
        }
    }

    private func finishRename(_ text: String?) {
        renaming = false
        guard let text else { return }
        let store = shell.model.accounts
        let id = account.id
        shell.settingsChange("Could not rename \(account.title)") {
            try await store.rename(id, to: text)
        }
    }

    /// A signed-out account does not take the check.
    private func activate(_ id: String) {
        let store = shell.model.accounts
        shell.settingsChange("Could not switch accounts") { try await store.activate(id) }
    }
}

/// Sign out and Remove ask first, as Sign out did before B98.
private struct AccountConfirmations: ViewModifier {
    let account: EngineAccount
    @Binding var confirming: AccountConfirmation?
    @Environment(Shell.self) private var shell

    func body(content: Content) -> some View {
        content.confirmationDialog(
            confirming == .remove ? "Remove \(account.title)?" : "Sign out of \(account.title)?",
            isPresented: Binding(get: { confirming != nil }, set: { if !$0 { confirming = nil } }),
            titleVisibility: .visible, presenting: confirming
        ) { confirmation in
            Button(confirmation == .remove ? "Remove" : "Sign out", role: .destructive) {
                confirm(confirmation)
            }
            Button("Cancel", role: .cancel) {}
        } message: { confirmation in
            if confirmation == .signOut, account.first, !shell.model.local.signInOptional {
                Text(signOutNote)
            }
        }
    }

    /// The first account is the engine's own login on this Mac.
    private var signOutNote: String {
        account.provider == ProviderInfo.claude
            ? "Claude Code on this Mac signs out too. Chats cannot run until you sign in again."
            : "Codex on this Mac signs out too. Codex chats cannot run until you sign in again."
    }

    private func confirm(_ confirmation: AccountConfirmation) {
        let store = shell.model.accounts
        let id = account.id
        switch confirmation {
        case .signOut:
            shell.settingsChange("Could not sign out") { try await store.signOut(id) }
        case .remove:
            shell.settingsChange("Could not remove \(account.title)") {
                try await store.remove(id)
            }
        }
    }
}
