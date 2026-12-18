import Foundation

public enum SessionState: String, UnknownSafeEnum {
    /// Creating the worktree and running setup.
    case starting
    /// A turn is in progress.
    case running
    /// A permission prompt or question is pending.
    case waiting
    /// The turn finished; waiting for the user.
    case idle
    /// A turn was cut off by an interrupt or a daemon restart.
    case interrupted
    case failed
    case closed
    case unknown

    /// The agent is working, so the session cannot be approved yet.
    public var isInFlight: Bool {
        self == .starting || self == .running || self == .waiting
    }
}

public enum SessionMode: String, UnknownSafeEnum {
    case worktree
    case inPlace = "in_place"
    case unknown
}

public enum Effort: String, UnknownSafeEnum {
    case low, medium, high, xhigh, max
    case unknown

    public static let selectable: [Effort] = [.low, .medium, .high, .xhigh, .max]
}

public enum PermissionMode: String, UnknownSafeEnum {
    case `default`
    case acceptEdits
    case bypassPermissions
    case plan
    /// Claude Code's classifier decides what needs asking; only some models offer it.
    case auto
    case unknown

    /// The modes every model offers; `auto` joins them where the model supports it
    /// (`options(supportsAuto:)`).
    public static let selectable: [PermissionMode] = [
        .default, .acceptEdits, .plan, .bypassPermissions,
    ]

    /// The menu's modes for a model, with Auto when it supports it.
    public static func options(supportsAuto: Bool) -> [PermissionMode] {
        supportsAuto ? selectable + [.auto] : selectable
    }

    /// The short label the composer shows.
    public var label: String {
        switch self {
        case .default: "Ask"
        case .acceptEdits: "Accept edits"
        case .bypassPermissions: "Bypass"
        case .plan: "Plan"
        case .auto: "Auto"
        case .unknown: "Unknown"
        }
    }
}

public enum EarlierWorktreeState: String, UnknownSafeEnum {
    case kept, deleted
    case unknown
}

/// A worktree a chat worked in before it moved (B119).
public struct EarlierWorktree: Codable, Sendable, Hashable {
    public var path: String
    public var branch: String?
    public var baseRef: String?
    public var startedAt: Date
    public var endedAt: Date
    public var state: EarlierWorktreeState

    /// Its branch, or its folder's name without one.
    public var name: String { branch ?? URL(fileURLWithPath: path).lastPathComponent }

    enum CodingKeys: String, CodingKey {
        case path, branch, state
        case baseRef = "base_ref"
        case startedAt = "started_at"
        case endedAt = "ended_at"
    }
}

/// An agent session (a chat). Detail responses also carry its tasks, agents, background
/// work and queued messages.
public struct Session: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var repo: String
    public var title: String
    /// The name is still on its way: `title` is the quick one, which only Needs you shows.
    public var titlePending: Bool?
    public var prompt: String
    public var mode: SessionMode
    public var cwd: String?
    public var model: String?
    public var effort: Effort?
    public var permissionMode: PermissionMode
    public var provider: String
    public var baseRef: String?
    public var state: SessionState
    public var worktreePath: String?
    public var branch: String?
    public var providerSessionID: String?
    public var createdAt: Date
    public var updatedAt: Date
    public var lastError: String?
    public var commitSHA: String?
    public var prURL: String?
    /// The pull request's last known status; nil before Nest first reads it.
    public var pr: PullRequest?
    /// The GitHub issue the chat was started from (B101).
    public var issue: IssueRef?
    /// The open pull request's review feedback, as Nest last read it (B101).
    public var review: PRReview?
    /// Set while Nest merges the pull request itself once its checks pass (B149). This and
    /// the next two are missing on daemons before it.
    public var mergeWhenReady: MergeWhenReady?
    /// Set when the chat's branch starts from another chat's branch.
    public var stack: ChatStack?
    public var prGuide: ReviewGuide?
    public var allowedTools: [String]
    public var pinned: Bool
    public var archivedAt: Date?
    /// How full the context window was after the last turn; nil before the first.
    public var context: SessionContext?
    /// The tokens at which the engine compacts the context by itself, nil for Auto
    /// (`CompactAt`, B146); applies when the agent run next opens.
    public var compactAt: Int?
    /// Its commands run in the engine's own sandbox (B177.2); missing on daemons before it.
    public var sandbox: Bool?
    /// Why the running chat looks stuck, while it does (D036).
    public var stuck: StuckFlag?
    /// The pixie this chat belongs to; such chats stay out of project lists (D072).
    public var pixieID: String?
    /// The pixie that started this chat with its tools (B41).
    public var startedByPixie: String?
    /// The chat that started this one with its `start_chat` tool (B177.8.1); missing on
    /// daemons before it.
    public var startedBySession: String?
    /// Only in `GET /api/sessions/{id}`.
    public var tasks: [TrackedTask]?
    public var agents: [TrackedAgent]?
    public var background: BackgroundSummary?
    /// Messages waiting for the running turn to end, oldest first.
    public var queued: [QueuedMessage]?
    /// The engine's suggested next message, until a turn starts (B179).
    public var suggestion: String?
    /// Set while the chat is paused at the usage limit, the only sign that it is (B78).
    public var limitPause: LimitPause?
    /// Whether the chat can change worktree (B119). This and the next two are missing on
    /// daemons before it.
    public var movable: Bool?
    /// The worktrees it worked in before, oldest first, never the current one.
    public var earlierWorktrees: [EarlierWorktree]?
    public var movedAt: Date?
    /// The Autopilot run in progress (B120). This and the next are missing on daemons
    /// before it.
    public var autopilot: AutopilotRun?
    /// The last run's report, until it is dismissed.

    /// The computer-use targets the user let this chat use (B150); missing on daemons
    /// before it: read them through `allowedComputerTargets`.
    public var computerTargets: [String]?

    public var allowedComputerTargets: [String] { computerTargets ?? [] }

    public var isArchived: Bool { archivedAt != nil }

    public var isLimitPaused: Bool { limitPause != nil }

    /// The folder the agent works in: its worktree, else the folder it runs in.
    public var folder: String? { worktreePath ?? cwd }

    public var earlier: [EarlierWorktree] { earlierWorktrees ?? [] }

    /// The key of its row's fold of earlier worktrees.
    public var earlierFoldKey: String { "earlier-\(id)" }

    /// What the row's accessibility label adds, after a comma.
    public var earlierAccessibility: String? {
        switch earlier.count {
        case 0: nil
        case 1: "1 earlier worktree"
        case let count: "\(count) earlier worktrees"
        }
    }

    /// The name to show on a chat's row and header: blank, keeping its line's height, until
    /// the engine's name arrives. Needs you cards keep `title`.
    public var shownTitle: String {
        let ended = state == .failed || state == .interrupted || state == .closed
        return titlePending == true && !ended ? " " : title
    }

    enum CodingKeys: String, CodingKey {
        case id, repo, title, prompt, mode, cwd, model, effort, provider, state, branch, pinned
        case pr, issue, review, stack, sandbox
        case mergeWhenReady = "merge_when_ready"
        case prGuide = "pr_guide"
        case tasks, agents, background, context, queued, stuck, suggestion
        case titlePending = "title_pending"
        case pixieID = "pixie_id"
        case startedByPixie = "started_by_pixie"
        case startedBySession = "started_by_session"
        case permissionMode = "permission_mode"
        case baseRef = "base_ref"
        case worktreePath = "worktree_path"
        case providerSessionID = "provider_session_id"
        case createdAt = "created_at"
        case updatedAt = "updated_at"
        case lastError = "last_error"
        case commitSHA = "commit_sha"
        case prURL = "pr_url"
        case allowedTools = "allowed_tools"
        case archivedAt = "archived_at"
        case limitPause = "limit_pause"
        case movable
        case compactAt = "compact_at"
        case earlierWorktrees = "earlier_worktrees"
        case movedAt = "moved_at"
        case autopilot
        case computerTargets = "computer_targets"
    }
}

