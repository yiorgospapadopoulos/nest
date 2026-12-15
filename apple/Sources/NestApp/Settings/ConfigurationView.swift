import NestKit
import SwiftUI

/// Settings > Instructions and tools (B97): what the agents read. The shared instructions,
/// skills and MCP servers on top, with what they cost in every new chat, then each signed-in
/// engine's own. The engines' own files are the only source of truth; the page follows them
/// live.
struct ConfigurationView: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.configuration
        VStack(alignment: .leading, spacing: 0) {
            if let page = store.page {
                SharedInstructions(page: page)
                SharedSkillsSection(page: page)
                SharedServers(servers: page.shared.mcpServers)
                ForEach(page.engines) { EngineSection(engine: $0) }
            } else {
                Fireflies().padding(.vertical, 24)
            }
            if let footer = ConfigurationText.footer(
                signInOptional: shell.model.local.signInOptional)
            {
                Text(footer)
                    .font(.ui(TypeSize.button))
                    .foregroundStyle(Palette.t2)
                    .padding(.vertical, 8)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .overlay(alignment: .top) { Separator() }
            }
        }
        .task { try? await store.load() }
    }
}

private struct SharedInstructions: View {
    let page: ConfigurationPage
    @Environment(Shell.self) private var shell

    var body: some View {
        let file = page.shared.instructions
        ToolSection(
            title: "Instructions",
            cost: ContextCost(characters: file.characters ?? 0)
        ) {
            Button("Edit") { edit(file.path) }
                .buttonStyle(.nest(.soft))
                .accessibilityLabel("Edit Instructions")
        } content: {
            ToolRow(
                name: ConfigurationText.fileName(file.path),
                help:
                    "\(ConfigurationText.shortPath(file.path)). Read by Codex as it is; Claude's CLAUDE.md imports it.",
                detail: page.rulesElsewhere.map {
                    "Empty, your rules are in \($0.name)'s CLAUDE.md"
                } ?? ConfigurationText.fileDetail(file),
                engines: page.engines.filter(\.usesShared.instructions.on).map(\.id)
            ) {
                RowActionsMenu(title: ConfigurationText.fileName(file.path), bare: true) {
                    Button("Edit") { edit(file.path) }
                    OpenActions(path: file.path)
                }
            }
        }
    }

    private func edit(_ path: String) {
        shell.editConfiguration(path, title: "Instructions", note: "used by Claude and Codex")
    }
}

private struct SharedSkillsSection: View {
    let page: ConfigurationPage
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.configuration
        let skills = page.shared.skills.items
        // An engine reads every skill's name and description, and the rest when it uses one.
        let characters = skills.reduce(0) { $0 + $1.name.count + ($1.description ?? "").count }
        ToolSection(
            title: "Skills",
            cost: ContextCost(characters: characters)
        ) {
            QuietButton(title: "Open folder") {
                shell.openFolder(making: page.shared.skills.folder)
            }
            .help(ConfigurationText.shortPath(page.shared.skills.folder))
            .localOnly(shell, DaemonText.appsOff)
            AddLink(title: "New skill") { shell.configurationForm = .skill(repo: nil) }
        } content: {
            ForEach(ConfigurationText.shownSkills(skills, showAll: store.showsAllSkills)) {
                SkillRow(skill: $0, codexIn: page.engine("codex") != nil)
            }
            if let toggle = ConfigurationText.skillsToggle(
                count: skills.count, showAll: store.showsAllSkills)
            {
                QuietButton(title: toggle) { store.showsAllSkills.toggle() }
                    .frame(minHeight: SettingsColumns.row)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .overlay(alignment: .top) { Separator() }
            }
        }
    }
}

private struct SkillRow: View {
    let skill: ConfigSkill
    let codexIn: Bool
    @Environment(Shell.self) private var shell
    @State private var removing = false

    var body: some View {
        let store = shell.model.configuration
        let refused = codexIn ? skill.codexError : nil
        ToolRow(
            name: skill.name,
            help: refused.map { "Not loaded by Codex: \($0)" } ?? ConfigurationText.skillTag(skill),
            detail: ConfigurationText.skillDetail(skill),
            engines: ConfigurationText.skillEngines(skill)
        ) {
            RowActionsMenu(title: skill.name, bare: true) { actions(refused: refused) }
        }
        .contextMenu { actions(refused: refused) }
        .confirmationDialog(
            "Remove \(skill.name)?", isPresented: $removing, titleVisibility: .visible
        ) {
            Button("Remove", role: .destructive) {
                shell.settingsChange("Could not remove \(skill.name)") {
                    try await store.deleteSkill(skill.name)
                }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Its folder is removed from the shared skills, for every engine.")
        }
    }

    @ViewBuilder private func actions(refused: String?) -> some View {
        let store = shell.model.configuration
        Section(ConfigurationText.skillTag(skill)) {
            if skill.source == .engineOnly {
                Button("Make shared") {
                    shell.settingsChange("Could not share \(skill.name)") {
                        try await store.makeShared(skill)
                    }
                }
                .disabled(store.busy.contains("skill:\(skill.name)"))
            } else {
                Button(skill.readOnly ? "Read only" : "Edit") {
                    shell.editConfiguration(skill.path, title: skill.name, note: "skill")
                }
                .disabled(skill.readOnly)
            }
            if codexIn, ConfigurationText.showsCodexSwitch(skill) {
                let enabled = skill.codexEnabled == true
                OptionItem(
                    title: "Load in Codex", detail: refused ?? "", checked: enabled,
                    warns: refused != nil
                ) {
                    shell.settingsChange("Could not change \(skill.name) for Codex") {
                        try await store.setCodexEnabled(skill, !enabled)
                    }
                }
            }
            OpenActions(path: skill.path)
        }
        if skill.source == .yours {
            Button("Remove \(skill.name)", role: .destructive) { removing = true }
        }
    }
}

private struct SharedServers: View {
    let servers: [MCPServerEntry]
    @Environment(Shell.self) private var shell

    var body: some View {
        ToolSection(title: "MCP servers") {
            AddLink(title: "Add server") {
                shell.configurationForm = .server(MCPServerForm(), repo: nil)
            }
        } content: {
            ForEach(servers) { server in
                ToolRow(
                    name: server.name,
                    help: server.convertible
                        ? nil : "Claude only: \(server.reason ?? "Codex cannot use it")",
                    detail: server.summary, mono: true,
                    engines: ConfigurationText.serverEngines(server)
                ) {
                    RowActionsMenu(title: server.name, bare: true) {
                        Button("Edit") { edit(server.name) }
                    }
                }
                .contextMenu { Button("Edit") { edit(server.name) } }
            }
        }
    }

    private func edit(_ name: String) {
        let store = shell.model.configuration
        shell.settingsChange("Could not read \(name)") {
            let spec = try await store.server(name)
            shell.configurationForm = .server(MCPServerForm(name: name, spec: spec), repo: nil)
        }
    }
}
