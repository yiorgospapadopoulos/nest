import NestKit
import SwiftUI

/// Where the project's new chats work, what its worktrees get, and what its chats saved.
struct ProjectWorktreesTab: View {
    let repo: Repo
    @Environment(Shell.self) private var shell

    var body: some View {
        SettingsSection(title: "New chats") { WorkInRow(repo: repo) }
        // A plain folder has no worktrees.
        if repo.git {
            SettingsSection(title: "When Nest makes a worktree") {
                LinkedFilesRow(repo: repo)
                SetupCommandsRow(repo: repo)
                SetupLimitRow(repo: repo)
            }
            OwnWorktreesSection(repo: repo)
        }
        ProjectArtifactsSection(repo: repo)
    }
}

private struct WorkInRow: View {
    let repo: Repo
    @Environment(Shell.self) private var shell

    private static let choices: [(value: Bool?, title: String)] = [
        (nil, "Same as Settings"), (false, "Current branch"), (true, "New worktree"),
    ]

    var body: some View {
        let chosen = repo.worktree.isDefault
        SettingsRow(label: "Work in") {
            DropdownMenu(title: Self.choices.first { $0.value == chosen }?.title ?? "-") {
                ForEach(Self.choices, id: \.title) { value, title in
                    OptionItem(title: title, detail: "", checked: value == chosen) {
                        shell.changeSettings(of: repo.name) { $0.isDefault = value }
                    }
                }
            }
            .accessibilityLabel("Work in")
        }
    }
}

private struct LinkedFilesRow: View {
    let repo: Repo
    @Environment(Shell.self) private var shell
    @State private var adding = false
    /// Gitignored files worth linking.
    @State private var suggestions: [String] = []

    var body: some View {
        let config = repo.worktree
        let suggested = suggestions.filter { !config.link.contains($0) }.prefix(5)
        ItemListRow(
            label: "Linked files", addLabel: "Add a linked file",
            placeholder: "Path in the project, such as .env", items: config.link,
            suggested: Array(suggested), adding: $adding
        ) { text in
            var changed = config
            guard changed.addLink(text) else {
                shell.show("Use a path inside the project that is not linked yet", kind: .failed)
                return false
            }
            save { $0.addLink(text) }
            return true
        } remove: { _, path in
            save { $0.removeLink(path) }
        }
        .task(id: repo.name) {
            suggestions = (try? await shell.app.linkSuggestions(for: repo.name)) ?? []
        }
    }

    /// Each change applies to the settings as last saved, not as this view shows them.
    private func save(_ change: @escaping @Sendable (inout WorktreeConfig) -> Void) {
        shell.changeSettings(of: repo.name, change)
    }
}

private struct SetupCommandsRow: View {
    let repo: Repo
    @Environment(Shell.self) private var shell
    @State private var adding = false

    var body: some View {
        let config = repo.worktree
        ItemListRow(
            label: "Setup commands", addLabel: "Add a setup command",
            placeholder: "Command, such as npm ci", items: config.setup, adding: $adding
        ) { text in
            var changed = config
            guard changed.addSetup(text) else { return false }
            shell.changeSettings(of: repo.name) { $0.addSetup(text) }
            return true
        } remove: { index, command in
            shell.changeSettings(of: repo.name) { $0.removeSetup(command, at: index) }
        }
    }
}

/// What a worktree gets: each in mono with its remove button, what Nest suggests, and the
/// field that adds one while it is open.
private struct ItemListRow: View {
    let label: String
    let addLabel: String
    let placeholder: String
    let items: [String]
    var suggested: [String] = []
    @Binding var adding: Bool
    /// Whether it was added, which empties the field.
    let add: (String) -> Bool
    let remove: (Int, String) -> Void
    @State private var text = ""

    var body: some View {
        SettingsRow(
            label: label, tall: true,
            middle: {
                if !items.isEmpty || !suggested.isEmpty || adding {
                    CaptionedPlot { list }
                }
            }
        ) {
            AddLink(title: "Add") { adding.toggle() }
                .accessibilityLabel(addLabel)
                .frame(height: Self.line)
        }
    }

    private static let line = 22.0