/// The usage limit a paused chat reached, as Claude Code names it.
public enum LimitPauseWindow: String, UnknownSafeEnum {
    case fiveHour = "five_hour"
    case sevenDay = "seven_day"
    case sevenDayOpus = "seven_day_opus"
    case sevenDaySonnet = "seven_day_sonnet"
    case overage
    case unknown
}

/// A chat paused at the usage limit (B78): messages wait in its queue, and the daemon goes
/// on by itself at `resumeAt`.
public struct LimitPause: Codable, Sendable, Hashable {
    /// Nil when Claude Code did not say which limit it was.
    public var window: LimitPauseWindow?
    /// Nil when Claude Code did not say when the limit resets.
    public var resetsAt: Date?
    /// Just after the reset, or a retry half an hour on when the reset time is unknown.
    public var resumeAt: Date
    public var since: Date

    public init(window: LimitPauseWindow?, resetsAt: Date?, resumeAt: Date, since: Date) {
        self.window = window
        self.resetsAt = resetsAt
        self.resumeAt = resumeAt
        self.since = since
    }

    enum CodingKeys: String, CodingKey {
        case window, since
        case resetsAt = "resets_at"
        case resumeAt = "resume_at"
    }
}

public enum TaskStatus: String, UnknownSafeEnum {
    case pending
    case inProgress = "in_progress"
    case completed
    case deleted
    case unknown
}

/// One entry of the main agent's task list.
public struct TrackedTask: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var subject: String
    public var description: String?
    public var activeForm: String?
    public var status: TaskStatus

    enum CodingKeys: String, CodingKey {
        case id, subject, description, status
        case activeForm = "active_form"
    }
}

/// A chat's visible task list, as the project's Goals answer it (D092).
public struct SessionGoals: Decodable, Sendable, Hashable {
    public var sessionID: String
    public var tasks: [TrackedTask]

    public init(sessionID: String, tasks: [TrackedTask]) {
        self.sessionID = sessionID
        self.tasks = tasks
    }

    enum CodingKeys: String, CodingKey {
        case tasks
        case sessionID = "session_id"
    }
}

public enum AgentStatus: String, UnknownSafeEnum {
    case running, done, failed
    case unknown
}

/// One tool call of an agent.
public struct AgentStep: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var tool: String
    public var arg: String
    public var result: String?
}

/// The main agent (id "main") or a subagent, identified by its Agent tool use id.
public struct TrackedAgent: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var description: String?
    /// The Agent tool use id of the subagent that started it; nil when the main agent did
    /// (B46).
    public var parent: String?
    public var status: AgentStatus
    /// The latest tool call while running, such as "Edit src/x.ts".
    public var activity: String?
    public var startedAt: Date?
    public var finishedAt: Date?
    public var steps: [AgentStep]

    public var isMain: Bool { id == "main" }

    enum CodingKeys: String, CodingKey {
        case id, name, description, parent, status, activity, steps
        case startedAt = "started_at"
        case finishedAt = "finished_at"
    }
}
