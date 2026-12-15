import NestKit
import SwiftUI

/// Each engine's accounts, one in use per engine, through the engines' own sign-ins (B98),
/// then every other engine the daemon lists (B107), the local models (B106), first when the
/// user chose them only, and the `gh` login (B81). Every row shows its week (B177.8.9).
struct AccountsPage: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let localFirst = shell.model.local.localOnly
        let week = shell.model.usage.week.flatMap {
            AccountWeek($0, accounts: shell.model.accounts.accounts)
        }
        Group {
            if localFirst {
                LocalModelsSection(week: week)
            }
            EngineAccounts(provider: ProviderInfo.claude, week: week)
            EngineAccounts(provider: EngineMark.codex, week: week)
            let engines = EngineSetup.others(shell.providers.providers)
            ForEach(engines.filter(\.hasOwnSection), id: \.name) { setup in
                EngineAccounts(provider: setup.name, week: week, setup: setup)
            }
            let others = engines.filter { !$0.hasOwnSection }
            if !others.isEmpty {
                OtherEnginesSection(setups: others, week: week)
            }
            if !localFirst {
                LocalModelsSection(week: week)
            }
            GitHubSection()
        }
        .task { try? await shell.model.usage.loadWeek() }
    }
}

/// An engine's accounts as a radio group: the mark is on the one turns run on, and a click
/// on another signed-in row moves it.
private struct EngineAccounts: View {
    let provider: String
    let week: AccountWeek?
    /// An engine past Claude and Codex: its version, state and action under the accounts.
    var setup: EngineSetup?
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.accounts
        let engine = AccountText.engine(provider)
        let claude = provider == ProviderInfo.claude
        VStack(alignment: .leading, spacing: 0) {
            // Claude's heading also names the columns.
            AccountColumns(
                name: {
                    SettingsTitle(title: engine).settingsHelp(AccountText.pickAccountHelp)
                },
                week: { if claude, week != nil { Text("This week") } },
                limit: { if claude { Text("Limits") } },
                trailing: {
                    // Claude Code keeps no banked resets.
                    if provider == EngineMark.codex,
                        store.accounts(of: provider).contains(where: { $0.signedIn == true })
                    {
                        BankedResetsButton(provider: provider)
                            .padding(.trailing, 8)
                    }
                    // The sign-in page would open on this Mac, not where the remote engine runs.
                    if !shell.isRemote {
                        AddLink(title: "Add \(engine) account") { shell.addAccount(provider) }
                    }
                }
            )
            .settingsHeadingSpace()
            VStack(alignment: .leading, spacing: 0) {
                ForEach(store.accounts(of: provider)) { account in
                    AccountRow(account: account, week: week)
                    if let error = account.error {
                        SettingsFailure(text: "Signing in failed: \(error)")
                    }
                }
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel("\(engine) account in use")
            if claude {
                ClaudeCodeRow()
            }
            if let setup {
                MoreEngineRows(setups: [setup], label: setup.title, setupOnly: true)
            }
            if shell.isRemote {
                RemoteSignIn(provider: provider)
            }
        }
        .task { try? await store.load() }
    }
}

/// The Claude Code Nest brings, and installing it for the terminal too.
private struct ClaudeCodeRow: View {
    @Environment(Shell.self) private var shell
    @State private var confirming = false

    var body: some View {
        let extensions = shell.model.extensions
        let status = extensions.claudeCode
        VStack(alignment: .leading, spacing: 0) {
            AccountColumns(
                name: { EngineName(title: "Claude Code", detail: status?.bundledVersion) },
                week: {
                    Text(ClaudeCodeText.origin(status))
                        .lineLimit(1)
                        .truncationMode(.middle)
                        .settingsHelp(status?.path)
                        // Nothing follows it, so a path may take the next columns' room too.
                        .frame(width: 330, alignment: .leading)
                },
                trailing: {
                    if extensions.isInstalling {
                        Fireflies()
                        Text(extensions.install?.message ?? "Installing").lineLimit(1)
                    } else if let status, !status.installed {
                        Button("Install for the terminal") { confirming = true }
                            .buttonStyle(.nest(.soft))
                    }
                }
            )
            .frame(minHeight: SettingsColumns.row)
            .overlay(alignment: .top) { Separator() }
            if let install = extensions.install, install.state == .failed {
                SettingsFailure(text: "Installing failed: \(install.message ?? "no reason given")")
            }
        }
        .task { try? await extensions.loadClaudeCode() }
        .confirmationDialog(
            "Install Claude Code?", isPresented: $confirming, titleVisibility: .visible
        ) {
            Button("Install") {
                shell.settingsChange("Could not install Claude Code") {
                    try await extensions.installClaudeCode()
                }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(
                "Nest runs Anthropic's installer from claude.ai/install.sh, so claude also works in a terminal."
            )
        }
    }
}

private struct GitHubSection: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let accounts = shell.model.accounts
        let github = accounts.github
        SettingsSection(title: "GitHub") {
            AccountColumns(
                name: {
                    EngineName(title: github?.login ?? "GitHub") { GitHubMark(size: 14) }
                },
                trailing: {
                    if let github {
                        Text(AccountText.githubState(github.state))
                    }
                    if accounts.isCheckingGitHub {
                        Fireflies()
                    }
                    Button("Check again") {
                        shell.settingsChange("Could not check the GitHub login") {
                            try await accounts.checkGitHub()
                        }
                    }
                    .buttonStyle(.nest(.soft))
                    .disabled(accounts.isCheckingGitHub)
                }
            )
            .frame(minHeight: SettingsColumns.row)
            .overlay(alignment: .top) { Separator() }
        }
        .task { try? await accounts.loadGitHub() }
    }
}
