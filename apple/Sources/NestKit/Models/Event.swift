import Foundation

/// An event from the daemon's bus, as `GET /api/sessions/{id}/events` and the websocket
/// deliver it. Ephemeral events (text deltas, some agent snapshots) have no id.
public struct Event: Decodable, Sendable, Hashable {
    public let id: Int?
    public let type: String
    public let ts: Date
    public let sessionID: String?
    /// The payload read as the type's typed body; `.other` for types the app ignores or
    /// payloads it cannot read.
    public let body: EventBody

    enum CodingKeys: String, CodingKey {
        case id, type, ts, payload
        case sessionID = "session_id"
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decodeIfPresent(Int.self, forKey: .id)
        type = try container.decode(String.self, forKey: .type)
        ts = try container.decode(Date.self, forKey: .ts)
        sessionID = try container.decodeIfPresent(String.self, forKey: .sessionID)
        guard container.contains(.payload) else {
            throw DecodingError.keyNotFound(
                CodingKeys.payload, .init(codingPath: container.codingPath, debugDescription: ""))
        }
        let payload = try container.superDecoder(forKey: .payload)
        body = (try? EventBody(type: type, from: payload)) ?? .other
    }
}

/// Event type names; a wire contract with the daemon.
public enum EventType {
    public static let sessionCreated = "session.created"
    public static let sessionUpdated = "session.updated"
    public static let sessionState = "session.state"
    public static let sessionUserMessage = "session.user_message"
    public static let sessionMessage = "session.message"
    public static let sessionDelta = "session.delta"
    /// Ephemeral: a main-agent thinking block started (`active` true) or ended.
    public static let sessionThinking = "session.thinking"
    /// Ephemeral: the next piece of thinking text, the main agent's or a subagent's (B59).
    public static let sessionThinkingDelta = "session.thinking_delta"
    /// Ephemeral: the next piece of a subagent's text, under its Agent call (B59).
    public static let sessionSubagentDelta = "session.subagent_delta"
    /// A hook's message or output for the user (B59).
    public static let sessionHook = "session.hook"
    public static let sessionResult = "session.result"
    public static let sessionDeleted = "session.deleted"
    public static let sessionTasks = "session.tasks"
    public static let sessionAgents = "session.agents"
    public static let sessionAgentTask = "session.agent_task"
    /// An engine's own task list, whole: the main agent's, or a subagent's or called
    /// pixie's under its call (B112).
    public static let sessionPlan = "session.plan"
    /// A called pixie paused at the usage limit, or went on (B112).
    public static let sessionAgentPaused = "session.agent_paused"
    /// The chat's group of pixies changed: a call started or ended, or one was sent away
    /// (B46).
    public static let sessionPixies = "session.pixies"
    public static let sessionContext = "session.context"
    public static let sessionQueued = "session.queued"
    /// The engine's suggested next message, or null once it goes (B179); never stored.
    public static let sessionSuggestion = "session.suggestion"
    /// The conversation was rewound: its events in a range were deleted (B59).
    public static let sessionRewound = "session.rewound"
    public static let sessionPR = "session.pr"
    /// The pull request's review feedback changed (B101).
    public static let sessionPRReview = "session.pr_review"
    public static let sessionStuck = "session.stuck"
    public static let sessionUnstuck = "session.unstuck"
    /// A worktree chat's folder, branch and base, once the worktree exists.
    public static let sessionWorkspace = "session.workspace"
    /// A line from Claude Code for the transcript, such as "Conversation compacted".
    public static let sessionNotice = "session.notice"
    public static let approvalCreated = "approval.created"
    public static let approvalResolved = "approval.resolved"
    public static let gitCommitted = "git.committed"
    public static let gitPushed = "git.pushed"
    public static let gitFailed = "git.failed"
    public static let prOpened = "pr.opened"
    public static let notify = "notify"
    public static let connectorsUpdated = "connectors.updated"
    /// Claude's usage windows.
    public static let usageUpdated = "usage.updated"
    /// A limit window reached the warning level (B81).
    public static let usageWarning = "usage.warning"
    /// The Claude Code login changed, or signing in ended (B81).
    public static let accountClaude = "account.claude"
    public static let accountCodex = "account.codex"
    public static let accountsChanged = "accounts.changed"
    /// An engine's install moved on, or its state changed (B107).
    public static let engineState = "engine.state"
    /// Where the engine updates stand; not stored, so read on every connect (B121).
    public static let updatesChanged = "updates.changed"
    /// A local model was added or removed, or the local engine changed (B106).
    public static let localModelsChanged = "local_models.changed"
    /// Installing Claude Code moved on.
    public static let claudeCodeInstall = "claude_code.install"
    /// Claude Code was installed: its new state.
    public static let claudeCodeUpdated = "claude_code.updated"
    /// Plugins or marketplaces changed.
    public static let extensionsUpdated = "extensions.updated"
    /// A watched configuration file or folder changed on disk, whoever changed it (B97).
    public static let configurationChanged = "configuration.changed"
    public static let claudeChatsUpdated = "claude_chats.updated"
    public static let repoAdded = "repo.added"
    /// A repo's registration changed, such as a plain folder that git now tracks.
    public static let repoUpdated = "repo.updated"
    public static let repoRemoved = "repo.removed"
    /// The projects were reordered on some device (D090).
    public static let reposReordered = "repos.reordered"
    /// A project's branches or worktrees changed, made or removed anywhere (B96).
    public static let repoBranchesChanged = "repo.branches_changed"
    public static let pixieUpdated = "pixie.updated"
    public static let pixieDeleted = "pixie.deleted"
    public static let pixieTeamUpdated = "pixie_team.updated"
    public static let pixieTeamDeleted = "pixie_team.deleted"
    /// A card in a pixie's chat for a chat it started or a pull request it reports (B41).
    public static let pixieCard = "pixie.card"
    /// A pixie's habit was made or changed (B42).
    public static let habitUpdated = "habit.updated"
    public static let habitDeleted = "habit.deleted"
    /// A habit run was queued, started or ended.
    public static let habitRunUpdated = "habit.run_updated"
    /// A pixie made a report.
    public static let pixieReport = "pixie.report"
    /// Reports were marked read, here or on another device.
    public static let pixieReportRead = "pixie.report_read"
    /// The chat saved an artifact or a new version of one: a card in its transcript (B79).
    public static let sessionArtifact = "session.artifact"
    /// Autopilot settled something for the user: a line in the transcript (B120).
    public static let sessionAutopilotDecision = "session.autopilot_decision"
    /// An Autopilot run ended: a card in the transcript, there for good (B120).
    public static let sessionAutopilotReport = "session.autopilot_report"
    /// An artifact was saved in any chat, opened or deleted; each carries the unseen count.
    public static let artifactSaved = "artifact.saved"
    public static let artifactSeen = "artifact.seen"
    public static let artifactDeleted = "artifact.deleted"
    /// A page's storage changed on some device or was cleared (B88); not stored.
    public static let artifactStorage = "artifact.storage"
    /// A page's ask to Claude started or finished (B88); not stored.
    public static let artifactAsk = "artifact.ask"
    /// A folder's run command changed state or listening ports (B108); not stored.
    public static let runChanged = "run.changed"
    /// The next piece of a folder's run output, raw, maybe mid-line (B108); not stored.
    public static let runOutput = "run.output"
    /// A performance run started or finished (B115); not stored.
    public static let perfRun = "perf.run"
    /// What the chat holds now, empty once it let go (B150); stored.
    public static let computerState = "computer.state"
    /// A new screenshot of what the chat uses (B150); not stored.
    public static let computerFrame = "computer.frame"
    /// Side chats attached to any chat (B177.8); not stored.
    public static let sideChatUpdated = "side_chat.updated"
    public static let sideChatClosed = "side_chat.closed"
}

