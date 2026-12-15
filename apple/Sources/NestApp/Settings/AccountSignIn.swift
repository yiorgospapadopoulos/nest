import AppKit
import NestKit
import SwiftUI

extension Shell {
    /// Settings > Accounts' sign-in, the one path the setup guide uses too.
    func addAccount(_ provider: String) {
        let store = model.accounts
        settingsChange("Could not add a \(AccountText.engine(provider)) account") {
            try await Self.finish(try await store.startAdding(provider))
        }
    }

    func signIn(_ account: String) {
        let store = model.accounts
        settingsChange("Could not start signing in") {
            try await Self.finish(try await store.startSignIn(account))
        }
    }

    /// Codex signs in on a page; an engine past Claude and Codex in Terminal (B107).
    private static func finish(_ started: AccountSignIn) async throws {
        if let page = started.authURL {
            NSWorkspace.shared.open(page)
        } else if let command = started.loginCommand {
            try await TerminalSignIn.run(command)
        }
    }
}

/// While connected to a remote daemon (B105): sign in on its machine, with the command to
/// run there and Copy.
struct RemoteSignIn: View {
    let provider: String
    @Environment(Shell.self) private var shell

    var body: some View {
        let command = DaemonText.signInCommand(provider)
        VStack(alignment: .leading, spacing: 8) {
            Text(DaemonText.signInNote(shell.machineName))
                .font(.ui(TypeSize.meta))
                .foregroundStyle(Palette.t2)
            HStack(spacing: 8) {
                Text(command)
                    .font(.mono(TypeSize.meta))
                    .foregroundStyle(Palette.t1)
                    .textSelection(.enabled)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 7)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Palette.soft, in: .rounded(Radius.card))
                Button {
                    shell.copyText(command)
                } label: {
                    Label("Copy", systemImage: Icon.copy).labelStyle(TightLabelStyle())
                }
                .buttonStyle(.nest(height: 28))
                .help("Copy the command")
            }
        }
        .padding(.top, 10)
    }
}
