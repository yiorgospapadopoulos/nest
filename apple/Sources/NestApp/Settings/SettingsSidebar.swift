import NestKit
import SwiftUI

/// Settings' list (B177.8.9): the search field, the pages under their groups' bold names and the
/// projects with their tiles.
struct SettingsSidebar: View {
    static let width = 208.0
    @Environment(Shell.self) private var shell

    var body: some View {
        @Bindable var shell = shell
        let groups = SettingsPage.listed(
            projects: shell.app.repos.map(\.name), query: shell.settingsQuery)
        VStack(alignment: .leading, spacing: 0) {
            SearchField(text: $shell.settingsQuery)
                .padding(.horizontal, 10)
                .padding(.top, 14)
                .padding(.bottom, 5)
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(groups) { group in
                        heading(group.title)
                        ForEach(group.pages, id: \.self) { SidebarItem(page: $0) }
                    }
                    if groups.isEmpty {
                        heading("No matches")
                    }
                }
                .padding(.horizontal, 10)
                .padding(.bottom, 10)
            }
            .scrollIndicators(.never)
            if shell.app.connection != .connected {
                Separator()
                NotConnectedLine()
            }
        }
    }

    private func heading(_ text: String) -> some View {
        Text(text)
            .font(.ui(TypeSize.ui, .bold))
            .foregroundStyle(Palette.t1)
            .padding(.horizontal, 8)
            .padding(.top, 20)
            .padding(.bottom, 5)
            .accessibilityAddTraits(.isHeader)
    }
}

private struct SearchField: View {
    @Binding var text: String

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: Icon.search)
                .font(.system(size: 10.5))
                .foregroundStyle(Palette.t2)
            TextField("", text: $text)
                .textFieldStyle(.plain)
                .font(.ui(TypeSize.ui))
                .overlay(alignment: .leading) {
                    Placeholder(text: "Search", shown: text.isEmpty).font(.ui(TypeSize.ui))
                }
                .accessibilityLabel("Search settings")
        }
        .padding(.horizontal, 8)
        .frame(height: 26)
        .background(Palette.soft, in: .rounded(6))
    }
}

private struct SidebarItem: View {
    let page: SettingsPage
    @Environment(Shell.self) private var shell

    var body: some View {
        let shown = shell.settingsPage
        let selected = shown == page || shown.parent == page
        Button {
            shell.openSettings(page)
        } label: {
            HStack(spacing: 7) {
                if case .project(let name) = page {
                    ProjectIcon(project: name, repo: shell.app.repo(name), size: 14)
                } else if page == .addProject {
                    Image(systemName: Icon.plus)
                        .font(.system(size: 10, weight: .medium))
                        .frame(width: 14, height: 14)
                        .accessibilityHidden(true)
                }
                Text(page.title)
                    .font(.ui(TypeSize.ui))
                    .lineLimit(1)
                    .truncationMode(.tail)
                Spacer(minLength: 0)
            }
            .foregroundStyle(selected ? Palette.t1 : Palette.t2)
            // Further in than the group's name.
            .padding(.leading, 18)
            .padding(.trailing, 8)
            .frame(height: 28)
            .contentShape(Rectangle())
            .listRow(selected: selected, radius: 6)
        }
        .buttonStyle(.plain)
        .pointerStyle(.link)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// Shown only while the Nest service does not answer.
private struct NotConnectedLine: View {
    var body: some View {
        HStack(spacing: 8) {
            StatusDot(tone: .waiting, size: 7)
            Text("Nest service not connected").lineLimit(1)
        }
        .font(.ui(TypeSize.meta))
        .foregroundStyle(Palette.t2)
        .padding(.horizontal, 18)
        .frame(height: 38)
    }
}