public enum EventBody: Sendable, Hashable {
    case sessionCreated(Session)
    case sessionUpdated(Session)
    /// `serverDown` when the turn failed because its local model's server was off (B106).
    case sessionState(SessionState, error: String?, serverDown: LocalServerDown? = nil)
    case userMessage(UserMessage)
    case message(AgentMessage)
    case delta(String)
    /// A main-agent thinking block started or ended (D045).
    case thinking(active: Bool)
    /// Thinking text to append; `parent` names a subagent's Agent call, nil for the main
    /// agent.
    case thinkingDelta(String, parent: String?)
    /// A subagent's text to append under its Agent call.
    case subagentDelta(String, parent: String)
    case hook(HookRun)
    case result(TurnResult)
    case sessionDeleted(sessionID: String)
    case tasks([TrackedTask])
    /// The agents, with the background summary when the daemon sends one.
    case agents([TrackedAgent], background: BackgroundSummary?)
    /// A subagent or background command started, moved to the background or finished.
    case agentTask(AgentTask)
    /// An engine's whole task list; `parent` names the call of the subagent or pixie it
    /// belongs to, nil for the main agent's (B112).
    case plan([PlanStep], parent: String?)
    /// A called pixie's session paused at the usage limit, or went on (B112).
    case agentPaused(toolUseID: String, paused: Bool)
    /// The chat's whole group of pixies, as `GET /api/sessions/{id}/pixies` lists it.
    case pixieGroup([ChatPixieEntry])
    /// How full the context window is after a turn.
    case context(SessionContext?)
    /// The whole list of messages waiting for the turn, oldest first.
    case queued([QueuedMessage])
    /// The engine's suggested next message; nil once it goes (B179).
    case suggestion(String?)
    /// The conversation went back to before a user message; its events in the range are
    /// gone.
    case rewound(SessionRewind)
    /// The pull request's status changed on GitHub.
    case pullRequest(PullRequest)
    /// The pull request's review feedback changed; nil once there is none (B101).
    case prReview(PRReview?)
    /// The chat looks stuck, or stuck for another reason now.
    case stuck(StuckFlag)
    /// The chat no longer looks stuck.
    case unstuck(reason: StuckReason)
    case approvalCreated(Approval)
    case approvalResolved(Approval)
    case gitCommitted(sha: String)
    case gitPushed(branch: String)
    case gitFailed(step: String, stderr: String)
    case prOpened(url: String)
    case notify(Notice)
    case connectorsUpdated([Connector])
    case usageUpdated(UsageLimits)
    case usageWarning(UsageWarning)
    case claudeAccount(ClaudeLogin)
    case codexAccount(CodexLogin)
    /// Every engine's accounts, after any change to one of them (B98).
    case accountsChanged([EngineAccount])
    /// Read the engines again (B107).
    case engineState(EngineStateChange)
    case updatesChanged(EngineUpdates)
    /// Read the local models again (B106).
    case localModelsChanged
    case claudeCodeInstall(ClaudeCodeInstallProgress)
    case claudeCodeUpdated(ClaudeCodeStatus)
    /// List the plugins, skills and marketplaces again.
    case extensionsChanged
    /// Read the configuration page again, or a repo's when `repo` is set (B97).
    case configurationChanged(repo: String?)
    /// The Claude Code chats of these repos changed; list them again.
    case claudeChatsUpdated(repos: [String])
    /// A repo was registered, changed or removed, or the repos were reordered; the list is
    /// read again, whatever the payload holds.
    case reposChanged
    /// The repo's branches or worktrees changed; its branch map is read again (B96).
    case branchesChanged(repo: String)
    /// A muted line for the transcript.
    case sessionNotice(text: String)
    case workspace(SessionWorkspace)
    case pixieUpdated(Pixie)
    case pixieDeleted(String)
    case pixieTeamUpdated(PixieTeam)
    case pixieTeamDeleted(String)
    case pixieCard(PixieCard)
    case habitUpdated(PixieHabit)
    case habitDeleted(id: String, pixieID: String)
    case habitRunUpdated(HabitRun)
    case pixieReport(PixieReport)
    case pixieReportRead(ids: [String])
    /// The chat saved an artifact, shown as a card where it falls (B79).
    case sessionArtifact(ArtifactCard)
    case autopilotDecision(AutopilotDecision)
    case autopilotReport(AutopilotReport)
    case artifactSaved(ArtifactSaved)
    /// Each carries the unseen count of every project that has any (B160).
    case artifactSeen(id: String, unseen: [String: Int])
    case artifactDeleted(id: String, unseen: [String: Int])
    case artifactStorage(ArtifactStorageEvent)
    case artifactAsk(ArtifactAskEvent)
    case runChanged(RunChanged)
    case runOutput(folder: String, text: String)
    /// The targets the chat holds now; empty once it let them go (B150).
    case computerState([ComputerTarget])
    case computerFrame(ComputerFrame)
    case sideChatUpdated(SideChatView)
    case sideChatClosed
    case other

