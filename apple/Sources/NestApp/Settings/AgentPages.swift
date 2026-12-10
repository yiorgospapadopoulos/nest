import NestKit
import SwiftUI

// MARK: Notifications

/// What reaches this Mac as a notification; the iPhone keeps its own choices.
struct NotificationsPage: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let settings = shell.settings
        let devices = shell.model.devices
        SettingsSection(
            title: "Notify me about",
            link: ("Warn me before a limit ›", { shell.openSettings(.usage) })
        ) {
            ForEach(NotificationPreferences.kindToggles, id: \.title) { toggle in
                SettingsRow(label: toggle.title) {
                    Switch(isOn: settings.notifications[keyPath: toggle.path]) {
                        settings.notifications[keyPath: toggle.path].toggle()
                    }
                    .accessibilityLabel(toggle.title)
                }
                if toggle.path == \.pixieReports {
                    PixieReportLevelRow()
                }
            }
        }
        SettingsSection(title: "Delivery") {
            SettingsRow(label: "Sound") {
                Switch(isOn: settings.notifications.sound) {
                    settings.notifications.sound.toggle()
                }
                .accessibilityLabel("Sound")
            }
            SettingsRow(label: "Phone push") {
                let on = (devices.pushDevices ?? 0) > 0
                StatusLabel(tone: on ? .review : .done, label: devices.pushText, hollow: !on)
            }
            TestNotificationRow()
        }
        .task { try? await devices.loadPushStatus() }
        NtfySection()
    }
}

/// Send, then a quiet "Sent", or why it could not go in the failure colour (B173).
private struct TestNotificationRow: View {
    @Environment(Shell.self) private var shell
    @State private var sent = false
    @State private var failure: String?
    @State private var sending = false

    var body: some View {
        SettingsRow(label: "Test notification") {
            if sent {
                Text(failure ?? "Sent")
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(failure == nil ? Palette.t3 : StatusTone.failed.color)
                    .lineLimit(2)
            }
            Button("Send", action: send)
                .buttonStyle(.nest(.soft))
                .disabled(sending)
                .accessibilityLabel("Send a test notification")
        }
    }

    private func send() {
        let sound = shell.settings.notifications.sound
        sending = true
        Task {
            failure = await Notifier.sendTest(sound: sound)
            sent = true
            sending = false
        }
    }
}

/// Which pixie reports reach the iPhone, one level for every pixie, kept on the daemon
/// (B85).
private struct PixieReportLevelRow: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.notificationRules
        SettingsRow(label: ReportSeverity.phoneLevelTitle) {
            Segmented(
                options: ReportSeverity.phoneLevels.map { ($0, $0.phoneLevelLabel) },
                selection: store.rules?.pixieReportLevel ?? .action
            ) { level in
                shell.settingsChange("Could not change where pixie reports go") {
                    try await store.setPixieReportLevel(level)
                }
            }
        }
        .disabled(store.rules == nil)
        .task { try? await store.load() }
    }
}

// MARK: Agents

struct AgentsPage: View {
    var body: some View {
        NewChatsSection()
        WorktreesSection()
        StuckSection()
    }
}

/// What new chats start with, kept on the daemon and shared with the iPhone: real choices
/// only (B94). The model menu has a section per engine, and the model chosen picks the
/// engine new chats run on; Thinking and Permissions follow that model.
private struct NewChatsSection: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let agents = shell.agents
        let defaults = agents.current
        let catalog = shell.providers.catalog(for: defaults.provider, claude: agents.catalog)
        let levels = catalog.thinkingLevels(for: defaults.model)
        SettingsSection(title: "New chats") {
            SettingsRow(
                label: "Model", help: "Local models show in this menu once you add one in Accounts."
            ) {
                let title = shell.providers.modelTitle(
                    defaults.model, on: defaults.provider, claude: agents.catalog)
                ModelPicker(sections: sections(defaults)) { section, entry in
                    let catalog = shell.providers.catalog(
                        for: section.provider, claude: agents.catalog)
                    change {
                        try await agents.setDefaultModel(
                            entry.id, provider: section.provider, catalog: catalog)
                    }
                } label: { _ in
                    DropdownLabel(
                        title: title,
                        mark: ModelMark(
                            provider: defaults.provider ?? ProviderInfo.claude,
                            local: shell.model.local.model(defaults.model) != nil))
                }
                .buttonStyle(.plain)
                .pointerStyle(.link)
                .accessibilityLabel("Model: \(title)")
            }
            SettingsRow(label: "Thinking") {
                if levels.isEmpty {
                    Text("Not available")
                        .font(.ui(TypeSize.ui))
                        .foregroundStyle(Palette.t2)
                } else {
                    Segmented(
                        options: levels.map { (Optional($0), $0.label) },
                        selection: defaults.effort ?? Effort.standard(supported: levels)
                    ) { effort in
                        guard let effort else { return }
                        change { try await agents.setDefaultEffort(effort) }
                    }
                }
            }
            SettingsRow(label: "Permissions") {
                DropdownMenu(title: defaults.permissionMode.label) {
                    PermissionItems(
                        modes: catalog.permissionModes(for: defaults.model),
                        current: defaults.permissionMode
                    ) { mode in change { try await agents.setDefaultPermissionMode(mode) } }
                }
            }
            SettingsRow(label: "Compact at") {
                let current = CompactAt(defaults.compactAt)
                DropdownMenu(title: current.label) {
                    ForEach(CompactAt.choices, id: \.self) { choice in
                        OptionItem(title: choice.label, detail: "", checked: choice == current) {
                            change { try await agents.setDefaultCompactAt(choice) }
                        }
                    }
                }
            }
            SettingsRow(label: "Sandbox", help: SandboxDefault.help) {
                DropdownMenu(title: defaults.sandbox.label) {
                    ForEach(SandboxDefault.allCases, id: \.self) { choice in
                        OptionItem(
                            title: choice.label, detail: choice.detail,
                            checked: choice == defaults.sandbox
                        ) { change { try await agents.setDefaultSandbox(choice) } }
                    }
                }
            }
            SettingsRow(label: "Work in") {
                Segmented(
                    options: [
                        (SessionMode.inPlace, "Current branch"), (.worktree, "New worktree"),
                    ],
                    selection: defaults.mode
                ) { mode in change { try await agents.setDefaultMode(mode) } }
            }
            SpawnedChatsRow()
            KeepAwakeRow()
        }
    }

    private func sections(_ defaults: AgentDefaults) -> [ModelListSection] {
        shell.providers.modelSections(
            claude: shell.agents.catalog, provider: defaults.provider, isDraft: true
        ).map { ModelListSection($0, provider: defaults.provider, model: defaults.model) }
    }

    private func change(_ action: @escaping @MainActor () async throws -> Void) {
        shell.settingsChange("Could not change the agent defaults", action)
    }
}

