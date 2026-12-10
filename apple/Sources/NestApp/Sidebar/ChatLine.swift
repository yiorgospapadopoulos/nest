import NestKit
import SwiftUI

/// A chat's title in the sidebar, in the list and under the chat that started it, with a
/// pointer while the chat is using an app (B150).
struct ChatRowTitle: View {
    let session: Session
    let color: Color
    @Environment(Shell.self) private var shell

    var body: some View {
        HStack(spacing: 4) {
            Text(session.shownTitle)
                .font(.ui(TypeSize.ui))
                .foregroundStyle(color)
                .lineLimit(1)
            if !shell.model.computer.targets(of: session.id).isEmpty {
                Image(systemName: Icon.pointer)
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(Palette.inUse)
                    .help("Using an app")
                    .accessibilityLabel("Using an app")
            }
        }
    }
}

/// A chat's second line in the sidebar, in the list and under the chat that started it:
/// where it works in its branch's colour, its marks, and what it runs on at the right end.
/// `count` goes just before that: the earlier worktrees' button, in the list.
struct ChatLine<Count: View>: View {
    let session: Session
    @ViewBuilder let count: Count
    @Environment(Shell.self) private var shell

    var body: some View {
        let place = shell.place(of: session)
        HStack(spacing: 4) {
            if let place {
                PlaceMark(place: place, project: session.repo)
            }
            if let issue = ChatPlace.issueMark(of: session) {
                if place != nil {
                    Text("\u{00B7}")
                }
                Text(issue).monospacedDigit()
            }
            if session.pinned {
                Image(systemName: Icon.pin).font(.system(size: 8))
            }
            if let startedBy = PixieLabels.startedBy(session, pixies: shell.pixies.pixies) {
                StartedByMark(label: startedBy)
            }
            Spacer(minLength: 4)
            count
            EngineBadge(engine: shell.rowEngine(of: session))
        }
        .font(.ui(TypeSize.meta))
        .foregroundStyle(Palette.t3)
        .lineLimit(1)
    }
}

extension ChatLine where Count == EmptyView {
    init(session: Session) {
        self.init(session: session) { EmptyView() }
    }
}

/// What a chat runs on: its engine's mark, or a local model's shortened name.
struct EngineBadge: View {
    let engine: RowEngine

    var body: some View {
        Group {
            if let short = engine.short {
                Text(short).font(.mono(TypeSize.meta))
            } else {
                EngineMark(provider: engine.provider, size: 12)
            }
        }
        .foregroundStyle(Palette.t2)
        .fixedSize()
        .contentShape(Rectangle())
        .help(engine.label)
        .accessibilityHidden(true)
    }
}

extension Shell {
    /// Where the chat works, in its own project, which the sidebar may not be showing.
    func place(of session: Session) -> ChatPlace? {
        ChatPlace.of(session, repo: app.repo(session.repo))
    }

    func rowEngine(of session: Session) -> RowEngine {
        providers.rowEngine(of: session, claude: agents.catalog)
    }

    /// A chat's row in words: its title, its status and its second line.
    func rowAccessibility(of session: Session) -> String {
        let startedBy = PixieLabels.startedBy(session, pixies: pixies.pixies)?.text
        return [
            session.title, statusLabel(of: session), place(of: session)?.accessibilityLabel,
            session.earlierAccessibility, ChatPlace.issueAccessibility(of: session),
            startedBy, rowState(of: session.id) == .closed ? nil : "open",
            session.pinned ? "pinned" : nil,
            rowEngine(of: session).label,
        ]
        .compactMap { $0 }.joined(separator: ", ")
    }
}