    private struct Field: CodingKey {
        let stringValue: String
        var intValue: Int? { nil }

        init(_ name: String) { stringValue = name }
        init?(stringValue: String) { self.init(stringValue) }
        init?(intValue: Int) { nil }
    }

    /// Reads the payload straight from the event's JSON, once; throws when it is not what
    /// the type holds.
    init(type: String, from decoder: any Decoder) throws {
        func payload<T: Decodable>(_: T.Type) throws -> T {
            try decoder.singleValueContainer().decode(T.self)
        }
        func field<T: Decodable>(_ key: String, as _: T.Type) throws -> T {
            try decoder.container(keyedBy: Field.self).decode(T.self, forKey: Field(key))
        }
        /// Nil when the field is null or left out.
        func optional<T: Decodable>(_ key: String, as _: T.Type) throws -> T? {
            try decoder.container(keyedBy: Field.self).decodeIfPresent(T.self, forKey: Field(key))
        }
        func flag(_ key: String) -> Bool { (try? field(key, as: Bool.self)) == true }
        switch type {
        case EventType.sessionCreated:
            self = .sessionCreated(try field("session", as: Session.self))
        case EventType.sessionUpdated:
            self = .sessionUpdated(try field("session", as: Session.self))
        case EventType.sessionState:
            self = .sessionState(
                try field("state", as: SessionState.self),
                error: try optional("error", as: String.self),
                serverDown: (try? field("code", as: String.self)) == LocalServerDown.code
                    ? LocalServerDown(
                        app: try? field("app", as: String.self),
                        address: try? field("address", as: String.self),
                        start: (try? field("start", as: String.self)).flatMap(LocalApp.init))
                    : nil)
        case EventType.sessionUserMessage: self = .userMessage(try payload(UserMessage.self))
        case EventType.sessionMessage: self = .message(try payload(AgentMessage.self))
        case EventType.sessionDelta: self = .delta(try field("text", as: String.self))
        case EventType.sessionThinking:
            self = .thinking(active: flag("active"))
        case EventType.sessionThinkingDelta:
            self = .thinkingDelta(
                try field("text", as: String.self),
                parent: try optional("parent_tool_use_id", as: String.self))
        case EventType.sessionSubagentDelta:
            self = .subagentDelta(
                try field("text", as: String.self),
                parent: try field("parent_tool_use_id", as: String.self))
        case EventType.sessionHook: self = .hook(try payload(HookRun.self))
        case EventType.sessionResult: self = .result(try payload(TurnResult.self))
        case EventType.sessionDeleted:
            self = .sessionDeleted(sessionID: try field("session_id", as: String.self))
        case EventType.sessionTasks: self = .tasks(try field("tasks", as: [TrackedTask].self))
        case EventType.sessionAgents:
            self = .agents(
                try field("agents", as: [TrackedAgent].self),
                background: try optional("background", as: BackgroundSummary.self))
        case EventType.sessionAgentTask: self = .agentTask(try payload(AgentTask.self))
        case EventType.sessionPlan:
            self = .plan(
                try field("steps", as: [PlanStep].self),
                parent: try optional("parent_tool_use_id", as: String.self))
        case EventType.sessionAgentPaused:
            self = .agentPaused(
                toolUseID: try field("tool_use_id", as: String.self),
                paused: flag("paused"))
        case EventType.sessionPixies:
            self = .pixieGroup(try field("group", as: [ChatPixieEntry].self))
        case EventType.sessionContext:
            self = .context(try optional("context", as: SessionContext.self))
        case EventType.sessionQueued: self = .queued(try field("queued", as: [QueuedMessage].self))
        case EventType.sessionSuggestion:
            self = .suggestion(try optional("text", as: String.self))
        case EventType.sessionRewound: self = .rewound(try payload(SessionRewind.self))
        case EventType.sessionPR: self = .pullRequest(try field("pr", as: PullRequest.self))
        case EventType.sessionPRReview: self = .prReview(try optional("review", as: PRReview.self))
        case EventType.sessionStuck: self = .stuck(try payload(StuckFlag.self))
        case EventType.sessionUnstuck:
            self = .unstuck(reason: try field("reason", as: StuckReason.self))
        case EventType.approvalCreated:
            self = .approvalCreated(try field("approval", as: Approval.self))
        case EventType.approvalResolved:
            self = .approvalResolved(try field("approval", as: Approval.self))
        case EventType.gitCommitted: self = .gitCommitted(sha: try field("sha", as: String.self))
        case EventType.gitPushed: self = .gitPushed(branch: try field("branch", as: String.self))
        case EventType.gitFailed:
            self = .gitFailed(
                step: try field("step", as: String.self),
                stderr: try field("stderr", as: String.self))
        case EventType.prOpened: self = .prOpened(url: try field("url", as: String.self))
        case EventType.notify: self = .notify(try payload(Notice.self))
        case EventType.connectorsUpdated:
            self = .connectorsUpdated(try field("connectors", as: [Connector].self))
        case EventType.usageUpdated: self = .usageUpdated(try payload(UsageLimits.self))
        case EventType.usageWarning: self = .usageWarning(try payload(UsageWarning.self))
        case EventType.accountClaude: self = .claudeAccount(try payload(ClaudeLogin.self))
        case EventType.accountCodex: self = .codexAccount(try payload(CodexLogin.self))
        case EventType.accountsChanged:
            self = .accountsChanged(try field("accounts", as: [EngineAccount].self))
        case EventType.engineState:
            self = .engineState(try payload(EngineStateChange.self))
        case EventType.updatesChanged:
            self = .updatesChanged(try payload(EngineUpdates.self))
        case EventType.localModelsChanged: self = .localModelsChanged
        case EventType.claudeCodeInstall:
            self = .claudeCodeInstall(try payload(ClaudeCodeInstallProgress.self))
        case EventType.claudeCodeUpdated:
            self = .claudeCodeUpdated(try payload(ClaudeCodeStatus.self))
        case EventType.extensionsUpdated: self = .extensionsChanged
        case EventType.configurationChanged:
            self = .configurationChanged(repo: try optional("repo", as: String.self))
        case EventType.claudeChatsUpdated:
            self = .claudeChatsUpdated(repos: try field("repos", as: [String].self))
        case EventType.repoAdded, EventType.repoUpdated, EventType.repoRemoved,
            EventType.reposReordered:
            self = .reposChanged
        case EventType.repoBranchesChanged:
            self = .branchesChanged(repo: try field("name", as: String.self))
        case EventType.sessionNotice:
            self = .sessionNotice(text: try field("text", as: String.self))
        case EventType.sessionWorkspace:
            self = .workspace(try payload(SessionWorkspace.self))
        case EventType.pixieUpdated: self = .pixieUpdated(try field("pixie", as: Pixie.self))
        case EventType.pixieDeleted: self = .pixieDeleted(try field("pixie_id", as: String.self))
        case EventType.pixieTeamUpdated:
            self = .pixieTeamUpdated(try field("team", as: PixieTeam.self))
        case EventType.pixieTeamDeleted:
            self = .pixieTeamDeleted(try field("id", as: String.self))
        case EventType.pixieCard: self = .pixieCard(try payload(PixieCard.self))
        case EventType.habitUpdated: self = .habitUpdated(try field("habit", as: PixieHabit.self))
        case EventType.habitDeleted:
            self = .habitDeleted(
                id: try field("id", as: String.self),
                pixieID: try field("pixie_id", as: String.self))
        case EventType.habitRunUpdated:
            self = .habitRunUpdated(try field("run", as: HabitRun.self))
        case EventType.pixieReport: self = .pixieReport(try field("report", as: PixieReport.self))
        case EventType.pixieReportRead:
            self = .pixieReportRead(ids: try field("ids", as: [String].self))
        case EventType.sessionArtifact:
            self = .sessionArtifact(try payload(ArtifactCard.self))
        case EventType.sessionAutopilotDecision:
            self = .autopilotDecision(try field("decision", as: AutopilotDecision.self))
        case EventType.sessionAutopilotReport:
            self = .autopilotReport(try field("report", as: AutopilotReport.self))
        case EventType.artifactSaved: self = .artifactSaved(try payload(ArtifactSaved.self))
        case EventType.artifactSeen:
            self = .artifactSeen(
                id: try field("artifact_id", as: String.self),
                unseen: try field("unseen_by_repo", as: [String: Int].self))
        case EventType.artifactDeleted:
            self = .artifactDeleted(
                id: try field("artifact_id", as: String.self),
                unseen: try field("unseen_by_repo", as: [String: Int].self))
        case EventType.artifactStorage:
            self = .artifactStorage(try payload(ArtifactStorageEvent.self))
        case EventType.artifactAsk: self = .artifactAsk(try payload(ArtifactAskEvent.self))
        case EventType.runChanged: self = .runChanged(try payload(RunChanged.self))
        case EventType.runOutput:
            self = .runOutput(
                folder: try field("folder", as: String.self),
                text: try field("text", as: String.self))
        case EventType.computerState:
            self = .computerState(try field("targets", as: [ComputerTarget].self))
        case EventType.computerFrame: self = .computerFrame(try payload(ComputerFrame.self))
        case EventType.sideChatUpdated:
            self = .sideChatUpdated(try field("side_chat", as: SideChatView.self))
        case EventType.sideChatClosed: self = .sideChatClosed
        default: self = .other
        }
    }
}

