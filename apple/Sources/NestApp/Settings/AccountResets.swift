import NestKit
import SwiftUI

extension View {
    /// Asks before Claude Code's limit reset opens in the terminal for the account.
    func limitResetConfirmation(_ account: Binding<EngineAccount?>) -> some View {
        modifier(LimitResetConfirmation(using: account))
    }
}

private struct LimitResetConfirmation: ViewModifier {
    @Binding var using: EngineAccount?
    @Environment(Shell.self) private var shell

    func body(content: Content) -> some View {
        content.confirmationDialog(
            using.map(AccountText.limitResetTitle) ?? "",
            isPresented: Binding(get: { using != nil }, set: { if !$0 { using = nil } }),
            titleVisibility: .visible
        ) {
            Button(AccountText.limitResetAction) { open() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(AccountText.limitResetMessage)
        }
    }

    private func open() {
        guard let using else { return }
        let store = shell.model.accounts
        shell.settingsChange("Could not open the limit reset") {
            try await store.openLimitReset(using.id)
            shell.show(AccountText.limitResetOpened, kind: .done)
        }
    }
}

/// The engine's banked resets, quiet in its heading; opens the list of them.
struct BankedResetsButton: View {
    let provider: String
    @Environment(Shell.self) private var shell
    @State private var open = false

    var body: some View {
        let title = AccountText.bankedResetsTitle(
            shell.model.accounts.bankedAvailable(provider))
        Button {
            open = true
        } label: {
            HoverReader { hovering in
                HStack(spacing: 5) {
                    Text(title).monospacedDigit()
                    Image(systemName: Icon.chevron).font(.system(size: 8, weight: .semibold))
                }
                .font(.ui(TypeSize.button))
                .foregroundStyle(hovering ? Palette.t1 : Palette.t2)
                .contentShape(Rectangle())
            }
        }
        .buttonStyle(.plain)
        .pointerStyle(.link)
        .bankedResets(provider, isPresented: $open)
    }
}

extension View {
    /// The engine's banked resets in a popover here, each with Use, which asks first.
    func bankedResets(_ provider: String, isPresented: Binding<Bool>) -> some View {
        modifier(BankedResetsPopover(provider: provider, open: isPresented))
    }
}

private struct BankedResetsPopover: ViewModifier {
    let provider: String
    @Binding var open: Bool
    @Environment(Shell.self) private var shell
    @State private var using: (account: EngineAccount, credit: BankedCredit)?

    func body(content: Content) -> some View {
        content
            .popover(isPresented: $open, arrowEdge: .bottom) {
                BankedResetsList(provider: provider) { account, credit in
                    open = false
                    using = (account, credit)
                }
                .environment(shell)
            }
            .confirmationDialog(
                "Use a banked reset on \(using?.account.title ?? "this account")?",
                isPresented: Binding(get: { using != nil }, set: { if !$0 { using = nil } }),
                titleVisibility: .visible
            ) {
                Button("Use") { use() }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("Its current Codex limits reset now.")
            }
    }

    private func use() {
        guard let using else { return }
        let store = shell.model.accounts
        shell.settingsChange("Could not use the banked reset") {
            let outcome = try await store.useBankedReset(using.account.id, credit: using.credit.id)
            shell.show(AccountText.useOutcome(outcome), kind: outcome == .reset ? .done : .info)
        }
    }
}

/// Each signed-in account of the engine with its banked resets, or none.
struct BankedResetsList: View {
    let provider: String
    let use: (EngineAccount, BankedCredit) -> Void
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.accounts
        VStack(alignment: .leading, spacing: 0) {
            ForEach(store.accounts(of: provider).filter { $0.signedIn == true }) { account in
                let credits = store.bankedResets[account.id]?.credits
                SettingsSection(title: account.title) {
                    if (account.bankedResets?.available ?? 0) == 0 && credits?.isEmpty != false {
                        Text("No banked resets")
                            .font(.ui(TypeSize.meta))
                            .foregroundStyle(Palette.t3)
                            .padding(.vertical, 6)
                    } else if let credits {
                        VStack(alignment: .leading, spacing: 0) {
                            ForEach(credits) { credit in
                                SettingsListRow(
                                    title: AccountText.creditTitle(credit),
                                    detail: AccountText.creditExpiry(credit, calendar: .current)
                                ) {
                                    EmptyView()
                                } trailing: {
                                    Button("Use") { use(account, credit) }
                                        .buttonStyle(.nest(.soft))
                                }
                            }
                        }
                    } else {
                        Fireflies().padding(.vertical, 6)
                    }
                }
            }
        }
        .padding(.horizontal, 14)
        .padding(.bottom, 14)
        .frame(width: 300, alignment: .leading)
        .task { await store.loadBankedResets(provider) }
    }
}
