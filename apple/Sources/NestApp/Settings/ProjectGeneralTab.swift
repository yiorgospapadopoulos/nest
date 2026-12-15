import NestKit
import SwiftUI

/// A project's folder, its git settings, its look, and Remove.
struct ProjectGeneralTab: View {
    let repo: Repo
    @Environment(Shell.self) private var shell
    @State private var branches: [String] = []
    @State private var removing = false

    var body: some View {
        SettingsSection(title: "Project") {
            SettingsRow(
                label: "Folder",
                middle: {
                    CaptionedPlot {
                        SettingsValue(text: ConfigurationText.shortPath(repo.path), mono: true)
                    }
                }
            ) {
                Button("Show in Finder") {
                    let name = repo.name
                    shell.settingsChange("Could not open the folder") {
                        try await shell.app.openProject(name, in: .finder)
                    }
                }
                .buttonStyle(.nest(.soft))
            }
            SettingsRow(label: "Kind") {
                SettingsValue(text: repo.git ? "Git repository" : "Plain folder")
            }
            if repo.git {
                SettingsRow(label: "Default branch") {
                    DropdownMenu(title: repo.defaultBranch ?? "-") {
                        ForEach(branches, id: \.self) { branch in
                            OptionItem(
                                title: branch, detail: "", checked: branch == repo.defaultBranch
                            ) { setBranch(branch) }
                        }
                    }
                    .disabled(branches.isEmpty)
                    .accessibilityLabel("Default branch")
                }
                PushToRow(repo: repo)
            }
        }
        .task(id: repo.name) {
            guard repo.git else { return }
            branches = (try? await shell.app.branches(of: repo.name)) ?? []
        }
        ProjectLookSection(repo: repo)
        removeRow
    }

    private var removeRow: some View {
        SettingsRow(label: "Remove from Nest") {
            Text("Your files stay where they are")
                .font(.ui(TypeSize.button))
                .foregroundStyle(Palette.t2)
            Button("Remove") { removing = true }
                .buttonStyle(.nest(.danger))
                .accessibilityLabel("Remove \(repo.name) from Nest")
        }
        .padding(.top, 36)
        .confirmationDialog(
            "Remove \(repo.name) from Nest?", isPresented: $removing, titleVisibility: .visible
        ) {
            Button("Remove", role: .destructive) { shell.removeProject(repo.name) }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(
                ProjectRemoval.consequence(chats: shell.sessions.sessions(in: repo.name).count))
        }
    }

    private func setBranch(_ branch: String) {
        guard branch != repo.defaultBranch else { return }
        let name = repo.name
        shell.settingsChange("Could not save the project settings") {
            try await shell.app.changeRepo(name, RepoPatch(defaultBranch: branch))
        }
    }
}

/// The one address Nest pushes to, changed or set with a confirmation.
private struct PushToRow: View {
    let repo: Repo
    @Environment(Shell.self) private var shell
    @State private var editing = false

    var body: some View {
        let url = repo.remoteURL
        SettingsRow(label: "Push to") {
            Button {
                editing = true
            } label: {
                WidthCap(maxWidth: 380) {
                    Text(url ?? "Set remote")
                        .font(url == nil ? .ui(TypeSize.button) : .mono(TypeSize.button))
                        .lineLimit(1)
                        .truncationMode(.middle)
                }
            }
            .buttonStyle(.nest(.soft))
            .help(url ?? "")
            .accessibilityLabel(url.map { "Change the push address, \($0)" } ?? "Set remote")
        }
        .textEditor(
            url == nil ? "Set the push address" : "Change the push address",
            isPresented: $editing, value: url,
            message: "Nest pushes \(repo.name) only to this address.",
            placeholder: "git@github.com:you/repo.git", save: save)
    }

    private func save(_ text: String) {
        let url = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !url.isEmpty else { return }
        let name = repo.name
        shell.settingsChange("Could not save the push address") {
            try await shell.app.changeRepo(name, RepoPatch(remoteURL: url))
        }
    }
}