/// `session.rewound`: the daemon deleted the chat's events with ids from `message`
/// through `through`; later ones stay.
public struct SessionRewind: Decodable, Sendable, Hashable {
    /// The rewound user message's event id.
    public var message: Int
    public var through: Int
    public var text: String
    public var attachments: [Attachment]

    public func contains(_ event: Int) -> Bool {
        message <= event && event <= through
    }
}

/// Where a chat works, from `session.workspace`.
public struct SessionWorkspace: Decodable, Sendable, Hashable {
    /// The folder it works in, which after a move may be the project folder.
    public var path: String
    public var branch: String?
    public var baseRef: String?
    /// Sent when a chat moves (B119), and only then.
    public var mode: SessionMode?
    public var worktreePath: String?
    public var earlierWorktrees: [EarlierWorktree]?

    public init(
        path: String, branch: String?, baseRef: String?, mode: SessionMode? = nil,
        worktreePath: String? = nil, earlierWorktrees: [EarlierWorktree]? = nil
    ) {
        self.path = path
        self.branch = branch
        self.baseRef = baseRef
        self.mode = mode
        self.worktreePath = worktreePath
        self.earlierWorktrees = earlierWorktrees
    }

    enum CodingKeys: String, CodingKey {
        case path, branch, mode
        case baseRef = "base_ref"
        case worktreePath = "worktree_path"
        case earlierWorktrees = "earlier_worktrees"
    }
}

