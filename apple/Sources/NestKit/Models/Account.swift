import Foundation

public enum ConnectorGroup: String, UnknownSafeEnum {
    case claudeAI = "claude.ai"
    case plugin
    case local
    case unknown
}

public enum ManageHint: String, UnknownSafeEnum {
    case claudeAI = "claude.ai"
    case claudeCode = "claude_code"
    case unknown
}

/// An MCP server or claude.ai connector with the status Claude Code last reported.
public struct Connector: Codable, Sendable, Hashable, Identifiable {
    public var name: String
    public var displayName: String
    public var group: ConnectorGroup
    /// connected, needs-auth, failed, pending, or whatever else Claude Code reports.
    public var status: String
    public var error: String?
    public var manageHint: ManageHint
    /// The session whose agent last reported it.
    public var source: String
    public var lastSeenAt: Date

    public var id: String { name }

    enum CodingKeys: String, CodingKey {
        case name, group, status, error, source
        case displayName = "display_name"
        case manageHint = "manage_hint"
        case lastSeenAt = "last_seen_at"
    }
}

public struct TokenTotals: Decodable, Sendable, Hashable {
    public var inputTokens: Int
    public var outputTokens: Int
    public var cacheCreationInputTokens: Int
    public var cacheReadInputTokens: Int
    /// All four components together.
    public var total: Int

    enum CodingKeys: String, CodingKey {
        case total
        case inputTokens = "input_tokens"
        case outputTokens = "output_tokens"
        case cacheCreationInputTokens = "cache_creation_input_tokens"
        case cacheReadInputTokens = "cache_read_input_tokens"
    }
}

/// A span of the usage chart, as `GET /api/usage/period` takes it.
public enum UsageUnit: String, Codable, Sendable, CaseIterable {
    case day, week, month, year

    /// "Day", as the period switch shows it.
    public var title: String { rawValue.capitalized }
}

/// One bar of a period: an hour of a day, a day of a week or month, or a month of a year.
public struct PeriodBar: Decodable, Sendable, Hashable {
    /// The bar's local start, sent with its UTC offset.
    public var start: Date
    public var tokens: Int
    /// Distinct chats in it.
    public var sessions: Int
    /// Whose its tokens are (B177.8.9): engines in the period's order, each one's models most
    /// tokens first. An older daemon sends none.
    public var parts: [UsagePart]?
}

/// One account's part of a period's tokens (B177.8.9); local models are not among them.
public struct AccountTokens: Decodable, Sendable, Hashable {
    public var provider: String
    /// Nil for tokens whose account is not known: from before Nest kept it, or of an engine
    /// without accounts.
    public var id: String?
    public var tokens: Int
}

/// One engine and model's tokens in a bar; the model is nil when it is not known.
public struct UsagePart: Decodable, Sendable, Hashable {
    public var provider: String
    public var model: String?
    public var tokens: Int
}

/// One engine's tokens in a project.
public struct EngineShare: Decodable, Sendable, Hashable {
    public var provider: String
    public var tokens: Int
}

/// One pixie's tokens in a period; a deleted pixie has a name and no id.
public struct PixieTokens: Decodable, Sendable, Hashable {
    public var id: String?
    public var name: String
    public var tokens: Int
}

/// One model's part of an engine's tokens (B177.8.9).
public struct ModelTokens: Decodable, Sendable, Hashable {
    /// Both nil for tokens from before Nest kept the model.
    public var model: String?
    public var label: String?
    public var tokens: Int
}

/// A repo's tokens in a period; every pixie chat counts as one "Pixies" entry.
public struct ProjectTokens: Decodable, Sendable, Hashable {
    public var name: String
    public var tokens: Int
    public var pixies: Bool
    /// Split by engine (B177.8.9); an older daemon sends none.
    public var engines: [EngineShare]?
}

/// One engine's part of a period's tokens (B91).
public struct EngineTokens: Decodable, Sendable, Hashable {
    /// The engine's name, as `GET /api/providers` gives it.
    public var provider: String
    public var tokens: Int
    /// Distinct chats on it.
    public var sessions: Int
    /// Most tokens first, those of an unknown model last (B177.8.9); an older daemon sends
    /// none.
    public var models: [ModelTokens]?

    public init(provider: String, tokens: Int, sessions: Int, models: [ModelTokens]? = nil) {
        self.provider = provider
        self.tokens = tokens
        self.sessions = sessions
        self.models = models
    }
}

