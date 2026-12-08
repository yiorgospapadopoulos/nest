import Foundation

/// Chats another chat started with its `start_chat` tool (B177.8.1). They are normal chats,
/// listed under the chat that started them while its row shows that tree, else on their
/// own.
public enum SpawnedChats {
    /// Whether a chat's row shows the chats it started under it: not archived or closed.
    public static func hosts(_ parent: Session) -> Bool {
        !parent.isArchived && parent.state != .closed
    }

    /// The chats `parent` started that its tree lists, oldest first; archived ones stay in
    /// Archived.
    public static func children(of parent: String, in sessions: [Session]) -> [Session] {
        sessions.filter { $0.startedBySession == parent && !$0.isArchived }
            .sorted { ($0.createdAt, $0.id) < ($1.createdAt, $1.id) }
    }

    /// The list without the chats shown under their parent's row in it. A pinned or
    /// archived chat keeps its own group's row.
    public static func topLevel(_ sessions: [Session]) -> [Session] {
        let hosting = Set(sessions.filter(hosts).map(\.id))
        return sessions.filter { session in
            guard let parent = session.startedBySession, hosting.contains(parent) else {
                return true
            }
            return session.pinned || session.isArchived
        }
    }
}
