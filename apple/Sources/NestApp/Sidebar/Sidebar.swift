import NestKit
import SwiftUI

/// The project's chats, grouped, with New chat; squeezes into a rail of status dots.
/// Either form fades over the other while the width changes at once, so the chats beside it
/// lay out once (B83, B177.8.15). Settings opens from the
/// app menu (Cmd-comma); the account and connectors live in Settings (B39).
struct Sidebar: View {
    static let railWidth = 20.0
    /// Squeezing or opening a side bar.
    static let squeeze = Animation.smooth(duration: 0.28)

    @Environment(Shell.self) private var shell
    @Environment(\.reducedMotion) private var reduceMotion

    var body: some View {
        let collapsed = shell.chrome.leftCollapsed
        ZStack(alignment: .leading) {
            if collapsed {
                SidebarRail().frame(width: Self.railWidth).transition(.opacity)
            } else {
                SidebarFull().resizableSidebar().transition(.opacity)
            }
        }
        .animation(reduceMotion ? nil : Self.squeeze, value: collapsed)
        .frame(maxHeight: .infinity)
        // The shown project's branch map, which colours its chats' branches (B96).
        .task(id: branchMapProject) { await shell.branchMaps.show(branchMapProject) }
        .sideSurface()
        // The resize handle's outer half reaches past the bar; the mask keeps it.
        .mask { Rectangle().padding(.trailing, -ResizableSidebar.handleWidth / 2) }
        .confirmationDialog(
            "Delete this chat?", isPresented: deleteBinding, titleVisibility: .visible
        ) {
            Button("Delete", role: .destructive) {
                if let id = shell.deleting {
                    shell.delete(id)
                }
            }
            Button("Cancel", role: .cancel) { shell.deleting = nil }
        } message: {
            Text(
                "\(shell.deleting.flatMap(shell.sessions.session)?.title ?? "This chat") is removed, with its pane, worktree and approvals."
            )
        }
    }

    /// The project whose branch map loads: a git one.
    private var branchMapProject: String? {
        shell.repo?.git == true ? shell.project : nil
    }

    private var deleteBinding: Binding<Bool> {
        Binding(
            get: { shell.deleting != nil },
            set: { if !$0 { shell.deleting = nil } })
    }
}

private struct SidebarFull: View {
    private static let bottomPadding = 4.0
    @Environment(Shell.self) private var shell

    var body: some View {
        let project = shell.project ?? ""
        VStack(spacing: 0) {
            ProjectHeader()
            if shell.branchMaps.isOpen(project), let lanes = shell.branchMaps.lanes(project),
                let map = shell.branchMaps.map(project)
            {
                BranchMapPanel(project: project, map: map, lanes: lanes)
                    .transition(.opacity.combined(with: .move(edge: .top)))
            }

            Button {
                shell.newChat()
            } label: {
                HStack(spacing: 8) {
                    Image(systemName: Icon.plus)
                        .font(.system(size: 11, weight: .regular))
                        .frame(width: 10)
                    Text("New chat")
                    Spacer(minLength: 0)
                }
                .font(.ui(TypeSize.ui))
                .foregroundStyle(Palette.t2)
                .padding(.horizontal, SidebarRowMetrics.inset)
                .frame(height: SidebarRowMetrics.height)
                .contentShape(Rectangle())
            }
            .sidebarActionRow()
            .modifier(SidebarFocusTarget())
            .padding(.top, 2)
            .help("New chat (\(shell.shortcuts.shortcut(for: .newChat).display))")

            ScrollView {
                SidebarList(project: project)
            }
            .scrollIndicators(.never)
            .updateStrip(gap: Self.bottomPadding)
        }
        // Rows fill the bar's width (B93); their content keeps its own inset.
        .padding(EdgeInsets(top: 8, leading: 0, bottom: Self.bottomPadding, trailing: 0))
    }
}

/// The project's chats. Every row is the lazy stack's own child, so only those near the
/// view are made; a view around a group's rows would make them all at once.
private struct SidebarList: View {
    let project: String
    @Environment(Shell.self) private var shell
    @Environment(\.reducedMotion) private var reduceMotion
    @State private var archivedBatch = RowBatch()