/// `GET /api/usage/period`: the tokens of a day, week (from Monday), month or year, by the
/// daemon's local calendar. Every engine counts in the totals.
public struct UsagePeriod: Decodable, Sendable, Hashable {
    public var unit: UsageUnit
    public var start: CalendarDay
    public var end: CalendarDay
    /// The period contains today.
    public var current: Bool
    /// Distinct chats with tokens in the period.
    public var sessions: Int
    /// Everything, chats and their subagents.
    public var tokens: TokenTotals
    /// The subagents' part of `tokens`.
    public var subagents: TokenTotals
    public var bars: [PeriodBar]
    /// By tokens, most first; repos without tokens are left out.
    public var projects: [ProjectTokens]
    /// Nest's own usage checks, not part of the totals above.
    public var probes: ProbeTotals
    /// The totals by engine, Claude first; engines without tokens are left out, and a
    /// daemon before B91 sends none.
    public var engines: [EngineTokens]
    /// The user's own chats' tokens, without subagents and pixies (B177.8.9); nil from an
    /// older daemon.
    public var chats: Int?
    /// By tokens, most first.
    public var pixies: [PixieTokens]
    /// By engine and account (B177.8.9); an older daemon sends none.
    public var accounts: [AccountTokens]

    enum CodingKeys: String, CodingKey {
        case unit, start, end, current, sessions, tokens, subagents, bars, projects, probes
        case engines, chats, pixies, accounts
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        unit = try container.decode(UsageUnit.self, forKey: .unit)
        start = try container.decode(CalendarDay.self, forKey: .start)
        end = try container.decode(CalendarDay.self, forKey: .end)
        current = try container.decode(Bool.self, forKey: .current)
        sessions = try container.decode(Int.self, forKey: .sessions)
        tokens = try container.decode(TokenTotals.self, forKey: .tokens)
        subagents = try container.decode(TokenTotals.self, forKey: .subagents)
        bars = try container.decode([PeriodBar].self, forKey: .bars)
        projects = try container.decode([ProjectTokens].self, forKey: .projects)
        probes = try container.decode(ProbeTotals.self, forKey: .probes)
        engines = try container.decodeIfPresent([EngineTokens].self, forKey: .engines) ?? []
        chats = try container.decodeIfPresent(Int.self, forKey: .chats)
        pixies = try container.decodeIfPresent([PixieTokens].self, forKey: .pixies) ?? []
        accounts = try container.decodeIfPresent([AccountTokens].self, forKey: .accounts) ?? []
    }
}

/// The period's usage checks: Nest overhead, kept apart from the user's sessions.
public struct ProbeTotals: Decodable, Sendable, Hashable {
    public var count: Int
    public var tokens: Int
}

/// `GET/PUT /api/usage/settings`: how often the daemon asks Claude for the limits while a
/// client is on screen; 0 turns it off.
public struct UsageSettings: Codable, Sendable, Hashable {
    public var refreshMinutes: Int
    /// Warns once per window period when a limit reaches this percent; nil is off (B81).
    public var warnPercent: Int?
    /// The warning also reaches the phone, and this Mac as a notification.
    public var warnNotify: Bool

    public init(refreshMinutes: Int, warnPercent: Int? = 80, warnNotify: Bool = true) {
        self.refreshMinutes = refreshMinutes
        self.warnPercent = warnPercent
        self.warnNotify = warnNotify
    }

    enum CodingKeys: String, CodingKey {
        case refreshMinutes = "refresh_minutes"
        case warnPercent = "warn_percent"
        case warnNotify = "warn_notify"
    }

    /// The warning keys are optional, since older daemons do not send them.
    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        refreshMinutes = try container.decode(Int.self, forKey: .refreshMinutes)
        warnNotify = try container.decodeIfPresent(Bool.self, forKey: .warnNotify) ?? true
        warnPercent =
            container.contains(.warnPercent)
            ? try container.decodeIfPresent(Int.self, forKey: .warnPercent) : 80
    }

    /// The whole section, with an off warning as null.
    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(refreshMinutes, forKey: .refreshMinutes)
        try container.encode(warnPercent, forKey: .warnPercent)
        try container.encode(warnNotify, forKey: .warnNotify)
    }
}

