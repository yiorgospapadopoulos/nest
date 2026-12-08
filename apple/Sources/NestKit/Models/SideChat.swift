import Foundation

/// What the Mac reads of a chat's side chat (B177.8, B177.8.5): only whether an answer is
/// waiting to be read. The side chat itself is the web panel in the pane (D151).
public struct SideChatView: Codable, Sendable, Hashable {
    public var sessionID: String
    public var unread: Bool

    public init(sessionID: String, unread: Bool = false) {
        self.sessionID = sessionID
        self.unread = unread
    }

    enum CodingKeys: String, CodingKey {
        case sessionID = "session_id"
        case unread
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        sessionID = try container.decode(String.self, forKey: .sessionID)
        unread = try container.decodeIfPresent(Bool.self, forKey: .unread) ?? false
    }
}
