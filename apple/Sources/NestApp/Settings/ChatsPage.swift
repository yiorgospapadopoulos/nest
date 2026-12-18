import NestKit
import SwiftUI

/// Settings > Chats (B177.8.9): what new chats start with, which ones the lists keep, their
/// worktrees and when one counts as stuck.
struct ChatsPage: View {
    var body: some View {
        SettingsSection(title: "New chats") { NewChatsRows() }
        SettingsSection(title: "Message box") { SuggestedRepliesRow() }
        SettingsSection(title: "Chat list") {
            ArchiveRow()
            AutomatedChatsRow()
        }
        WorktreesSection()
        StuckSection()
    }
}

/// What new chats start with, kept on the daemon and shared with the iPhone: real choices
/// only (B94). The model menu has a section per engine, and the model chosen picks the
/// engine new chats run on; Thinking and Permission mode follow that model.
private struct NewChatsRows: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let agents = shell.agents
        let defaults = agents.current
        let catalog = shell.providers.catalog(for: defaults.provider, claude: agents.catalog)
        Group {
            SettingsRow(
                label: "Model",
                help: "Local models show in this menu once you add one in Accounts."
            ) { modelMenu(defaults) }
            SettingsRow(label: "Thinking") {
                let levels = catalog.thinkingLevels(for: defaults.model)
                if levels.isEmpty {
                    SettingsValue(text: "Not available")
                } else {
                    let current = defaults.effort ?? Effort.standard(supported: levels)
                    DropdownMenu(title: current?.label ?? "-") {
                        ForEach(levels, id: \.self) { level in
                            OptionItem(title: level.label, detail: "", checked: level == current) {
                                change { try await agents.setDefaultEffort(level) }
                            }
                        }
                    }
                    .accessibilityLabel("Thinking: \(current?.label ?? "-")")
                }
            }
            let modes = catalog.permissionModes(for: defaults.model)
            SettingsRow(label: "Permission mode") {
                DropdownMenu(title: defaults.permissionMode.label) {
                    PermissionItems(modes: modes, current: defaults.permissionMode) { mode in
                        change { try await agents.setDefaultPermissionMode(mode) }
                    }
                }
                .accessibilityLabel("Permission mode: \(defaults.permissionMode.label)")
            }
            SettingsRow(label: "Work in") {
                let choices = [
                    (SessionMode.inPlace, "Current branch"), (.worktree, "New worktree"),
                ]
                let title = choices.first { $0.0 == defaults.mode }?.1 ?? "-"
                DropdownMenu(title: title) {
                    ForEach(choices, id: \.0) { mode, title in
                        OptionItem(title: title, detail: "", checked: mode == defaults.mode) {
                            change { try await agents.setDefaultMode(mode) }
                        }
                    }
                }
                .accessibilityLabel("Work in: \(title)")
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
        }
    }

    private func modelMenu(_ defaults: AgentDefaults) -> some View {
        let agents = shell.agents
        let title = shell.providers.modelTitle(
            defaults.model, on: defaults.provider, claude: agents.catalog)
        return ModelPicker(sections: sections(defaults)) { section, entry in
            let catalog = shell.providers.catalog(for: section.provider, claude: agents.catalog)
            change {
                try await agents.setDefaultModel(
                    entry.id, provider: section.provider, catalog: catalog)
            }
        } label: { _ in
            DropdownLabel(
                title: title,
                mark: ModelMark(
                    provider: defaults.provider,
                    local: shell.model.local.model(defaults.model) != nil))
        }
        .buttonStyle(.plain)
        .pointerStyle(.link)
        .accessibilityLabel("Model: \(title)")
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

/// The engines' suggested next message in the empty box (B179).
private struct SuggestedRepliesRow: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let on = shell.agents.current.suggestReplies
        SettingsRow(
            label: "Suggested replies",
            help:
                "When a turn ends, a likely next message shows faded in the empty box. Tab puts it in."
        ) {
            Switch(isOn: on) {
                shell.settingsChange("Could not change suggested replies") {
                    try await shell.agents.setSuggestReplies(!on)
                }
            }
            .accessibilityLabel("Suggested replies")
        }
    }
}