/// A subscription limit window; `utilization` is a fraction from 0 to 1.
public struct LimitWindow: Codable, Sendable, Hashable {
    public var utilization: Double
    public var resetsAt: Date?
    /// When the engine last reported it; absent in `usage.updated` events.
    public var updatedAt: Date?
    /// Another engine's window (B91): its length, nil when the engine left it out.
    public var minutes: Int?
    /// Another engine's window (B91): its name from its length, "30 day".
    public var label: String?
    /// An account's window past its reset time (B98); never sent by the daemon here.
    public var reset = false
    /// The model an account's per-model window is for (B161); never sent by the daemon here.
    public var scope: String?

    public init(
        utilization: Double, resetsAt: Date? = nil, updatedAt: Date? = nil, minutes: Int? = nil,
        label: String? = nil, reset: Bool = false, scope: String? = nil
    ) {
        self.utilization = utilization
        self.resetsAt = resetsAt
        self.updatedAt = updatedAt
        self.minutes = minutes
        self.label = label
        self.reset = reset
        self.scope = scope
    }

    enum CodingKeys: String, CodingKey {
        case utilization
        case resetsAt = "resets_at"
        case updatedAt = "updated_at"
        case minutes
        case label
    }
}

/// An engine's usage windows: Claude's five-hour and weekly ones, or another engine's
/// (B91: Codex's) whichever its plan has, by length in `windows`.
public struct UsageLimits: Codable, Sendable, Hashable {
    public var fiveHour: LimitWindow?
    public var sevenDay: LimitWindow?
    /// Another engine's windows, shortest first; nil for Claude's.
    public var windows: [LimitWindow]?

    public init(
        fiveHour: LimitWindow? = nil, sevenDay: LimitWindow? = nil, windows: [LimitWindow]? = nil
    ) {
        self.fiveHour = fiveHour
        self.sevenDay = sevenDay
        self.windows = windows
    }

    enum CodingKeys: String, CodingKey {
        case fiveHour = "five_hour"
        case sevenDay = "seven_day"
        case windows
    }
}

public struct Device: Decodable, Sendable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var isLocal: Bool
    public var createdAt: Date
    public var lastSeenAt: Date?
    public var revokedAt: Date?

    enum CodingKeys: String, CodingKey {
        case id, name
        case isLocal = "is_local"
        case createdAt = "created_at"
        case lastSeenAt = "last_seen_at"
        case revokedAt = "revoked_at"
    }
}

/// A one-time code a new device redeems to pair.
public struct PairingCode: Decodable, Sendable, Hashable {
    public var code: String
    public var expiresAt: Date

    enum CodingKeys: String, CodingKey {
        case code
        case expiresAt = "expires_at"
    }
}

/// A redeemed pairing code: the new device and its token, which the daemon shows once.
public struct RedeemedPairing: Decodable, Sendable, Hashable {
    public var device: Device
    public var token: String
}

struct RedeemRequest: Encodable {
    let code: String
    let deviceName: String

    enum CodingKeys: String, CodingKey {
        case code
        case deviceName = "device_name"
    }
}

/// `GET /api/health`, which needs no token; `machine` is the daemon machine's name for
/// people, absent from daemons before B105.
public struct DaemonHealth: Codable, Sendable, Hashable {
    public var status: String
    public var version: String
    public var machine: String?

    public init(status: String, version: String, machine: String? = nil) {
        self.status = status
        self.version = version
        self.machine = machine
    }
}

public struct Attachment: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var filename: String
    public var mediaType: String
    public var size: Int
    /// Present in upload responses; absent in message summaries.
    public var createdAt: Date?

    enum CodingKeys: String, CodingKey {
        case id, filename, size
        case mediaType = "media_type"
        case createdAt = "created_at"
    }

    /// The types the daemon serves inline; anything else downloads, so it shows as a file row.
    private static let imageTypes: Set<String> = [
        "image/png", "image/jpeg", "image/gif", "image/webp",
    ]

    public var isImage: Bool {
        Self.imageTypes.contains(mediaType)
    }

    /// The short type a file row's tile shows: "PDF", or "FILE" with no usable extension.
    public var typeTag: String {
        guard let dot = filename.lastIndex(of: "."), dot != filename.startIndex else {
            return "FILE"
        }
        let tag = filename[filename.index(after: dot)...]
        let usable =
            (1...4).contains(tag.count)
            && tag.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber) }
        return usable ? tag.uppercased() : "FILE"
    }
}

/// The result of continuing a session in Claude Code.
public struct ClaudeCodeLaunch: Decodable, Sendable, Hashable {
    public var launcher: String
    /// Set while Nest still runs the session too.
    public var warning: String?
}
