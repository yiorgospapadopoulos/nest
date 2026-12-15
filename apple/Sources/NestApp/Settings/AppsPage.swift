import AppKit
import NestKit
import SwiftUI

/// Settings > Other apps (B151, B177.8.9): Claude Code, Codex, other AI apps and the `nest`
/// command, each off or with its own level of access to Nest's chats. Read again when Nest
/// comes back, as another device may have changed it.
struct AppsPage: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.terminalAgents
        VStack(alignment: .leading, spacing: 0) {
            SettingsSection(title: "Who can reach Nest") {
                ForEach(store.clients ?? []) { client in
                    ClientRow(client: client, busy: store.changing == client.kind)
                }
            }
            SettingsSection(title: "Access levels") {
                ChoiceTable(
                    choices: OutsideAccess.choices.map(\.title), rows: AccessTable.rows
                )
                .padding(.vertical, 14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .overlay(alignment: .top) { Separator() }
            }
        }
        .task { try? await store.load() }
        .onReceive(
            NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)
        ) { _ in Task { try? await store.load() } }
    }
}

/// A client with its mark, the line that reaches Nest for those Nest does not set up, and its
/// access.
private struct ClientRow: View {
    let client: OutsideClient
    let busy: Bool
    @Environment(Shell.self) private var shell

    var body: some View {
        SettingsRow(
            label: client.label, help: client.help,
            leading: { mark.frame(width: 14, height: 14) },
            middle: {
                if let line = client.commandLine, client.on || client.kind == .shell {
                    CaptionedPlot(caption: client.kind == .shell ? "Installed at" : "Line to run") {
                        HStack(spacing: 8) {
                            if client.kind == .shell {
                                SettingsValue(text: ConfigurationText.shortPath(line), mono: true)
                            } else {
                                SettingsValue(text: line, mono: true)
                                CopyButton(text: line)
                            }
                        }
                    }
                }
            }
        ) {
            let access = client.on ? client.access : nil
            DropdownMenu(title: access?.title ?? "Off") {
                OptionItem(title: "Off", detail: "", checked: !client.on) { set(nil) }
                ForEach(OutsideAccess.choices, id: \.self) { choice in
                    OptionItem(
                        title: choice.title, detail: choice.detail, checked: choice == access
                    ) { set(choice) }
                }
            }
            .accessibilityLabel("\(client.label) access")
        }
        .disabled(busy)
    }

    @ViewBuilder private var mark: some View {
        switch client.kind {
        case .claudeCode: EngineMark(provider: ProviderInfo.claude, size: 14)
        case .codex: EngineMark(provider: "codex", size: 14)
        case .other, .shell, .unknown:
            Image(systemName: Icon.terminal).font(.system(size: 11)).foregroundStyle(Palette.t2)
        }
    }

    private func set(_ access: OutsideAccess?) {
        guard client.on || access != nil else { return }
        let store = shell.model.terminalAgents
        let kind = client.kind
        shell.settingsChange("Could not change \(client.label)") {
            try await store.set(kind, access)
        }
    }
}