    var body: some View {
        let groups = shell.sidebarGroups(in: project)
        LazyVStack(spacing: 0, pinnedViews: []) {
            if groups.isEmpty {
                Text("No chats yet")
                    .font(.ui(TypeSize.ui))
                    .foregroundStyle(Palette.t3)
                    .padding(.vertical, 22)
            }
            ForEach(groups) { group in
                let rows = shownRows(of: group)
                Section {
                    ForEach(rows, id: \.self) { id in
                        EntryRow(id: id, archived: group.kind == .archived)
                            .transition(.opacity)
                    }
                    if group.kind == .archived, !rows.isEmpty, rows.count < group.rows.count {
                        // The end of the rows shown so far. A new one for each batch, so one
                        // that ends in view asks again.
                        Color.clear.frame(height: 1)
                            .onAppear { archivedBatch.grow(in: project) }
                            .id(rows.count)
                    }
                } header: {
                    header(of: group)
                }
            }
        }
    }

    /// Archived has no rows while closed, and shows them a batch at a time.
    private func shownRows(of group: SidebarOutline) -> ArraySlice<String> {
        guard group.kind == .archived else { return group.rows[...] }
        guard shell.archivedOpen.contains(project) else { return [] }
        return archivedBatch.shown(of: group.rows, in: project)
    }

    private func toggleArchived() {
        withAnimation(reduceMotion ? nil : .smooth(duration: 0.2)) {
            if shell.archivedOpen.remove(project) == nil {
                shell.archivedOpen.insert(project)
            }
            archivedBatch.reset()
        }
    }

    @ViewBuilder
    private func header(of group: SidebarOutline) -> some View {
        if group.kind == .archived {
            let open = shell.archivedOpen.contains(project)
            Button(action: toggleArchived) {
                GroupLabel(title: group.kind.title, count: open ? group.rows.count : nil) {
                    Image(systemName: Icon.chevron)
                        .font(.system(size: 8, weight: .semibold))
                        .rotationEffect(.degrees(open ? 0 : -90))
                        .frame(width: 8)
                }
            }
            .buttonStyle(.plain)
            .pointerStyle(.link)
            .accessibilityLabel("Archived, \(group.rows.count)")
            .accessibilityValue(open ? "Open" : "Closed")
        } else if group.showsTitle {
            GroupLabel(title: group.kind.title, count: group.rows.count) { EmptyView() }
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isHeader)
        } else {
            // The only list, untitled while nothing is pinned (B77).
            Color.clear.frame(height: 6)
        }
    }
}

/// A small grey label with the group's count; Archived leads with its chevron and counts
/// only while open.
private struct GroupLabel<Marker: View>: View {
    let title: String
    let count: Int?
    @ViewBuilder let marker: Marker

    var body: some View {
        HStack(spacing: 6) {
            marker
            SectionLabel(text: title, count: count)
        }
        // A count takes the row's width; without one the title still starts at the left.
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(
            EdgeInsets(
                top: 12, leading: SidebarRowMetrics.inset, bottom: 4,
                trailing: SidebarRowMetrics.inset)
        )
        .contentShape(Rectangle())
    }
}

/// A chat's row, which reads the chat itself, so only its own changes draw it again. One
/// view per chat whatever it shows, so the lazy stack counts its rows without making them.
private struct EntryRow: View {
    let id: String
    let archived: Bool
    @Environment(Shell.self) private var shell

    var body: some View {
        VStack(spacing: 0) {
            switch shell.sidebarEntry(id) {
            case .session(let session):
                ChatRow(session: session, finished: session.state == .closed)
                // Its pixies and running subagents, joined to it by tree lines (B46).
                if !archived {
                    ChatTreeView(chat: session)
                }
            case .claudeChat(let chat): ClaudeChatRow(chat: chat)
            case nil: EmptyView()
            }
        }
    }
}

