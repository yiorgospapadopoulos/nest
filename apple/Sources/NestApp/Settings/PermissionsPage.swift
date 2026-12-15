import AppKit
import NestKit
import SwiftUI

/// Settings > Permissions (B177.8.9): what chats, pixies and artifact pages may do by
/// themselves.
struct PermissionsPage: View {
    var body: some View {
        SettingsSection(title: "Git") { CanPushRow() }
        AppsSection()
        SettingsSection(title: "Limits") {
            SandboxRow()
            SpawnedChatsRow()
            ArtifactAskRow()
        }
    }
}

/// One global choice, not per pixie (D160): whether work that runs alone may publish code.
private struct CanPushRow: View {
    @Environment(Shell.self) private var shell

    private static let label = "Push and open pull requests on their own"

    var body: some View {
        let store = shell.model.limitSettings
        VStack(alignment: .leading, spacing: 0) {
            SettingsRow(label: Self.label) {
                Switch(isOn: store.settings?.canPush ?? false) {
                    shell.settingsChange("Could not change the pixie settings") {
                        try await store.update { $0.canPush.toggle() }
                    }
                }
                .accessibilityLabel(Self.label)
            }
            SettingsRisk(
                text: "Pixies, subagents and Autopilot could publish code without asking you"
            )
            .padding(.top, -6)
            .padding(.bottom, 12)
        }
        .disabled(store.settings == nil)
        .task { try? await store.load() }
    }
}

/// Using apps (B150): the switches, the helper's two permissions as macOS reports them, and
/// whether the simulators and the shared browser can be used here. The status is read again
/// whenever Nest comes back, as the permissions change in System Settings.
private struct AppsSection: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.computer
        let settings = store.settings ?? ComputerUseSettings()
        SettingsSection(title: "Apps on this computer") {
            SettingsRow(label: "Let chats use apps") {
                Switch(isOn: settings.enabled) { change { $0.enabled.toggle() } }
                    .accessibilityLabel("Let chats use apps")
            }
            SettingsRow(label: "Let pixies and habits use apps") {
                Switch(isOn: settings.pixies) { change { $0.pixies.toggle() } }
                    .accessibilityLabel("Let pixies and habits use apps")
            }
            if let status = store.status {
                if status.kind(.mac) != nil {
                    ComputerPermissionRow(
                        title: "Accessibility for Nest Computer", permission: .accessibility,
                        granted: status.accessibility)
                    ComputerPermissionRow(
                        title: "Screen Recording for Nest", permission: .screenRecording,
                        granted: status.screenRecording)
                }
                ForEach([ComputerKind.ios, .android, .browser], id: \.self) { kind in
                    KindRow(kind: kind, availability: status.kind(kind))
                }
            }
        }
        .disabled(store.settings == nil)
        .task { await load() }
        .onReceive(
            NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)
        ) { _ in Task { try? await store.loadStatus() } }
    }

    private func load() async {
        let store = shell.model.computer
        try? await store.loadSettings()
        try? await store.loadStatus()
    }

    private func change(_ edit: @escaping (inout ComputerUseSettings) -> Void) {
        let store = shell.model.computer
        shell.settingsChange("Could not change computer use") {
            try await store.update(edit)
            try? await store.loadStatus()
        }
    }
}

/// A green dot and its quiet word.
private struct ReadyLabel: View {
    let text: String

    var body: some View {
        StatusLabel(tone: .review, label: text)
            .font(.ui(TypeSize.button))
            .foregroundStyle(Palette.t2)
    }
}

/// A permission the helper holds: allowed, or the way to System Settings, the only place it
/// can change.
private struct ComputerPermissionRow: View {
    let title: String
    let permission: ComputerPermission
    /// Nil when the helper could not ask.
    let granted: Bool?
    @Environment(Shell.self) private var shell

    var body: some View {
        SettingsRow(label: title) {
            if granted == true {
                ReadyLabel(text: "Allowed")
            } else {
                Text("Not allowed yet")
                    .font(.ui(TypeSize.button))
                    .foregroundStyle(Color.nearlyFull)
                Button("Open System Settings", action: ask)
                    .buttonStyle(.nest(.soft))
                    .accessibilityLabel("Open System Settings for \(permission.title)")
            }
        }
    }

