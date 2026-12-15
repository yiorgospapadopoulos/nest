import Foundation

/// `GET /api/storage`: what Nest keeps in its data folder, in bytes (B81).
public struct StorageUsage: Codable, Sendable, Hashable {
    public var totalBytes: Int
    /// The database with its write-ahead files.
    public var chatsBytes: Int
    public var attachmentsBytes: Int
    public var artifactsBytes: Int
    /// The engine environments the daemon runs in and the extra engines it installed (B134).
    public var enginesBytes: Int
    /// Copies of the database and of changed config files.
    public var backupsBytes: Int
    public var logsBytes: Int
    /// A released install's own service and the Python it runs on (B173); none in a checkout.
    public var appBytes: Int
    /// The shared browser's profile, the pixies' files and General's chats' folder.
    public var otherBytes: Int

    public init(
        totalBytes: Int, chatsBytes: Int, attachmentsBytes: Int, artifactsBytes: Int,
        enginesBytes: Int = 0, backupsBytes: Int = 0, logsBytes: Int = 0, appBytes: Int = 0,
        otherBytes: Int
    ) {
        self.totalBytes = totalBytes
        self.chatsBytes = chatsBytes
        self.attachmentsBytes = attachmentsBytes
        self.artifactsBytes = artifactsBytes
        self.enginesBytes = enginesBytes
        self.backupsBytes = backupsBytes
        self.logsBytes = logsBytes
        self.appBytes = appBytes
        self.otherBytes = otherBytes
    }

    enum CodingKeys: String, CodingKey {
        case totalBytes = "total_bytes"
        case chatsBytes = "chats_bytes"
        case attachmentsBytes = "attachments_bytes"
        case artifactsBytes = "artifacts_bytes"
        case enginesBytes = "engines_bytes"
        case backupsBytes = "backups_bytes"
        case logsBytes = "logs_bytes"
        case appBytes = "app_bytes"
        case otherBytes = "other_bytes"
    }
}

/// The `[storage]` section: chats idle this many days are archived; nil never.
public struct StorageSettings: Codable, Sendable, Hashable {
    public var archiveAfterDays: Int?

    public init(archiveAfterDays: Int? = nil) {
        self.archiveAfterDays = archiveAfterDays
    }

    enum CodingKeys: String, CodingKey {
        case archiveAfterDays = "archive_after_days"
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        archiveAfterDays = try container.decodeIfPresent(Int.self, forKey: .archiveAfterDays)
    }

    /// Never is sent as null.
    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(archiveAfterDays, forKey: .archiveAfterDays)
    }
}

/// One of the largest attachments, for Review large attachments.
public struct LargeAttachment: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var bytes: Int
    public var mediaType: String
    public var sessionID: String?
    public var sessionTitle: String?
    public var createdAt: Date

    public init(
        id: String, name: String, bytes: Int, mediaType: String, sessionID: String?,
        sessionTitle: String?, createdAt: Date
    ) {
        self.id = id
        self.name = name
        self.bytes = bytes
        self.mediaType = mediaType
        self.sessionID = sessionID
        self.sessionTitle = sessionTitle
        self.createdAt = createdAt
    }

    enum CodingKeys: String, CodingKey {
        case id, name, bytes
        case mediaType = "media_type"
        case sessionID = "session_id"
        case sessionTitle = "session_title"
        case createdAt = "created_at"
    }
}

/// `GET/PUT /api/limits/settings`: what Nest lets agents do on their own (D160).
/// The PUT replaces the whole section, so every field goes back with each change.
public struct LimitSettings: Codable, Sendable, Hashable {
    public static let maxSpawnedChatsRange = 0...20

    public var canPush: Bool
    /// How many chats one chat may have working at once; 0 stops chats starting chats
    /// (B177.8.1).
    public var maxSpawnedChats: Int
    /// Whether the computer stays awake while any chat works; a closed laptop still sleeps
    /// (B177.1).
    public var keepAwake: Bool

    public init(canPush: Bool = false, maxSpawnedChats: Int = 7, keepAwake: Bool = true) {
        self.canPush = canPush
        self.maxSpawnedChats = maxSpawnedChats
        self.keepAwake = keepAwake
    }

    enum CodingKeys: String, CodingKey {
        case canPush = "can_push"
        case maxSpawnedChats = "max_spawned_chats"
        case keepAwake = "keep_awake"
    }