/// After how many idle days a chat moves to Archived (B86).
private struct ArchiveRow: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let storage = shell.model.storage
        let days = storage.settings?.archiveAfterDays
        SettingsRow(label: "Archive chats idle for") {
            DropdownMenu(title: StorageText.archiveLabel(days)) {
                ForEach(StorageText.archiveChoices, id: \.self) { choice in
                    Button(StorageText.archiveLabel(choice)) {
                        shell.settingsChange("Could not change archiving") {
                            try await storage.setArchiveAfterDays(choice)
                        }
                    }
                }
            }
            .disabled(storage.settings == nil)
        }
        .task { try? await storage.loadSettings() }
    }
}

private struct AutomatedChatsRow: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let show = shell.settings.showAutomatedChats
        SettingsRow(
            label: "Show automated chats",
            help:
                "Chats a program started through an Agent SDK, such as an automated review. They are hidden unless this is on.",
            middle: {
                if !show, let count = shell.claudeChats.automatedCount, count > 0 {
                    CaptionedPlot { Text("\(count) hidden").monospacedDigit() }
                }
            }
        ) {
            Switch(isOn: show) { shell.setShowAutomatedChats(!show) }
                .accessibilityLabel("Show automated chats")
        }
        .task { try? await shell.claudeChats.countAutomated() }
    }
}

/// How Nest makes and tidies worktrees in every project; a project can choose its own
/// (B141).
private struct WorktreesSection: View {
    @Environment(Shell.self) private var shell
    @State private var typingFolder = false
    @State private var typingPrefix = false

    private static let inside = "Inside each project"

    var body: some View {
        let store = shell.model.worktreeSettings
        let settings = store.settings ?? WorktreeSettings()
        let example = shell.app.repos.first { $0.git && $0.name != Repo.generalName }?.name
        SettingsSection(
            title: "Worktrees",
            help:
                "A worktree is a second copy of a project on its own branch, so a chat can work without touching your files."
        ) {
            SettingsRow(
                label: "Worktrees folder",
                help: "Where new worktrees are made. Empty keeps them inside each project.",
                middle: {
                    if let example {
                        CaptionedPlot {
                            Text(
                                settings.folder.map { "\($0)/\(example)" }
                                    ?? "\(example)/.claude/worktrees"
                            )
                            .font(.mono(TypeSize.button))
                            .lineLimit(1)
                            .truncationMode(.middle)
                        }
                    }
                }
            ) {
                DropdownMenu(title: settings.folder ?? Self.inside) {
                    Button(Self.inside) { change { $0.folder = nil } }
                    Button("Another folder…") { typingFolder = true }
                }
                .accessibilityLabel("Change Worktrees folder")
            }
            .textEditor(
                "Worktrees folder", isPresented: $typingFolder, value: settings.folder,
                message:
                    "Each project gets a folder in it. Leave it empty to keep them inside each project.",
                placeholder: "~/worktrees"
            ) { text in change { $0.folder = WorktreeConfig.ownText(text) } }
            SettingsRow(
                label: "Branch name prefix", help: "New worktree branches start with this.",
                middle: {
                    CaptionedPlot {
                        HStack(spacing: 0) {
                            Text(settings.branchPrefix)
                            Text("fix-login")
                                .foregroundStyle(Color(DesignTokens.Colors.Lane.violet))
                        }
                        .font(.mono(TypeSize.button))
                        .lineLimit(1)
                        .accessibilityElement(children: .combine)
                    }
                }
            ) {
                Button {
                    typingPrefix = true
                } label: {
                    Text(settings.branchPrefix.isEmpty ? "None" : settings.branchPrefix)
                        .font(.mono(TypeSize.button))
                }
                .buttonStyle(.nest(.soft))
                .accessibilityLabel("Change Branch name prefix")
            }
            .textEditor(
                "Branch name prefix", isPresented: $typingPrefix, value: settings.branchPrefix,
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
                    DropdownMenu(title: settings == nil ? "-" : threshold.label(value)) {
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