/// Where a user message came from, when not from the user typing it.
public enum MessageOrigin: String, UnknownSafeEnum {
    /// The daemon's report that the chats a pixie started have finished (B41).
    case reportBack = "report_back"
    /// A habit run's report, starting a pixie turn so the user can reply in context (B42).
    case report
    /// Nest's message that lets Claude continue after the usage limit reset (B78).
    case limitResume = "limit_resume"
    /// The report of a pixie the chat called in the background (B112).
    case pixieResult = "pixie_result"
    /// Nest's message that keeps a chat on Autopilot going (B120).
    case autopilot
    /// Nest's message that lets a chat go on after a restart cut it off (B177.1).
    case restartResume = "restart_resume"
    case unknown
}

/// How a pixie the chat called ended, on its `pixie_result` message (B112).
public enum PixieResultStatus: String, UnknownSafeEnum {
    case done, failed, stopped, interrupted
    case unknown
}

/// A step of an engine's own task list (`session.plan`, B112).
public struct PlanStep: Decodable, Sendable, Hashable {
    public var text: String
    public var status: TaskStatus

    public init(text: String, status: TaskStatus) {
        self.text = text
        self.status = status
    }
}

public struct UserMessage: Decodable, Sendable, Hashable {
    public var text: String
    public var attachments: [Attachment]
    /// The pixie that sent it into this chat with its tools (B41).
    public var fromPixie: String?
    public var origin: MessageOrigin?
    /// The GitHub issue Nest wrote the message from (B101).
    public var issue: IssueMessageInfo?
    /// The review comments Nest sent in it (B101).
    public var reviewFeedback: ReviewFeedbackInfo?
    /// A `pixie_result` message's pixie, the call it answers and how it ended (B112).
    public var pixieID: String?
    public var toolUseID: String?
    public var status: PixieResultStatus?