    /// Daemons before B177.8.1 send no `max_spawned_chats`, and before B177.1 no
    /// `keep_awake`.
    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        canPush = try container.decode(Bool.self, forKey: .canPush)
        maxSpawnedChats =
            try container.decodeIfPresent(Int.self, forKey: .maxSpawnedChats) ?? 7
        keepAwake = try container.decodeIfPresent(Bool.self, forKey: .keepAwake) ?? true
    }
}

/// `GET/PUT /api/artifacts/settings`: what a saved page may ask of Claude (B88). The PUT
/// replaces the whole section, so every field goes back with each change.
public struct ArtifactSettings: Codable, Sendable, Hashable {
    /// Whether pages may ask Claude small questions.
    public var ask: Bool
    public var askModel: String
    public var askDailyLimit: Int
    public var askMaxOutputTokens: Int

    public init(ask: Bool, askModel: String, askDailyLimit: Int, askMaxOutputTokens: Int) {
        self.ask = ask
        self.askModel = askModel
        self.askDailyLimit = askDailyLimit
        self.askMaxOutputTokens = askMaxOutputTokens
    }

    enum CodingKeys: String, CodingKey {
        case ask
        case askModel = "ask_model"
        case askDailyLimit = "ask_daily_limit"
        case askMaxOutputTokens = "ask_max_output_tokens"
    }
}

/// `GET/PUT /api/worktrees/settings`: how Nest makes and tidies worktrees in every project,
/// unless a project chooses its own (B141).
public struct WorktreeSettings: Codable, Sendable, Hashable {
    /// Holds one folder per project; nil keeps them inside each project.
    public var folder: String?
    public var branchPrefix: String
    public var cleanMerged: Bool
    public var submodules: Bool

    public init(
        folder: String? = nil, branchPrefix: String = "agent/", cleanMerged: Bool = false,
        submodules: Bool = false
    ) {
        self.folder = folder
        self.branchPrefix = branchPrefix
        self.cleanMerged = cleanMerged
        self.submodules = submodules
    }

    enum CodingKeys: String, CodingKey {
        case folder, submodules
        case branchPrefix = "branch_prefix"
        case cleanMerged = "clean_merged"
    }

    /// The whole section is sent, so a folder left empty goes as null.
    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(folder, forKey: .folder)
        try container.encode(branchPrefix, forKey: .branchPrefix)
        try container.encode(cleanMerged, forKey: .cleanMerged)
        try container.encode(submodules, forKey: .submodules)
    }
}

/// `GET/PUT /api/pixie-settings`: what new pixies start with, and the habits' switches.
public struct PixieSettings: Codable, Sendable, Hashable {
    /// The Claude model new Claude pixies start on; nil only before the daemon resolved
    /// it (B94).
    public var model: String?
    public var autonomy: Autonomy
    public var projectAccess: ProjectAccess
    public var maxRunning: Int
    public var maxPerDay: Int
    public var habitsPaused: Bool
    /// Habit runs are skipped while the 5 hour limit is above this percent.
    public var habitUsagePercent: Int

    public init(
        model: String? = nil, autonomy: Autonomy = .observe, projectAccess: ProjectAccess = .edit,
        maxRunning: Int = 2, maxPerDay: Int = 5, habitsPaused: Bool = false,
        habitUsagePercent: Int = 80
    ) {
        self.model = model
        self.autonomy = autonomy
        self.projectAccess = projectAccess
        self.maxRunning = maxRunning
        self.maxPerDay = maxPerDay
        self.habitsPaused = habitsPaused
        self.habitUsagePercent = habitUsagePercent
    }

    enum CodingKeys: String, CodingKey {
        case model, autonomy
        case projectAccess = "project_access"
        case maxRunning = "max_running"
        case maxPerDay = "max_per_day"
        case habitsPaused = "habits_paused"
        case habitUsagePercent = "habit_usage_percent"
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        model = try container.decodeIfPresent(String.self, forKey: .model)
        autonomy = try container.decode(Autonomy.self, forKey: .autonomy)
        projectAccess = try container.decode(ProjectAccess.self, forKey: .projectAccess)
        maxRunning = try container.decode(Int.self, forKey: .maxRunning)
        maxPerDay = try container.decode(Int.self, forKey: .maxPerDay)
        habitsPaused = try container.decode(Bool.self, forKey: .habitsPaused)
        habitUsagePercent = try container.decode(Int.self, forKey: .habitUsagePercent)
    }