    private var list: some View {
        VStack(alignment: .leading, spacing: 2) {
            ForEach(Array(items.enumerated()), id: \.offset) { index, item in
                HStack(spacing: 8) {
                    name(item).foregroundStyle(Palette.t1)
                    Spacer(minLength: 0)
                    Button {
                        remove(index, item)
                    } label: {
                        Image(systemName: Icon.close)
                            .font(.system(size: 9, weight: .medium))
                            .foregroundStyle(Palette.t2)
                            .frame(width: 20, height: 20)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .pointerStyle(.link)
                    .help("Remove")
                    .accessibilityLabel("Remove \(item)")
                }
                .frame(minHeight: Self.line)
            }
            ForEach(suggested, id: \.self) { item in
                HStack(spacing: 8) {
                    name(item)
                    Text("suggested")
                    Spacer(minLength: 0)
                    Button("Link it") { _ = add(item) }
                        .buttonStyle(.nest(.soft))
                        .accessibilityLabel("Link \(item)")
                }
                .frame(minHeight: Self.line)
            }
            if adding {
                HStack(spacing: 6) {
                    CardField(
                        placeholder: placeholder, text: $text, submit: submit, focusOnAppear: true)
                    Button("Add", action: submit)
                        .buttonStyle(.nest(.soft))
                        .fixedSize()
                        .disabled(text.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }

    private func name(_ item: String) -> some View {
        Text(item)
            .font(.mono(TypeSize.button))
            .lineLimit(1)
            .truncationMode(.middle)
            .help(item)
    }

    private func submit() {
        if add(text) { text = "" }
    }
}

private struct SetupLimitRow: View {
    let repo: Repo
    @Environment(Shell.self) private var shell

    var body: some View {
        let seconds = repo.worktree.setupTimeoutSeconds
        SettingsRow(label: "Setup time limit") {
            DropdownMenu(title: SetupTimeout.label(seconds)) {
                ForEach(SetupTimeout.choices(including: seconds), id: \.self) { choice in
                    OptionItem(
                        title: SetupTimeout.label(choice), detail: "", checked: choice == seconds
                    ) {
                        let name = repo.name
                        shell.settingsChange("Could not save the project settings") {
                            try await shell.app.changeRepo(
                                name, RepoPatch(setupTimeoutSeconds: choice))
                        }
                    }
                }
            }
            .accessibilityLabel("Setup time limit")
        }
    }
}

/// The worktree choices a project can make for itself (B141), beside what they come to now.
private struct OwnWorktreesSection: View {
    let repo: Repo
    @Environment(Shell.self) private var shell

    var body: some View {
        let config = repo.worktree
        let shared = shell.model.worktreeSettings.settings
        SettingsSection(title: "Worktrees") {
            OwnTextRow(
                label: "Worktrees folder", value: config.folder, another: "Another folder…",
                placeholder: "~/worktrees/project", save: { text in save { $0.folder = text } }
            ) {
                let folder =
                    config.folder
                    ?? shared.map { shared in
                        shared.folder.map { "\($0)/\(repo.name)" }
                            ?? "\(repo.name)/.claude/worktrees"
                    }
                if let folder {
                    Text(ConfigurationText.shortPath(folder))
                        .lineLimit(1)
                        .truncationMode(.middle)
                }
            }
            OwnTextRow(
                label: "Branch name prefix", value: config.branchPrefix, another: "Another prefix…",
                placeholder: "agent/", save: { text in save { $0.branchPrefix = text } }
            ) {
                if let prefix = config.branchPrefix ?? shared?.branchPrefix {
                    HStack(spacing: 0) {
                        Text(prefix)
                        Text("fix-login").foregroundStyle(Color(DesignTokens.Colors.Lane.violet))
                    }
                    .lineLimit(1)
                    .accessibilityElement(children: .combine)
                }
            }
            OwnSwitchRow(
                label: "Check out submodules", value: config.submodules, shared: shared?.submodules
            ) { value in save { $0.submodules = value } }
            OwnSwitchRow(
                label: "Remove merged worktrees", value: config.cleanMerged,
                shared: shared?.cleanMerged
            ) { value in save { $0.cleanMerged = value } }
        }
        .task { try? await shell.model.worktreeSettings.load() }
    }

    private func save(_ change: @escaping @Sendable (inout WorktreeConfig) -> Void) {
        shell.changeSettings(of: repo.name, change)
    }
}

/// A short text of the project's own, or the same as in Settings, beside what it leads to.
private struct OwnTextRow<Example: View>: View {
    let label: String
    let value: String?
    let another: String
    let placeholder: String
    let save: (String?) -> Void
    @ViewBuilder let example: () -> Example
    @State private var typing = false

    var body: some View {
        SettingsRow(
            label: label,
            middle: { CaptionedPlot { example().font(.mono(TypeSize.button)) } }
        ) {
            DropdownMenu(title: value ?? Self.same) {
                OptionItem(title: Self.same, detail: "", checked: value == nil) { save(nil) }
                Button(another) { typing = true }
            }
            .accessibilityLabel("Change \(label)")
        }
        .textEditor(
            label, isPresented: $typing, value: value,
            message: "Leave it empty for the same as Settings.", placeholder: placeholder
        ) { save(WorktreeConfig.ownText($0)) }
    }

    private static var same: String { "Same as Settings" }
}

/// A switch of the project's own, or the same as in Settings, beside what it comes to.
private struct OwnSwitchRow: View {
    let label: String
    let value: Bool?
    let shared: Bool?
    let choose: (Bool?) -> Void

    private static let choices: [(value: Bool?, title: String)] = [
        (nil, "Same as Settings"), (true, "On"), (false, "Off"),
    ]

    var body: some View {
        SettingsRow(
            label: label,
            middle: {
                if let used = value ?? shared {
                    CaptionedPlot { Text(used ? "On" : "Off") }
                }
            }
        ) {
            DropdownMenu(title: Self.choices.first { $0.value == value }?.title ?? "-") {
                ForEach(Self.choices, id: \.title) { choice, title in
                    OptionItem(title: title, detail: "", checked: choice == value) {
                        choose(choice)
                    }
                }
            }
            .accessibilityLabel(label)
        }
    }
}

/// How many artifacts the project's chats saved, and the Artifacts view (B79).
private struct ProjectArtifactsSection: View {
    let repo: Repo
    @Environment(Shell.self) private var shell
    @State private var count: Int?

    var body: some View {
        SettingsSection(title: "Artifacts") {
            SettingsRow(
                label: "Saved in this project",
                middle: { CaptionedPlot { Text(Self.countText(count)) } }
            ) {
                Button("Open Artifacts view") { shell.openArtifacts(project: repo.name) }
                    .buttonStyle(.nest(.soft))
            }
        }
        .task(id: repo.name) { count = await shell.app.artifactCount(of: repo.name) }
    }

    private static func countText(_ count: Int?) -> String {
        switch count {
        case nil, 0: "None yet"
        case 1: "1 artifact"
        case let count?: "\(count) artifacts"
        }
    }
}
