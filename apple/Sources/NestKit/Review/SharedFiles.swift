import Foundation

/// Who else edited a shared file: another open chat, the user while no chat worked there,
/// or an edit Nest cannot place.
public enum SharedPeerKind: String, UnknownSafeEnum {
    case chat, you
    case unknown
}

/// Someone else who also edited a file of an in-place chat (B177.3).
public struct SharedFilePeer: Decodable, Sendable, Hashable {
    public var kind: SharedPeerKind
    /// The other chat; nil for the user and for someone else.
    public var sessionID: String?
    public var title: String

    public init(kind: SharedPeerKind = .chat, sessionID: String?, title: String) {
        self.kind = kind
        self.sessionID = sessionID
        self.title = title
    }

    enum CodingKeys: String, CodingKey {
        case kind, title
        case sessionID = "session_id"
    }

    /// Daemons before B177.3.1 name only other chats.
    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        kind = try container.decodeIfPresent(SharedPeerKind.self, forKey: .kind) ?? .chat
        sessionID = try container.decodeIfPresent(String.self, forKey: .sessionID)
        title = try container.decode(String.self, forKey: .title)
    }

    /// The peer in a sentence: a chat by its title, else "you" or "someone else".
    public var name: String {
        switch kind {
        case .chat: title
        case .you: "you"
        case .unknown: "someone else"
        }
    }

    /// "Chat B", "Chat B and you", "Chat B, Chat C and someone else".
    public static func names(_ peers: [SharedFilePeer]) -> String {
        let names = peers.map(\.name)
        guard let last = names.last else { return "another chat" }
        return names.count == 1 ? last : "\(names.dropLast().joined(separator: ", ")) and \(last)"
    }
}

/// Shared-file state on an in-place review file (B177.3).
public struct SharedFileInfo: Decodable, Sendable, Hashable {
    public var others: [SharedFilePeer]
    /// The chat the user picked to commit the file; nil while none is picked.
    public var takenBy: String?
    public var takenByTitle: String?
    /// This chat cannot commit the file now: no chat is picked, or another chat is.
    public var heldBack: Bool
    /// What the file held when the review was read; a pick sends it back.
    public var contentOID: String

    enum CodingKeys: String, CodingKey {
        case others
        case takenBy = "taken_by"
        case takenByTitle = "taken_by_title"
        case heldBack = "held_back"
        case contentOID = "content_oid"
    }

    /// The file waits for the user to pick a chat.
    public var waitsForPick: Bool { heldBack && takenBy == nil }

    /// "Also edited by Chat B."
    public var alsoEdited: String { "Also edited by \(SharedFilePeer.names(others))." }

    /// The badge on the file's row.
    public var badge: String {
        guard heldBack else { return "Shared · This chat" }
        return takenByTitle.map { "Shared · \($0)" } ?? "Shared · Held back"
    }

    /// "Chat B takes this file." once another chat took it.
    public func takenNote(in session: String) -> String? {
        guard let takenBy, takenBy != session, let takenByTitle else { return nil }
        return "\(takenByTitle) takes this file."
    }

    /// Who can take the file in `session`'s review: nobody, this chat, each other open chat.
    public func owners(in session: String) -> [SharedFileOwner] {
        let chats = others.filter { $0.kind == .chat }.compactMap { peer in
            peer.sessionID.map { SharedFileOwner(id: $0, title: peer.title) }
        }
        return [
            SharedFileOwner(id: nil, title: "Hold back"),
            SharedFileOwner(id: session, title: "This chat"),
        ] + chats
    }

    /// The picker's title now.
    public func ownerTitle(in session: String) -> String {
        owners(in: session).first { $0.id == takenBy }?.title ?? "Hold back"
    }

    /// The picker's label.
    public static let pickerLabel = "Commit in"
}

/// One choice of a shared file's picker; `id` is the chat that takes it, nil holds it back.
public struct SharedFileOwner: Sendable, Hashable, Identifiable {
    public var id: String?
    public var title: String
}

extension SessionDiff {
    /// Files marked shared with someone else.
    public var sharedFiles: [FileDiff] {
        files.filter { $0.shared != nil }
    }

    /// Shared files that wait for the user to pick a chat.
    public var waitingFiles: [FileDiff] {
        files.filter { $0.shared?.waitsForPick == true }
    }

    /// The files this chat can commit now; `fallback` when none is shared.
    public func committablePaths(fallback: [String]? = nil) -> [String] {
        if sharedFiles.isEmpty, let fallback {
            return fallback
        }
        return files.filter { $0.shared?.heldBack != true }.map(\.path)
    }

    /// "1 shared file held back until you pick a chat", or nil while none waits.
    public var waitingNote: String? {
        SharedFiles.waitingNote(count: waitingFiles.count)
    }
}

extension ReviewSummary {
    /// The card's line while shared files wait for a pick.
    public var waitingNote: String? {
        SharedFiles.waitingNote(count: heldBackPaths.count)
    }
}

/// The words every app uses for shared files.
public enum SharedFiles {
    static func waitingNote(count: Int) -> String? {
        switch count {
        case 0: nil
        case 1: "1 shared file held back until you pick a chat"
        default: "\(count) shared files held back until you pick a chat"
        }
    }

    /// The rewind sheet's toggle that lets Restore undo someone else's edits.
    public static let undoToggle = "Undo them too"
}

/// The one warning before a rewind undoes someone else's later edits.
public struct SharedRewindWarning: Sendable, Hashable {
    /// "Restoring also undoes later edits by Chat B:"
    public var text: String
    /// "notes.md · Chat B", one per file.
    public var files: [String]

    public init(_ shared: [SharedRewindFile]) {
        var seen: Set<String> = []
        let peers = shared.flatMap(\.others).filter {
            seen.insert($0.sessionID ?? $0.kind.rawValue).inserted
        }
        text = "Restoring also undoes later edits by \(SharedFilePeer.names(peers)):"
        files = shared.map { "\($0.path) · \(SharedFilePeer.names($0.others))" }
    }
}