    private func ask() {
        let store = shell.model.computer
        // macOS checks Screen Recording against Nest.app, around the helper. macOS 26 lists
        // Nest when the helper asks; macOS 15 lists nothing and shows no prompt then, so
        // Nest.app asks itself first (B158).
        if permission == .screenRecording, !CGPreflightScreenCaptureAccess() {
            _ = CGRequestScreenCaptureAccess()
        }
        shell.settingsChange("Could not ask macOS") { try await store.ask(permission) }
    }
}

/// A kind of device: ready, or why not and where to get what it needs.
private struct KindRow: View {
    let kind: ComputerKind
    let availability: ComputerAvailability?

    var body: some View {
        SettingsRow(label: kind.title, help: kind.help) {
            if availability?.ready == true {
                ReadyLabel(text: "Ready")
            } else {
                Text(availability?.reason ?? "Not available")
                    .font(.ui(TypeSize.button))
                    .foregroundStyle(Palette.t2)
                if let link = availability?.link.flatMap(SafeLink.url) {
                    Button("Get it") { NSWorkspace.shared.open(link) }
                        .buttonStyle(LinkButtonStyle())
                        .accessibilityLabel("Get \(kind.title)")
                }
            }
        }
    }
}

/// Whether new chats' commands run in the engine's own sandbox (B177.2).
private struct SandboxRow: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let agents = shell.agents
        let current = agents.current.sandbox
        SettingsRow(
            label: "Sandbox", help: SandboxDefault.help
        ) {
            DropdownMenu(title: current.label) {
                ForEach(SandboxDefault.allCases, id: \.self) { choice in
                    OptionItem(
                        title: choice.label, detail: choice.detail, checked: choice == current
                    ) {
                        shell.settingsChange("Could not change the agent defaults") {
                            try await agents.setDefaultSandbox(choice)
                        }
                    }
                }
            }
            .accessibilityLabel("Sandbox")
        }
    }
}

/// How many chats one chat may have working at once (B177.8.1). The limits are saved together, so the change keeps the push setting.
private struct SpawnedChatsRow: View {
    @Environment(Shell.self) private var shell

    private static let label = "Chats a chat can start"

    var body: some View {
        let store = shell.model.limitSettings
        let value = store.settings?.maxSpawnedChats
        SettingsRow(
            label: Self.label,
            help:
                "How many chats one chat can have working at once. Off stops chats from starting chats."
        ) {
            DropdownMenu(title: value.map(Self.title) ?? "-") {
                ForEach(LimitSettings.maxSpawnedChatsRange, id: \.self) { count in
                    OptionItem(title: Self.title(count), detail: "", checked: count == value) {
                        shell.settingsChange("Could not change the limit") {
                            try await store.update { $0.maxSpawnedChats = count }
                        }
                    }
                }
            }
            .accessibilityLabel(Self.label)
        }
        .disabled(store.settings == nil)
    }

    private static func title(_ count: Int) -> String { count == 0 ? "Off" : String(count) }
}

/// Whether a saved page can ask Claude small questions (B88), and on which model.
private struct ArtifactAskRow: View {
    @Environment(Shell.self) private var shell

    private static let label = "Artifact pages may ask Claude"

    var body: some View {
        let store = shell.model.artifactSettings
        SettingsRow(label: Self.label) {
            if let settings = store.settings, settings.ask {
                ClaudeModelMenu(model: settings.askModel) { model in
                    guard let model else { return }
                    change { $0.askModel = model }
                }
            }
            Switch(isOn: store.settings?.ask ?? false) { change { $0.ask.toggle() } }
                .accessibilityLabel(Self.label)
        }
        .disabled(store.settings == nil)
        .task { try? await store.load() }
    }

    private func change(_ edit: @escaping (inout ArtifactSettings) -> Void) {
        let store = shell.model.artifactSettings
        shell.settingsChange("Could not change what artifact pages may do") {
            try await store.update(edit)
        }
    }
}