/// The sidebar's first control, which Focus sidebar gives the keyboard once it shows.
struct SidebarFocusTarget: ViewModifier {
    var active = true
    @Environment(Shell.self) private var shell
    @FocusState private var focused: Bool

    func body(content: Content) -> some View {
        content
            .focused($focused)
            .task(id: shell.sidebarFocusPending) {
                guard active, shell.sidebarFocusPending else { return }
                shell.sidebarFocusPending = false
                // Buttons take the keyboard only with Keyboard navigation on in System
                // Settings; without it the keyboard stays where it was, not nowhere (B147).
                guard NSApp.isFullKeyboardAccessEnabled else { return }
                // Once the control is in the window, as the composer's focus waits.
                await Task.yield()
                focused = true
            }
    }
}

/// The squeezed sidebar: one status dot per chat (B83). A click anywhere on the strip,
/// a dot included, opens the sidebar, as does the footer's triangle; a dot still shows
/// its chat's title on hover, drags, and has the chat's menu.
private struct SidebarRail: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let project = shell.project ?? ""
        let rows = shell.sidebarGroups(in: project)
            .filter { $0.kind != .archived }
            .flatMap(\.rows)
        ScrollView {
            VStack(spacing: 0) {
                ForEach(rows, id: \.self) { id in
                    RailEntry(id: id)
                }
            }
            .frame(maxWidth: .infinity)
        }
        .scrollIndicators(.never)
        .safeAreaInset(edge: .bottom, spacing: 0) { UpdateRailDot() }
        .padding(.top, 10)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .contentShape(Rectangle())
        .pointerStyle(.link)
        .onTapGesture { shell.update { $0.leftCollapsed = false } }
        .help("Open sidebar")
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Open sidebar")
        .accessibilityAddTraits(.isButton)
        .accessibilityAction { shell.update { $0.leftCollapsed = false } }
    }
}

private struct RailEntry: View {
    let id: String
    @Environment(Shell.self) private var shell

    var body: some View {
        if let entry = shell.sidebarEntry(id) {
            RailChat(entry: entry, isOpen: shell.rowState(of: id) != .closed)
        }
    }
}

private struct RailChat: View {
    let entry: SidebarEntry
    let isOpen: Bool
    @Environment(Shell.self) private var shell
    @Environment(\.accentColors) private var accent
    @State private var hovering = false

    var body: some View {
        let tone = tone
        // A plain circle rather than StatusDot, which hides itself from accessibility.
        Circle().fill(tone.color).frame(width: 7, height: 7)
            .frame(maxWidth: .infinity)
            .frame(height: 14)
            .background(
                isOpen ? accent.selection : hovering ? Palette.soft : .clear,
                in: .rounded(Radius.chip)
            )
            .padding(.horizontal, 3)
            .contentShape(Rectangle())
            .pointerStyle(.link)
            .onHover { hovering = $0 }
            .onTapGesture { shell.update { $0.leftCollapsed = false } }
            .onDrag {
                shell.dragging = .chat(entry.id)
                return .chat(entry.id)
            } preview: {
                DragGhost(title: entry.title, tone: tone)
            }
            .contextMenu { EntryActions(entry: entry) }
            .help(help)
            .accessibilityElement()
            .accessibilityLabel("\(entry.title), \(status)")
            .accessibilityAddTraits(.isButton)
            .accessibilityAction { shell.update { $0.leftCollapsed = false } }
    }

    private var tone: StatusTone {
        if case .session(let session) = entry {
            return shell.tone(of: session)
        }
        return .done
    }

    private var status: String {
        switch entry {
        case .session(let session): shell.statusLabel(of: session)
        case .claudeChat(let chat): "\(chat.engineName) chat"
        }
    }

    private var help: String {
        if case .claudeChat(let chat) = entry {
            return "\(entry.title) (\(chat.engineName))"
        }
        return entry.title
    }
}

/// The actions of a sidebar entry's context menu.
private struct EntryActions: View {
    let entry: SidebarEntry

    var body: some View {
        switch entry {
        case .session(let session): ChatActions(session: session)
        case .claudeChat(let chat): ClaudeChatActions(chat: chat)
        }
    }
}