    enum CodingKeys: String, CodingKey {
        case text, attachments, origin, issue, status
        case fromPixie = "from_pixie"
        case reviewFeedback = "review_feedback"
        case pixieID = "pixie_id"
        case toolUseID = "tool_use_id"
    }
}

/// An agent message; subagent messages carry the Agent tool use id they belong to.
public struct AgentMessage: Decodable, Sendable, Hashable {
    public var blocks: [MessageBlock]
    public var parentToolUseID: String?

    enum CodingKeys: String, CodingKey {
        case blocks
        case parentToolUseID = "parent_tool_use_id"
    }
}

public enum MessageBlock: Decodable, Sendable, Hashable {
    case text(String)
    /// Thinking text, with how long it took when the daemon timed it.
    case thinking(String, durationMS: Int?)
    case toolUse(id: String, name: String, input: JSONValue)
    /// `images` are attachments the result carries (B59).
    case toolResult(toolUseID: String, content: String, isError: Bool, images: [ToolImage] = [])
    case unknown

    enum CodingKeys: String, CodingKey {
        case type, text, id, name, input, content, images
        case durationMS = "duration_ms"
        case toolUseID = "tool_use_id"
        case isError = "is_error"
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        switch try container.decode(String.self, forKey: .type) {
        case "text": self = .text(try container.decode(String.self, forKey: .text))
        case "thinking":
            self = .thinking(
                try container.decode(String.self, forKey: .text),
                durationMS: try container.decodeIfPresent(Int.self, forKey: .durationMS))
        case "tool_use":
            self = .toolUse(
                id: try container.decode(String.self, forKey: .id),
                name: try container.decode(String.self, forKey: .name),
                input: try container.decode(JSONValue.self, forKey: .input))
        case "tool_result":
            self = .toolResult(
                toolUseID: try container.decode(String.self, forKey: .toolUseID),
                content: try container.decode(String.self, forKey: .content),
                isError: try container.decodeIfPresent(Bool.self, forKey: .isError) ?? false,
                images: try container.decodeIfPresent([ToolImage].self, forKey: .images) ?? [])
        default: self = .unknown
        }
    }
}

