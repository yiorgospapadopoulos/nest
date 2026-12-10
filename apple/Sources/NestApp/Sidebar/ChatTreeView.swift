import NestKit
import SwiftUI

/// The tree under a chat in the sidebar (B46): "Pixies" with the pixies and teams the chat
/// called (they stay after they finish), "Chats" with the chats it started (B177.8.1), then
/// "Subagents" with those still working, joined by tree lines. Under each started chat, its
/// own pixies, teams and working subagents (D234). A pixie's or subagent's row opens its
/// work read-only in the chat it belongs to, a started chat's row opens that chat; on hover
/// a pixie's or team's "..." has Send away, a chat's has its actions, and a subagent has
/// Stop.
struct ChatTreeView: View {
    let chat: Session
    @Environment(Shell.self) private var shell

    var body: some View {
        let spawned =
            SpawnedChats.hosts(chat)
            ? shell.sessions.started(by: chat.id).map {
                SpawnedChat(
                    session: $0, tone: shell.tone(of: $0),
                    group: shell.chatPixies.group(session: $0.id),
                    agents: shell.activity.agents(session: $0.id))
            } : []
        let rows = ChatTree.rows(
            group: shell.chatPixies.group(session: chat.id),
            agents: shell.activity.agents(session: chat.id), pixies: shell.pixies.pixies,
            teams: shell.pixies.teams, chats: spawned,
            chatsOpen: shell.foldedRows[Self.chatsFoldKey(chat.id)] ?? true)
        if !rows.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(rows) { row in
                    ChatTreeLine(chat: row.owner ?? chat.id, row: row)
                }
            }
            // The tree's line starts under the centre of the chat's status mark slot.
            .padding(.leading, SidebarRowMetrics.inset + 1.5)
            .padding(.bottom, 2)
            .task(id: otherRepos(spawned)) {
                await shell.branchMaps.loadMissing(otherRepos(spawned))
            }
        }
    }

    /// The other projects with git the started chats work in, for their branches' colours.
    private func otherRepos(_ spawned: [SpawnedChat]) -> [String] {
        spawned.map(\.session.repo).filter {
            $0 != shell.project && shell.app.repo($0)?.git == true
        }
    }

    /// The key of a chat's "Chats" fold, kept with the shell's other folds; open until the
    /// user folds it.
    static func chatsFoldKey(_ chat: String) -> String { "chats-\(chat)" }
}

private struct ChatTreeLine: View {
    /// The chat the row belongs to: the tree's chat, or the started chat it is under.
    let chat: String
    let row: ChatTreeRow
    @Environment(Shell.self) private var shell
    @Environment(\.revealsHoverControls) private var reveal
    @Environment(\.reducedMotion) private var reduceMotion
    @State private var hovering = false
    @FocusState private var focus: RowFocus?
    /// The width of a row's sprite, spinner or team icon, so names line up.
    private static let icon = 16.0
    /// A started chat's title line, whose middle is where any row's icon has its own.
    private static let titleLine = 18.0

