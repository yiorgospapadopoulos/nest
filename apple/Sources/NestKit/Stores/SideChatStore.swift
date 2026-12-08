import Foundation
import Observation

/// Ephemeral side chats attached to any chat (B177.8): seeded from the main chat's context,
/// streamed live via ephemeral events, and optionally brought back into the main chat.
@MainActor @Observable
public final class SideChatStore {
    /// Known side chats by main session id.
    public private(set) var views: [String: SideChatView] = [:]

    let api: any NestAPI

    public init(api: any NestAPI) {
        self.api = api
    }

    public func view(of session: String) -> SideChatView? {
        views[session]
    }

    /// True while a side chat is running or has messages waiting in memory.
    public func isActive(_ session: String) -> Bool {
        guard let view = views[session] else { return false }
        return view.state == .running || !view.messages.isEmpty
    }

    /// Quietly reads the session's current side chat; older daemons without the endpoint are ignored.
    public func load(_ session: String) async {
        guard let view = try? await api.sideChat(session) else { return }
        views[session] = view
    }

    @discardableResult
    public func send(_ session: String, text: String) async throws -> SideChatView {
        let view = try await api.sendSideChat(session, text: text)
        views[session] = view
        return view
    }

    @discardableResult
    public func stop(_ session: String) async throws -> SideChatView {
        let view = try await api.stopSideChat(session)
        views[session] = view
        return view
    }

    @discardableResult
    public func bringBack(
        _ session: String, messageID: String? = nil, note: String? = nil, close: Bool = false
    ) async throws -> SentMessage {
        let sent = try await api.bringSideChatBack(
            session, SideChatBringBackRequest(messageID: messageID, note: note, close: close))
        if close {
            views[session] = nil
        }
        return sent
    }

    public func close(_ session: String) async throws {
        try await api.closeSideChat(session)
        views[session] = nil
    }

    public func reset() {
        views = [:]
    }

    public func apply(_ event: Event) {
        switch event.body {
        case .sideChatUpdated(let view):
            views[view.sessionID] = view
        case .sideChatDelta(let text):
            guard let id = event.sessionID, !text.isEmpty else { return }
            var current = views[id] ?? SideChatView(sessionID: id, state: .running)
            current.state = .running
            current.streamingText += text
            views[id] = current
        case .sideChatClosed:
            guard let id = event.sessionID else { return }
            views[id] = nil
        case .sessionDeleted(let id):
            views[id] = nil
        default:
            break
        }
    }
}