/// The end of one turn.
public struct TurnResult: Decodable, Sendable, Hashable {
    public var isError: Bool
    public var subtype: String
    /// How long the turn took; older events may lack it.
    public var durationMS: Int?
    public var numTurns: Int
    public var errors: [String]
    /// The turn ended only to make way for the next message (Send now, or Claude Code
    /// ending it holding that message), so its error is no failure (B59).
    public var handoff: Bool
    /// The user stopped the turn: its error is no failure, the stopped line says it (B59).
    public var stopped: Bool
    /// The usage limit cut the turn off: its error is no failure, the chat is paused (B78).
    public var limit: Bool

    enum CodingKeys: String, CodingKey {
        case subtype, errors, handoff, stopped, limit
        case isError = "is_error"
        case durationMS = "duration_ms"
        case numTurns = "num_turns"
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        isError = try container.decode(Bool.self, forKey: .isError)
        subtype = try container.decode(String.self, forKey: .subtype)
        durationMS = try container.decodeIfPresent(Int.self, forKey: .durationMS)
        numTurns = try container.decode(Int.self, forKey: .numTurns)
        errors = try container.decode([String].self, forKey: .errors)
        handoff = try container.decodeIfPresent(Bool.self, forKey: .handoff) ?? false
        stopped = try container.decodeIfPresent(Bool.self, forKey: .stopped) ?? false
        limit = try container.decodeIfPresent(Bool.self, forKey: .limit) ?? false
    }