    var body: some View {
        let group = isGroup
        let controls =
            showsControls
            && (sendAway != nil || stoppable != nil || spawned != nil)
        HStack(spacing: 0) {
            TreeGuides(guides: row.guides, isLast: row.isLast, middle: group ? 10 : 12)
                .frame(width: TreeGuides.step * Double(row.depth + 1))
            content
                .font(.ui(TypeSize.ui))
                .lineLimit(1)
                .padding(.horizontal, group ? 3 : 5)
                .padding(.trailing, controls && spawned == nil ? 20 : 0)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
                .background(fill, in: .rounded(Radius.row))
                .overlay(alignment: spawned == nil ? .trailing : .topTrailing) {
                    if controls {
                        if let spawned {
                            RowActionsMenu(title: title) { ChatActions(session: spawned) }
                                .focused($focus, equals: .control)
                                .padding(SidebarRowMetrics.menuInsets)
                        } else if sendAway != nil {
                            RowActionsMenu(title: title) { actions }
                                .focused($focus, equals: .control)
                                .padding(.trailing, 2)
                        } else if let stoppable {
                            StopTaskButton(chat: chat, task: stoppable)
                                .focused($focus, equals: .control)
                                .padding(.trailing, 3)
                        }
                    }
                }
                .contentShape(Rectangle())
                .pointerStyle(activatable ? .link : nil)
                .onHover { hovering = $0 }
                .onTapGesture(perform: open)
                .keyboardActivatable(activatable, perform: open)
                .focused($focus, equals: .row)
        }
        .frame(height: group ? 20 : spawned == nil ? 24 : 38)
        .contextMenu { actions }
        .modifier(SpawnedChatDrag(session: spawned))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibility)
        .accessibilityAddTraits(activatable ? .isButton : [])
        .accessibilityAction { open() }
        .accessibilityActions { actions }
        .help(help)
    }

    private var showsControls: Bool { hovering || reveal || focus != nil }

    /// A started chat open in a pane fills as its own chat row would (D234); any other
    /// row only on hover.
    private var fill: Color {
        if let spawned {
            switch shell.rowState(of: spawned.id) {
            case .focused: return Palette.sidebarRowFocused
            case .open: return Palette.sidebarRowOpen
            case .closed: break
            }
        }
        return hovering && !isGroup ? Palette.soft : .clear
    }

    private var isGroup: Bool {
        switch row.kind {
        case .group, .chats: true
        default: false
        }
    }

    private var activatable: Bool {
        switch row.kind {
        case .chats, .chat: true
        default: target != nil
        }
    }

    private func open() {
        switch row.kind {
        case .chats(_, let open):
            withAnimation(reduceMotion ? nil : .smooth(duration: 0.2)) {
                shell.foldedRows[ChatTreeView.chatsFoldKey(chat)] = !open
            }
        case .chat(let spawned):
            let session = spawned.session
            if session.repo == shell.project {
                shell.openChat(session.id)
            } else {
                shell.reveal(chat: session.id, in: session.repo)
            }
        default:
            if let target {
                shell.openWork(target)
            }
        }
    }

    /// Send away for a pixie or team, a chat row's actions for a started chat, Stop for a
    /// subagent: the hover controls' actions, for the right-click menu and VoiceOver too.
    @ViewBuilder private var actions: some View {
        if let spawned {
            ChatActions(session: spawned)
        } else if let sendAway {
            Button {
                shell.sendAway(sendAway, from: chat, name: title)
            } label: {
                Label("Send away", systemImage: Icon.sendAway)
            }
        } else if let stoppable, shell.activity.canStop(session: chat),
            shell.supports(.stopTask, chat: chat)
        {
            Button {
                shell.stopTask(stoppable, in: chat)
            } label: {
                Label("Stop", systemImage: Icon.stop)
            }
        }
    }

    @ViewBuilder private var content: some View {
        switch row.kind {
        case .group(let group):
            Text(group.title)
                .font(.ui(TypeSize.meta))
                .foregroundStyle(Palette.t3)
        case .pixie(let pixie, let entry):
            HStack(spacing: 6) {
                SpriteView(
                    mascot: pixie.mascot, color: pixie.color, size: 12,
                    working: entry.state.isRunning, phaseKey: pixie.id
                )
                .frame(width: Self.icon)
                Text(pixie.name).foregroundStyle(Color(hex: pixie.color))
                Spacer(minLength: 4)
                StateMark(state: entry.state)
            }
        case .team(let team, let color, let entry):
            HStack(spacing: 6) {
                let icon = TeamIcon.cells(of: entry, pixies: shell.pixies.pixies)
                if icon.isEmpty {
                    Image(systemName: Icon.team)
                        .font(.system(size: 9, weight: .semibold))
                        .frame(width: Self.icon)
                        .foregroundStyle(color.map { Color(hex: $0) } ?? Palette.t2)
                } else {
                    TeamIconView(cells: icon)
                }
                Text(team.name)
                    .fontWeight(.medium)
                    .foregroundStyle(color.map { Color(hex: $0) } ?? Palette.t2)
                Text("@\(team.handle)")
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(Palette.t3)
                Spacer(minLength: 4)
                StateMark(state: entry.state)
            }
        case .member(let pixie, let leader, let state, _):
            HStack(spacing: 6) {
                SpriteView(
                    mascot: pixie.mascot, color: pixie.color, size: 11,
                    working: state?.isRunning ?? false, phaseKey: pixie.id
                )
                .frame(width: Self.icon)
                Text(pixie.name).foregroundStyle(Palette.t1)
                if leader {
                    Text("Leader")
                        .font(.ui(TypeSize.micro, .medium))
                        .foregroundStyle(Palette.t2)
                        .padding(.horizontal, 4)
                        .padding(.vertical, 1)
                        .background(Palette.soft, in: .rounded(Radius.button))
                }
                Spacer(minLength: 4)
                StateMark(state: state)
            }
        case .chats(let title, let open):
            HStack(spacing: 4) {
                Text(title)
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(Palette.t3)
                Image(systemName: Icon.chevron)
                    .font(.system(size: 7, weight: .semibold))
                    .rotationEffect(.degrees(open ? 0 : -90))
                    .foregroundStyle(Palette.t3)
            }
        case .chat(let spawned):
            // As the chat's row in the list, its second line starting under its title.
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 6) {
                    StatusMark(tone: spawned.tone, slot: false)
                        .frame(width: Self.icon)
                    ChatRowTitle(
                        session: spawned.session,
                        color: shell.rowState(of: spawned.session.id).titleColor)
                }
                .frame(height: Self.titleLine)
                // Room for the "...", which sits on the title's line.
                .padding(.trailing, showsControls ? 20 : 0)
                ChatLine(session: spawned.session)
                    .padding(.leading, Self.icon + 6)
            }
            .padding(.trailing, SidebarRowMetrics.inset - 5)
        case .subagent(let agent):
            HStack(spacing: 6) {
                Fireflies(height: 9)
                    .frame(width: Self.icon)
                Text(agent.name).foregroundStyle(Palette.t1)
                if let detail = agent.activity ?? agent.description {
                    Text(detail)
                        .font(.mono(TypeSize.meta))
                        .foregroundStyle(Palette.t3)
                        .truncationMode(.middle)
                }
            }
        }
    }

    /// What a click opens.
    private var target: WorkTarget? {
        switch row.kind {
        case .group: nil
        case .pixie(let pixie, _), .member(let pixie, _, _, _):
            .pixie(session: chat, pixieID: pixie.id)
        case .team(let team, _, let entry):
            .team(session: chat, teamID: team.id, members: entry.members.map(\.pixieID))
        case .subagent(let agent): .subagent(session: chat, toolUseID: agent.id)
        case .chats, .chat: nil
        }
    }

    /// A started chat's session: a normal chat, with a chat row's actions.
    private var spawned: Session? {
        if case .chat(let spawned) = row.kind { spawned.session } else { nil }
    }

    /// A subagent can be stopped by its Agent call; the turn goes on.
    private var stoppable: String? {
        if case .subagent(let agent) = row.kind { agent.id } else { nil }
    }

    /// A pixie or team leaves the chat's group with Send away; members go with their team.
    private var sendAway: ChatPixieEntry? {
        switch row.kind {
        case .pixie(_, let entry), .team(_, _, let entry): entry
        default: nil
        }
    }

    private var title: String {
        switch row.kind {
        case .group(let group): group.title
        case .pixie(let pixie, _), .member(let pixie, _, _, _): pixie.name
        case .team(let team, _, _): team.name
        case .subagent(let agent): agent.name
        case .chats: "Chats"
        case .chat(let spawned): spawned.session.title
        }
    }

    private var accessibility: String {
        switch row.kind {
        case .group(let group): group.title
        case .pixie(let pixie, let entry): "Pixie \(pixie.name), \(entry.state.label)"
        case .team(let team, _, let entry):
            "Team \(team.name), @\(team.handle), \(entry.state.label)"
        case .member(let pixie, let leader, let state, _):
            "\(pixie.name)\(leader ? ", leader" : ""), \(ChatTree.label(of: state))"
        case .subagent(let agent): "Subagent \(agent.name), working"
        case .chats(let title, let open): "\(title), \(open ? "open" : "folded")"
        case .chat(let spawned):
            shell.rowAccessibility(of: spawned.session)
        }
    }

    private var help: String {
        switch row.kind {
        case .group: ""
        case .chats(_, let open):
            open ? "Hide the chats this chat started" : "Show the chats this chat started"
        case .chat(let spawned): "Open \(spawned.session.title)"
        case .subagent(let agent):
            "\(agent.name): \(agent.description ?? "working"). Click to read its transcript."
        default: "Open \(title)'s work in this chat"
        }
    }
}