    /// The whole section.
    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(model, forKey: .model)
        try container.encode(autonomy, forKey: .autonomy)
        try container.encode(projectAccess, forKey: .projectAccess)
        try container.encode(maxRunning, forKey: .maxRunning)
        try container.encode(maxPerDay, forKey: .maxPerDay)
        try container.encode(habitsPaused, forKey: .habitsPaused)
        try container.encode(habitUsagePercent, forKey: .habitUsagePercent)
    }

}

/// `GET/PUT /api/notifications/settings`: the daemon's rules for what reaches the phone.
/// The Mac changes only the pixie report level (B85); the rest of the section is sent back
/// as it was read, since a save replaces the whole section.
public struct NotificationRules: Codable, Sendable, Hashable {
    /// The section as the daemon sent it.
    public var fields: [String: JSONValue]

    public init(fields: [String: JSONValue] = [:]) {
        self.fields = fields
    }

    public init(from decoder: any Decoder) throws {
        fields = try decoder.singleValueContainer().decode([String: JSONValue].self)
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(fields)
    }

    /// The least severe pixie report that reaches the phone, for every pixie; a daemon
    /// that names none uses Needs action.
    public var pixieReportLevel: ReportSeverity {
        get {
            fields[Self.levelKey]?.stringValue.map { ReportSeverity(rawValue: $0) ?? .unknown }
                ?? .action
        }
        set { fields[Self.levelKey] = .string(newValue.rawValue) }
    }

    /// The ntfy channel (B130).
    public var ntfy: NtfySettings {
        get { NtfySettings(fields[Self.ntfyKey]) }
        set { fields[Self.ntfyKey] = newValue.json }
    }

    /// When no phone gets a notification, by the computer's clock; nil while off.
    public var quietHours: QuietHours? {
        get { QuietHours(fields[Self.quietKey]) }
        set { fields[Self.quietKey] = newValue?.json ?? .null }
    }

    private static let levelKey = "pixie_report_level"
    private static let quietKey = "quiet_hours"
    private static let ntfyKey = "ntfy"
}

/// From and until when the phones stay quiet, as minutes of the day.
public struct QuietHours: Sendable, Hashable {
    public static let standard = QuietHours(start: 22 * 60, end: 7 * 60)

    public var start: Int
    public var end: Int

    public init(start: Int, end: Int) {
        self.start = start
        self.end = end
    }

    init?(_ json: JSONValue?) {
        guard case .object(let fields) = json,
            let start = Self.minutes(fields["start"]?.stringValue),
            let end = Self.minutes(fields["end"]?.stringValue)
        else { return nil }
        self.init(start: start, end: end)
    }

    var json: JSONValue {
        .object(["start": .string(Self.text(start)), "end": .string(Self.text(end))])
    }

    private static func minutes(_ text: String?) -> Int? {
        let parts = (text ?? "").split(separator: ":").compactMap { Int($0) }
        return parts.count == 2 ? parts[0] * 60 + parts[1] : nil
    }

    private static func text(_ minutes: Int) -> String {
        String(format: "%02d:%02d", minutes / 60, minutes % 60)
    }
}

/// `[notifications.ntfy]`: anyone who knows a public topic can read it.
public struct NtfySettings: Sendable, Hashable {
    public var enabled: Bool
    public var server: String
    public var topic: String?
    /// The address a tapped notification opens Nest at.
    public var clickBaseURL: String?

    public init(
        enabled: Bool = false, server: String = "https://ntfy.sh", topic: String? = nil,
        clickBaseURL: String? = nil
    ) {
        self.enabled = enabled
        self.server = server
        self.topic = topic
        self.clickBaseURL = clickBaseURL
    }

    /// Turned on in Settings: with no topic yet, a long random one is made, which the daemon
    /// needs to turn it on (B130).
    public mutating func turnOn() {
        if topic?.isEmpty ?? true {
            topic = Self.randomTopic()
        }
        enabled = true
    }

    /// 32 letters and digits, inside the daemon's rule (16 to 64 of `[A-Za-z0-9_-]`).
    public static func randomTopic() -> String {
        let characters = Array("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")
        var generator = SystemRandomNumberGenerator()
        return String((0..<32).map { _ in characters.randomElement(using: &generator)! })
    }

    init(_ json: JSONValue?) {
        self.init(
            enabled: json?["enabled"]?.boolValue ?? false,
            server: json?["server"]?.stringValue ?? "https://ntfy.sh",
            topic: json?["topic"]?.stringValue,
            clickBaseURL: json?["click_base_url"]?.stringValue)
    }

