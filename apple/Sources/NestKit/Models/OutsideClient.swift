import Foundation

/// An app or command outside Nest that may work with its chats (B151).
public enum OutsideClientKind: String, UnknownSafeEnum {
    case claudeCode = "claude_code"
    case codex, other, shell
    case unknown
}

/// How far a client may go; each level includes the ones before it.
public enum OutsideAccess: String, UnknownSafeEnum, CaseIterable {
    case read, message, full
    case unknown

    public static var choices: [OutsideAccess] { [.read, .message, .full] }

    public var title: String {
        switch self {
        case .read: "Read only"
        case .message: "Read and message"
        case .full: "Full"
        case .unknown: "Unknown"
        }
    }

    /// The Access menu's line under the title (B173).
    public var detail: String {
        switch self {
        case .read: "Sees projects, chats and pixies, and reads a chat"
        case .message: "Also sends a message to a chat"
        case .full: "Also starts a chat and calls a pixie or team"
        case .unknown: ""
        }
    }
}

/// `GET /api/outside-clients`: one client as Settings > Terminal agents shows it.
public struct OutsideClient: Decodable, Sendable, Hashable, Identifiable {
    public var kind: OutsideClientKind
    public var label: String
    public var on: Bool
    public var access: OutsideAccess?
    public var turnedOnAt: Date?
    public var lastSeenAt: Date?
    /// What an app runs to reach Nest, or the `nest` command itself; nil when not installed.
    public var command: [String]?

    public var id: String { kind.rawValue }

    /// What switching it on allows, shown while the pointer rests on its label (B173).
    public var help: String {
        let who =
            switch kind {
            case .claudeCode: "Claude Code"
            case .codex: "Codex"
            case .shell: "the nest command in a terminal"
            case .other, .unknown: "another app that speaks MCP"
            }
        return
            "Lets \(who) work with your Nest chats from outside Nest. Access sets how far: read them, also message them, or also start chats and call pixies."
    }

    public init(
        kind: OutsideClientKind, label: String, on: Bool = false, access: OutsideAccess? = nil,
        command: [String]? = nil
    ) {
        self.kind = kind
        self.label = label
        self.on = on
        self.access = access
        self.command = command
    }

    /// The line to give an app Nest does not set up, or the command's own path; nil for
    /// Claude Code and Codex, whose config Nest writes.
    public var commandLine: String? {
        guard let command, kind == .other || kind == .shell else { return nil }
        return command.map { $0.contains(" ") ? "\"\($0)\"" : $0 }.joined(separator: " ")
    }

    enum CodingKeys: String, CodingKey {
        case kind, label, on, access, command
        case turnedOnAt = "turned_on_at"
        case lastSeenAt = "last_seen_at"
    }
}

/// `PUT /api/outside-clients/{kind}`.
struct OutsideTurnOn: Encodable {
    var access: OutsideAccess
}
