import Foundation
import Observation

/// The side chats the Mac's panes show (B177.8.5): which are open, and which have an answer
/// the user has not seen, for the dot on the pane's side chat button. The side chat itself
/// is the web panel, which talks to the daemon.
@MainActor @Observable
public final class SideChatStore {
    /// Chats whose side chat is open beside them; it stays open across project tabs.
    public private(set) var open: Set<String> = []
    /// Chats whose side chat has an answer not read yet.
    public private(set) var unread: Set<String> = []
    /// Chats whose side chat was read, read again after a reconnect.
    @ObservationIgnored private var watched: Set<String> = []

    let api: any NestAPI

    public init(api: any NestAPI) {
        self.api = api
    }

    public func isOpen(_ session: String) -> Bool {
        open.contains(session)
    }

    public func setOpen(_ session: String, _ shown: Bool) {
        if shown {
            open.insert(session)
        } else {
            open.remove(session)
        }
    }

    /// Whether the dot shows: an unread answer while the side chat is closed.
    public func hasUnread(_ session: String) -> Bool {
        unread.contains(session) && !open.contains(session)
    }

    /// Reads the chat's side chat; none on the daemon drops the dot. Older daemons without
    /// the endpoint are ignored.
    public func load(_ session: String) async {
        watched.insert(session)
        guard let view = try? await api.sideChat(session) else {
            unread.remove(session)
            return
        }
        show(view, of: session)
    }

    /// The daemon is back: what changed while it was away is read again.
    public func reconnected() async {
        unread = []
        for session in watched {
            await load(session)
        }
    }

    public func apply(_ event: Event) {
        switch event.body {
        case .sideChatUpdated(let view):
            show(view, of: view.sessionID)
        case .sideChatClosed:
            guard let id = event.sessionID else { return }
            unread.remove(id)
        case .sessionDeleted(let id):
            unread.remove(id)
            open.remove(id)
            watched.remove(id)
        default:
            break
        }
    }

    private func show(_ view: SideChatView?, of session: String) {
        if view?.unread == true {
            unread.insert(session)
        } else {
            unread.remove(session)
        }
    }
}
