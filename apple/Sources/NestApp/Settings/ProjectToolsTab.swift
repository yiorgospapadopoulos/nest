import NestKit
import SwiftUI

/// The project's own instructions files, skills and `.mcp.json` servers (B97); only Claude
/// reads the skills and servers.
struct ProjectToolsTab: View {
    let repo: Repo
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.configuration
        Group {
            if let config = store.repos[repo.name] {
                VStack(alignment: .leading, spacing: 0) {
                    instructions(config.instructions)
                    skills(config.skills)
                    servers(config.mcpServers)
                }
            } else {
                Fireflies().padding(.vertical, 24)
            }
        }
        .task(id: repo.name) { try? await store.loadRepo(repo.name) }
    }

    private func instructions(_ files: [ConfigFileRef]) -> some View {
        ToolSection(
            title: "Instructions",
            help: "Agents read this project's own files on top of the shared ones."
        ) {
        } content: {
            ForEach(files, id: \.path) { file in
                let name = ConfigurationText.fileName(file.path)
                let claude = name == "CLAUDE.md"
                ToolRow(
                    name: name,
                    help: claude
                        ? nil : "Read by Codex; Claude reads it when CLAUDE.md imports it",
                    detail: ConfigurationText.fileDetail(file),
                    engines: [claude ? ProviderInfo.claude : EngineMark.codex]
                ) {
                    Button(file.exists ? "Edit" : "Create") {
                        shell.editConfiguration(file.path, title: name, note: repo.name)
                    }
                    .buttonStyle(.nest(.soft))
                    .accessibilityLabel("\(file.exists ? "Edit" : "Create") \(name)")
                }
                .contextMenu {
                    if file.exists { OpenActions(path: file.path) }
                }
            }
        }
    }

    private func skills(_ skills: [ConfigSkill]) -> some View {
        ToolSection(title: "Project skills") {
            QuietButton(title: "Open folder") {
                shell.openFolder(making: repo.path + "/.claude/skills")
            }
            .help(".claude/skills")
            .localOnly(shell, DaemonText.appsOff)
            AddLink(title: "New skill") { shell.configurationForm = .skill(repo: repo.name) }
        } content: {
            ForEach(skills) { skill in
                ToolRow(
                    name: skill.name, detail: skill.description ?? "",
                    engines: [ProviderInfo.claude]
                ) {
                    RowActionsMenu(title: skill.name, bare: true) { actions(skill) }
                }
                .contextMenu { actions(skill) }
            }
        }
    }

    @ViewBuilder private func actions(_ skill: ConfigSkill) -> some View {
        Button("Edit") {
            shell.editConfiguration(skill.path, title: skill.name, note: "project skill")
        }
        OpenActions(path: skill.path)
    }

    private func servers(_ servers: [MCPServerEntry]) -> some View {
        ToolSection(title: "MCP servers") {
            QuietButton(title: ".mcp.json", mono: true) {
                shell.editConfiguration(
                    repo.path + "/.mcp.json", title: "MCP servers", note: repo.name)
            }
            .accessibilityLabel("Edit .mcp.json")
            AddLink(title: "Add server") {
                shell.configurationForm = .server(MCPServerForm(), repo: repo.name)
            }
        } content: {
            ForEach(servers) { server in
                ToolRow(
                    name: server.name, detail: server.summary, mono: true,
                    engines: [ProviderInfo.claude]
                ) {
                    RowActionsMenu(title: server.name, bare: true) { remove(server.name) }
                }
                .contextMenu { remove(server.name) }
            }
        }
    }

    private func remove(_ name: String) -> some View {
        Button("Remove", role: .destructive) {
            let (store, repo) = (shell.model.configuration, repo.name)
            shell.settingsChange("Could not remove \(name)") {
                try await store.deleteRepoServer(repo, name)
            }
        }
    }
}