/// How many chats one chat may have working at once (B177.8.1). The limits are saved
/// together, so the change keeps the push setting.
private struct SpawnedChatsRow: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.limitSettings
        let value = store.settings?.maxSpawnedChats
        let range = LimitSettings.maxSpawnedChatsRange
        SettingsRow(
            label: "Chats a chat can start",
            help:
                "How many chats one chat can have working at once. Off stops chats from starting chats."
        ) {
            Text(value.map { $0 == 0 ? "Off" : String($0) } ?? "-")
                .font(.ui(TypeSize.ui))
                .monospacedDigit()
                .foregroundStyle(Palette.t2)
            Stepper(
                "Chats a chat can start",
                value: Binding(
                    get: { value ?? 0 },
                    set: { new in
                        shell.settingsChange("Could not change the limit") {
                            try await store.update {
                                $0.maxSpawnedChats = min(
                                    max(new, range.lowerBound), range.upperBound)
                            }
                        }
                    }),
                in: range
            )
            .labelsHidden()
            .controlSize(.small)
        }
        .disabled(store.settings == nil)
        .task { try? await store.load() }
    }
}

/// Whether the computer stays awake while any chat works (B177.1).
private struct KeepAwakeRow: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.limitSettings
        SettingsRow(label: "Keep the computer awake while chats work") {
            Switch(isOn: store.settings?.keepAwake ?? true) {
                shell.settingsChange("Could not change the setting") {
                    try await store.update { $0.keepAwake.toggle() }
                }
            }
            .accessibilityLabel("Keep the computer awake while chats work")
        }
        .disabled(store.settings == nil)
        .task { try? await store.load() }
    }
}

/// How Nest makes and tidies worktrees in every project; a project can choose its own
/// (B141).
private struct WorktreesSection: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.worktreeSettings
        let settings = store.settings ?? WorktreeSettings()
        SettingsSection(
            title: "Worktrees",
            help:
                "A worktree is a second copy of a project on its own branch, so a chat can work without touching your files."
        ) {
            TextSettingRow(
                label: "Worktrees folder",
                help: "Where new worktrees are made. Empty keeps them inside each project.",
                value: settings.folder, unset: "Inside each project",
                message:
                    "Each project gets a folder in it. Leave it empty to keep them inside each project.",
                placeholder: "~/worktrees"
            ) { text in change { $0.folder = WorktreeConfig.ownText(text) } }
            TextSettingRow(
                label: "Branch name prefix", help: "New worktree branches start with this.",
                value: store.settings?.branchPrefix, unset: "-",
                message: "New worktree branches start with this.", placeholder: "agent/"
            ) { text in
                change { $0.branchPrefix = text.trimmingCharacters(in: .whitespacesAndNewlines) }
            }
            SettingsRow(
                label: "Check out submodules",
                help: "Also checks out the project's git submodules in each new worktree."
            ) {
                Switch(isOn: settings.submodules) { change { $0.submodules.toggle() } }
                    .accessibilityLabel("Check out submodules")
            }
            SettingsRow(
                label: "Remove merged worktrees",
                help: "Removes Nest's worktrees that hold nothing new and that no open chat uses."
            ) {
                Switch(isOn: settings.cleanMerged) { change { $0.cleanMerged.toggle() } }
                    .accessibilityLabel("Remove merged worktrees")
            }
        }
        .disabled(store.settings == nil)
        .task { try? await store.load() }
    }

    private func change(_ edit: @escaping (inout WorktreeSettings) -> Void) {
        let store = shell.model.worktreeSettings
        shell.settingsChange("Could not change the worktree settings") {
            try await store.update(edit)
        }
    }
}

/// When the daemon flags a running chat as stuck (D036).
private struct StuckSection: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let settings = shell.model.stuck.settings
        SettingsSection(title: "Stuck chats") {
            ForEach(StuckThreshold.allCases, id: \.self) { threshold in
                let value = settings?[keyPath: threshold.keyPath] ?? 0
                SettingsRow(label: threshold.title) {
                    DropdownMenu(title: settings == nil ? "-" : threshold.label(value), width: 130)
                    {
                        ForEach(threshold.choices(including: value), id: \.self) { choice in
                            Button(threshold.label(choice)) {
                                shell.setStuckThreshold(threshold, to: choice)
                            }
                        }
                    }
                    .disabled(settings == nil)
                }
            }
        }
        .task { try? await shell.model.stuck.load() }
    }
}