    /// Whether the turn failed: an error result that neither handed off, was stopped nor
    /// met the usage limit.
    public var failed: Bool { isError && !handoff && !stopped && !limit }

    /// The line for a turn that ended in an error: its first error, else its subtype, as
    /// the daemon words the failed state (D045).
    public var failure: String { "Failed: \(errors.first ?? subtype)" }
}

public enum HookOutcome: String, UnknownSafeEnum {
    case success, error, cancelled
    case unknown
}

/// A hook that had something to say, from `session.hook`: its message for the user, what
/// it printed, or why it failed. Shown as a muted line like Claude Code's.
public struct HookRun: Decodable, Sendable, Hashable {
    /// The event and what it matched, such as `PostToolUse:Edit`.
    public var name: String
    public var event: String
    public var outcome: HookOutcome
    public var exitCode: Int?
    public var systemMessage: String?
    public var output: String?

    public init(
        name: String, event: String, outcome: HookOutcome, exitCode: Int?,
        systemMessage: String?, output: String?
    ) {
        self.name = name
        self.event = event
        self.outcome = outcome
        self.exitCode = exitCode
        self.systemMessage = systemMessage
        self.output = output
    }

    enum CodingKeys: String, CodingKey {
        case outcome, output
        case name = "hook_name"
        case event = "hook_event"
        case exitCode = "exit_code"
        case systemMessage = "system_message"
    }

    public var isFailure: Bool { outcome == .error }

    /// Whether Claude Code would show it: a message for the user, or a hook that did not
    /// succeed. A successful hook's output was context for Claude (SessionStart,
    /// UserPromptSubmit); the daemon no longer sends it, older chats stored it (B59).
    public var isShown: Bool {
        systemMessage != nil || outcome != .success || (exitCode ?? 0) != 0
    }

    /// "PreToolUse:Bash hook failed (exit 2)", "PostToolUse:Edit says: Formatted 2 files",
    /// or "PostToolUse:Edit hook output".
    public var title: String {
        if isFailure {
            return "\(name) hook failed" + (exitCode.map { " (exit \($0))" } ?? "")
        }
        return systemMessage.map { "\(name) says: \($0)" } ?? "\(name) hook output"
    }

    /// What the line opens to: the output, and on a failure its message first.
    public var detail: String? {
        let parts = isFailure ? [systemMessage, output] : [output]
        let text = parts.compactMap { $0 }.joined(separator: "\n")
        return text.isEmpty ? nil : text
    }
}

public enum NoticeKind: String, UnknownSafeEnum {
    case needsApproval = "needs_approval"
    case question
    case reviewReady = "review_ready"
    case failed
    case finished
    /// A chat's pull request failed its checks.
    case ciFailed = "ci_failed"
    /// A chat's pull request is green and mergeable.
    case readyToMerge = "ready_to_merge"
    /// Review comments wait on a chat's pull request (B101).
    case reviewComments = "review_comments"
    case stuck
    /// A pixie's report (B42); the Mac posts these from `pixie.report` events.
    case pixieReport = "pixie_report"
    /// A pixie a chat called stopped for the user's decision (B133).
    case pixieWaiting = "pixie_waiting"
    /// A chat paused at the usage limit, in place of `finished` for that turn (B78).
    case usageLimit = "usage_limit"
    case unknown
}

/// Something the user should hear about (`notify` events).
public struct Notice: Decodable, Sendable, Hashable {
    public var kind: NoticeKind
    public var sessionID: String
    public var repo: String
    public var title: String
    public var text: String
    /// The pixie's name, on a pixie's notices such as `pixie_report` (B42).
    public var pixieName: String?

    enum CodingKeys: String, CodingKey {
        case kind, repo, title, text
        case sessionID = "session_id"
        case pixieName = "pixie_name"
    }
}
