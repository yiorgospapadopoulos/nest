import NestKit
import SwiftUI

/// A project's settings (B81), in the tab chosen beside its name. Changes are saved as they
/// are made.
struct ProjectPage: View {
    let project: String
    @Environment(Shell.self) private var shell

    var body: some View {
        if let repo = shell.app.repo(project) {
            switch ProjectTabs.shown(shell.projectTab, of: repo) {
            case .general: ProjectGeneralTab(repo: repo)
            case .worktrees: ProjectWorktreesTab(repo: repo)
            case .tools: ProjectToolsTab(repo: repo)
            case .triggers: ProjectTriggersTab(repo: repo)
            }
        }
    }
}

/// The page's tabs, beside the project's name in the header.
struct ProjectTabs: View {
    let repo: Repo
    @Environment(Shell.self) private var shell

    var body: some View {
        let chosen = Self.shown(shell.projectTab, of: repo)
        HStack(spacing: 2) {
            ForEach(ProjectSettingsTab.tabs(git: repo.git), id: \.self) { tab in
                Button {
                    shell.projectTab = tab
                } label: {
                    Text(tab.rawValue)
                        .font(.ui(TypeSize.ui))
                        .foregroundStyle(tab == chosen ? Palette.t1 : Palette.t2)
                        .padding(.horizontal, 10)
                        .frame(height: 26)
                        .contentShape(Rectangle())
                        .listRow(selected: tab == chosen, radius: 6)
                }
                .buttonStyle(.plain)
                .pointerStyle(.link)
                .accessibilityAddTraits(tab == chosen ? .isSelected : [])
            }
        }
        .fixedSize()
    }

    /// A tab the project does not have, such as a plain folder's Triggers, falls back to
    /// General.
    static func shown(_ tab: ProjectSettingsTab, of repo: Repo) -> ProjectSettingsTab {
        ProjectSettingsTab.tabs(git: repo.git).contains(tab) ? tab : .general
    }
}
