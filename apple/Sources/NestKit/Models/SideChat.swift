import Foundation

/// State of an ephemeral side chat attached to a chat (B177.8).
public enum SideChatState: String, UnknownSafeEnum {
    case idle
    case running
    case error
    case unknown
}

/// Speaker of one turn in a side chat.
public enum SideChatRole: String, UnknownSafeEnum {
    case user
    case assistant
    case unknown
}

/// One turn in a side chat.
public struct SideChatMessage: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var role: SideChatRole
    public var text: String
    public var createdAt: Date
    public var broughtBack: Bool

    public init(
        id: String, role: SideChatRole, text: String, createdAt: Date = Date(),
        broughtBack: Bool = false
    ) {
        self.id = id
        self.role = role
        self.text = text
        self.createdAt = createdAt
        self.broughtBack = broughtBack
    }

    enum CodingKeys: String, CodingKey {
        case id, role, text
        case createdAt = "created_at"
        case broughtBack = "brought_back"
    }
}

/// Current state of a session's side chat, returned by the API and `side_chat.updated`.
public struct SideChatView: Codable, Sendable, Hashable {
    public var sessionID: String
    public var state: SideChatState
    public var messages: [SideChatMessage]
    public var streamingText: String
    public var error: String?

    public init(
        sessionID: String, state: SideChatState = .idle, messages: [SideChatMessage] = [],
        streamingText: String = "", error: String? = nil
    ) {
        self.sessionID = sessionID
        self.state = state
        self.messages = messages
        self.streamingText = streamingText
        self.error = error
    }

    enum CodingKeys: String, CodingKey {
        case sessionID = "session_id"
        case state, messages
        case streamingText = "streaming_text"
        case error
    }
}

public struct SideChatSendRequest: Encodable, Sendable {
    public var text: String

    public init(text: String) {
        self.text = text
    }
}

public struct SideChatBringBackRequest: Encodable, Sendable {
    public var messageID: String?
    public var note: String?
    public var close: Bool

    public init(messageID: String? = nil, note: String? = nil, close: Bool = false) {
        self.messageID = messageID
        self.note = note
        self.close = close
    }

    enum CodingKeys: String, CodingKey {
        case messageID = "message_id"
        case note, close
    }
}