    var json: JSONValue {
        .object([
            "enabled": .bool(enabled),
            "server": .string(server),
            "topic": topic.map(JSONValue.string) ?? .null,
            "click_base_url": clickBaseURL.map(JSONValue.string) ?? .null,
        ])
    }
}

public enum GitHubLoginState: String, UnknownSafeEnum {
    case signedIn = "signed_in"
    case signedOut = "signed_out"
    /// `gh` is not installed.
    case unavailable
    case unknown
}

/// `GET /api/accounts/github`: the user's `gh` login; never a token.
public struct GitHubAccount: Codable, Sendable, Hashable {
    public var state: GitHubLoginState
    public var login: String?
    public var checkedAt: Date

    public init(state: GitHubLoginState, login: String?, checkedAt: Date) {
        self.state = state
        self.login = login
        self.checkedAt = checkedAt
    }

    enum CodingKeys: String, CodingKey {
        case state, login
        case checkedAt = "checked_at"
    }
}

/// `GET /api/accounts/claude`: the Claude Code login as `claude auth status` reports it;
/// an `account.claude` event carries the same, with `error` when signing in failed.
public struct ClaudeLogin: Codable, Sendable, Hashable {
    public var signedIn: Bool
    public var email: String?
    public var organization: String?
    public var plan: String?
    public var method: String?
    public var checkedAt: Date
    public var error: String?

    public init(
        signedIn: Bool, email: String? = nil, organization: String? = nil, plan: String? = nil,
        method: String? = nil, checkedAt: Date, error: String? = nil
    ) {
        self.signedIn = signedIn
        self.email = email
        self.organization = organization
        self.plan = plan
        self.method = method
        self.checkedAt = checkedAt
        self.error = error
    }

    enum CodingKeys: String, CodingKey {
        case email, organization, plan, method, error
        case signedIn = "signed_in"
        case checkedAt = "checked_at"
    }
}

/// `GET /api/accounts/codex`: the Codex login as Codex's app-server reports it (B94); an
/// `account.codex` event carries the same, with `error` when signing in failed.
public struct CodexLogin: Codable, Sendable, Hashable {
    /// Nil while Codex could not be asked.
    public var signedIn: Bool?
    public var email: String?
    /// Such as "ChatGPT Plus".
    public var plan: String?
    public var checkedAt: Date
    public var error: String?

    enum CodingKeys: String, CodingKey {
        case email, plan, error
        case signedIn = "signed_in"
        case checkedAt = "checked_at"
    }
}

/// `GET /api/push/status`: how many devices get push notifications.
public struct PushStatus: Codable, Sendable, Hashable {
    public var devices: Int

    public init(devices: Int) {
        self.devices = devices
    }
}

/// `usage.warning`: a limit window reached the warning level in this period.
public struct UsageWarning: Codable, Sendable, Hashable {
    public var window: LimitPauseWindow
    /// A fraction from 0 to 1.
    public var utilization: Double
    public var resetsAt: Date?

    public init(window: LimitPauseWindow, utilization: Double, resetsAt: Date?) {
        self.window = window
        self.utilization = utilization
        self.resetsAt = resetsAt
    }

    enum CodingKeys: String, CodingKey {
        case window, utilization
        case resetsAt = "resets_at"
    }
}

/// `GET /api/repos/{name}/branches`.
struct BranchList: Decodable {
    var branches: [String]
}

/// `GET /api/claude-code`: the standalone Claude Code found on this Mac, if any, and the
/// version Nest's agents run (the SDK's own).
public struct ClaudeCodeStatus: Codable, Sendable, Hashable {
    public var installed: Bool
    public var path: String?
    public var version: String?
    public var bundledVersion: String

    public init(installed: Bool, path: String?, version: String?, bundledVersion: String) {
        self.installed = installed
        self.path = path
        self.version = version
        self.bundledVersion = bundledVersion
    }

    enum CodingKeys: String, CodingKey {
        case installed, path, version
        case bundledVersion = "bundled_version"
    }
}

public enum InstallState: String, UnknownSafeEnum {
    case running, done, failed
    case unknown
}

/// `claude_code.install`: how installing Claude Code goes.
public struct ClaudeCodeInstallProgress: Codable, Sendable, Hashable {
    public var state: InstallState
    public var message: String?

    public init(state: InstallState, message: String?) {
        self.state = state
        self.message = message
    }
}
