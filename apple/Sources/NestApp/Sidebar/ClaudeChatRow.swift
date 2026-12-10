import NestKit
import SwiftUI

/// A Claude Code or Codex chat in the sidebar's Idle group: status dot and title over where
/// it works (its worktree, or the project folder's current branch) and whether Claude Code
/// has it open. Click opens its read-only history; drag splits.
struct ClaudeChatRow: View {
    let chat: ClaudeChat
    @Environment(Shell.self) private var shell
    @Environment(\.revealsHoverControls) private var revealsHoverControls
    @State private var hovering = false
    @FocusState private var focus: RowFocus?

    private var showsMenu: Bool { hovering || revealsHoverControls || focus != nil }

    var body: some View {
        let pane = chat.paneID
        let rowState = shell.rowState(of: pane)
        let isOpen = rowState != .closed
        let place = ChatPlace.of(chat, repo: shell.repo)
        return HStack(alignment: .firstTextBaseline, spacing: 8) {
            // A plain dot in the same slot as the chat rows' marks, so the titles line up.
            StatusMark(tone: .done, animates: false)
            VStack(alignment: .leading, spacing: 1) {
                Text(chat.title)
                    .font(.ui(TypeSize.ui))
                    .foregroundStyle(rowState.titleColor)
                    .lineLimit(1)
                    // Room for the "...", which sits on the title's line.
                    .padding(.trailing, showsMenu ? 20 : 0)
                HStack(spacing: 4) {
                    if let place {
                        PlaceMark(place: place, project: chat.repo)
                    }
                    if chat.isOpenInClaudeCode {
                        if place != nil {
                            Text("·")
                        }
                        Text("open there")
                    }
                    Spacer(minLength: 4)
                    EngineBadge(engine: RowEngine(chat))
                }
                .font(.ui(TypeSize.meta))
                .foregroundStyle(Palette.t3)
                .lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, SidebarRowMetrics.inset)
        .padding(.vertical, 5)
        .frame(minHeight: SidebarRowMetrics.height)
        .sidebarRow(rowState, hovering: hovering)
        .overlay(alignment: .topTrailing) {
            if showsMenu {
                RowActionsMenu(title: chat.title) { ClaudeChatActions(chat: chat) }
                    .focused($focus, equals: .control)
                    .padding(SidebarRowMetrics.menuInsets)
            }
        }
        .contentShape(Rectangle())
        .pointerStyle(.link)
        .onHover { hovering = $0 }
        .onTapGesture { shell.openChat(pane) }
        .keyboardActivatable { shell.openChat(pane) }
        .focused($focus, equals: .row)
        .onDrag {
            shell.dragging = .chat(pane)
            return .chat(pane)
        } preview: {
            DragGhost(title: chat.title, tone: .done)
        }
        .contextMenu { ClaudeChatActions(chat: chat) }
        .opacity(shell.dragging == .chat(pane) ? 0.45 : 1)
        .help(chat.help)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            "\(chat.title), \(chat.engineName) chat\(place.map { ", \($0.accessibilityLabel)" } ?? "")\(chat.isOpenInClaudeCode ? ", open in Claude Code" : "")\(isOpen ? ", open" : "")"
        )
        .accessibilityAddTraits(.isButton)
        .accessibilityAction { shell.openChat(pane) }
    }
}

/// Open, continue in Nest, and archive or unarchive.
struct ClaudeChatActions: View {
    let chat: ClaudeChat
    @Environment(Shell.self) private var shell

    var body: some View {
        Button {
            shell.openChat(chat.paneID)
        } label: {
            Label("Open", systemImage: Icon.open)
        }
        Button {
            shell.continueInNest(chat.paneID)
        } label: {
            Label("Continue in Nest", systemImage: Icon.spark)
        }
        Divider()
        Button {
            shell.setArchived(chat, !chat.archived)
        } label: {
            Label(chat.archived ? "Unarchive" : "Archive", systemImage: Icon.archive)
        }
    }
}