/// A started chat's row drags into the workspace as a chat row does, to open it beside the
/// others; a chat of another project does not.
private struct SpawnedChatDrag: ViewModifier {
    let session: Session?
    @Environment(Shell.self) private var shell

    func body(content: Content) -> some View {
        if let session, session.repo == shell.project {
            content
                .onDrag {
                    shell.dragging = .chat(session.id)
                    return .chat(session.id)
                } preview: {
                    DragGhost(title: session.title, tone: shell.tone(of: session))
                }
                .opacity(shell.dragging == .chat(session.id) ? 0.45 : 1)
        } else {
            content
        }
    }
}

/// A call's state at a row's end: a spinner while it works, else its word.
private struct StateMark: View {
    let state: PixieCallState?

    var body: some View {
        if state == .running {
            Fireflies(height: 9)
                .accessibilityHidden(true)
        } else {
            Text(ChatTree.label(of: state))
                .font(.ui(TypeSize.meta))
                .foregroundStyle(state == .failed ? StatusTone.failed.color : Palette.t3)
        }
    }
}

/// The tree lines left of a row: a line for each level above whose parent has more
/// children below, then this row's elbow.
struct TreeGuides: View {
    static let step = 12.0
    let guides: [Bool]
    let isLast: Bool
    /// How far down the row its icon's centre sits, which the elbow meets.
    let middle: Double

    var body: some View {
        Canvas { context, size in
            var path = Path()
            let middle = middle + 0.5
            for (level, continues) in guides.enumerated() where continues {
                let x = Self.step * Double(level) + 4.5
                path.move(to: CGPoint(x: x, y: 0))
                path.addLine(to: CGPoint(x: x, y: size.height))
            }
            let x = Self.step * Double(guides.count) + 4.5
            path.move(to: CGPoint(x: x, y: 0))
            path.addLine(to: CGPoint(x: x, y: isLast ? middle : size.height))
            path.move(to: CGPoint(x: x, y: middle))
            path.addLine(to: CGPoint(x: x + Self.step - 3, y: middle))
            context.stroke(path, with: .color(Palette.divider), lineWidth: 1)
        }
        .accessibilityHidden(true)
    }
}
