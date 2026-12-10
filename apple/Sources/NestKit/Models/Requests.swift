import Foundation

/// `POST /api/sessions`; fields left nil use the daemon's defaults.
public struct CreateSessionRequest: Encodable, Sendable, Hashable {
    public var repo: String
    public var prompt: String
    public var title: String?
    public var mode: SessionMode?
    public var model: String?
    public var effort: Effort?
    public var permissionMode: PermissionMode?
    public var attachmentIDs: [String]
    /// Worktree chats only: the local branch the worktree starts from (B55).
    public var base: String?
    /// Worktree chats only: the new branch's name; nil lets the daemon name it.
    public var branch: String?
    /// The engine, such as `codex`; nil runs on Claude (B91).
    public var provider: String?
    /// An existing worktree of the repo the chat joins, instead of making one (B96).
    public var worktreePath: String?
    /// An existing local branch the chat works on itself (B96 round 3): in place when it
    /// is the folder's, else in that branch's worktree, made when it has none.
    public var onBranch: String?
    /// The GitHub issue the chat starts from: the daemon makes it the first message, after
    /// any prompt, and the issue's title the chat's (B101).
    public var issue: Int?
    /// Starts the chat on Autopilot, in a worktree unless `mode` says otherwise (B120).
    public var autopilot: SetAutopilotRequest?
    /// In the engine's sandbox; nil: as the agent defaults say (B177.2).
    public var sandbox: Bool?

    public init(
        repo: String, prompt: String, title: String? = nil, mode: SessionMode? = nil,
        model: String? = nil, effort: Effort? = nil, permissionMode: PermissionMode? = nil,
        attachmentIDs: [String] = [], base: String? = nil, branch: String? = nil,
        provider: String? = nil, worktreePath: String? = nil, onBranch: String? = nil,
        issue: Int? = nil, autopilot: SetAutopilotRequest? = nil, sandbox: Bool? = nil
    ) {
        self.repo = repo
        self.prompt = prompt
        self.title = title
        self.mode = mode
        self.model = model
        self.effort = effort
        self.permissionMode = permissionMode
        self.attachmentIDs = attachmentIDs
        self.base = base
        self.branch = branch
        self.provider = provider
        self.worktreePath = worktreePath
        self.onBranch = onBranch
        self.issue = issue
        self.autopilot = autopilot
        self.sandbox = sandbox
    }

    enum CodingKeys: String, CodingKey {
        case repo, prompt, title, mode, model, effort, base, branch, provider, issue, autopilot
        case sandbox
        case permissionMode = "permission_mode"
        case attachmentIDs = "attachment_ids"
        case worktreePath = "worktree_path"
        case onBranch = "on_branch"
    }
}

/// `PATCH /api/sessions/{id}`; nil fields are left unchanged.
public struct UpdateSessionRequest: Encodable, Sendable, Hashable {
    public var model: String?
    /// Applies from the chat's next message.
    public var effort: Effort?
    public var permissionMode: PermissionMode?
    /// Applies when the agent run next opens, like effort.
    public var compactAt: CompactAt?
    /// Applies from the chat's next message.
    public var sandbox: Bool?
    public var title: String?
    public var pinned: Bool?
    /// True archives the session and closes its agent run; false restores it.
    public var archived: Bool?

    public init(
        model: String? = nil, effort: Effort? = nil, permissionMode: PermissionMode? = nil,
        compactAt: CompactAt? = nil, sandbox: Bool? = nil, title: String? = nil,
        pinned: Bool? = nil, archived: Bool? = nil
    ) {
        self.model = model
        self.effort = effort
        self.permissionMode = permissionMode
        self.compactAt = compactAt
        self.sandbox = sandbox
        self.title = title
        self.pinned = pinned
        self.archived = archived
    }

    enum CodingKeys: String, CodingKey {
        case model, effort, sandbox, title, pinned, archived
        case permissionMode = "permission_mode"
        case compactAt = "compact_at"
    }
}

/// `POST /api/sessions/{id}/approve`: commit, push and open a pull request.
public struct ApproveRequest: Encodable, Sendable, Hashable {
    public var commitMessage: String
    /// In-place sessions only, and required there: the files to commit.
    public var files: [String]?
    public var push: Bool
    public var openPR: Bool
    public var prTitle: String?
    public var prBody: String?
    /// HEAD's commit as the review showed it; the daemon refuses if it moved since.
    public var expectedHead: String?
    /// The fingerprint of the review the user saw; the daemon refuses if the changes differ.
    public var expectedFingerprint: String?
    /// The address origin pushes to now, which the user agreed to push to (I-008).
    public var confirmRemoteURL: String?

    public init(
        commitMessage: String, files: [String]? = nil, push: Bool = true, openPR: Bool = true,
        prTitle: String? = nil, prBody: String? = nil,
        expectedHead: String? = nil, expectedFingerprint: String? = nil,
        confirmRemoteURL: String? = nil
    ) {
        self.commitMessage = commitMessage
        self.files = files
        self.push = push
        self.openPR = openPR
        self.prTitle = prTitle
        self.prBody = prBody
        self.expectedHead = expectedHead
        self.expectedFingerprint = expectedFingerprint
        self.confirmRemoteURL = confirmRemoteURL
    }

    enum CodingKeys: String, CodingKey {
        case files, push
        case commitMessage = "commit_message"
        case openPR = "open_pr"
        case prTitle = "pr_title"
        case prBody = "pr_body"
        case expectedHead = "expected_head"
        case expectedFingerprint = "expected_fingerprint"
        case confirmRemoteURL = "confirm_remote_url"
    }
}

/// `POST /api/approvals/{id}/resolve` for permissions, questions and plans.
public struct ResolveApprovalRequest: Encodable, Sendable, Hashable {
    public enum Behavior: String, Encodable, Sendable {
        case allow, deny
    }

    public enum Decision: String, Encodable, Sendable {
        case approve
        case keepPlanning = "keep_planning"
    }

    public var behavior: Behavior?
    public var message: String?
    /// Allow the tool for the rest of the session.
    public var always: Bool
    /// Question text to the chosen labels (or free text).
    public var answers: [String: [String]]?
    public var dismiss: Bool
    /// Plans only.
    public var decision: Decision?
    /// Approved plans only: how the chat goes on (`PermissionMode.planChoices`).
    public var mode: PermissionMode?

    public static func allow(always: Bool = false, message: String? = nil) -> Self {
        Self(behavior: .allow, message: message, always: always, answers: nil, dismiss: false)
    }

    public static func deny(message: String? = nil) -> Self {
        Self(behavior: .deny, message: message, always: false, answers: nil, dismiss: false)
    }

    public static func answer(_ answers: [String: [String]]) -> Self {
        Self(behavior: nil, message: nil, always: false, answers: answers, dismiss: false)
    }

    public static func dismiss(message: String? = nil) -> Self {
        Self(behavior: nil, message: message, always: false, answers: nil, dismiss: true)
    }

    /// Continues with the plan in the given mode, Accept edits unless chosen otherwise.
    public static func approvePlan(mode: PermissionMode = .acceptEdits) -> Self {
        Self(
            behavior: nil, message: nil, always: false, answers: nil, dismiss: false,
            decision: .approve, mode: mode)
    }

    /// Sends Claude back to planning, with the user's note when it is not blank.
    public static func keepPlanning(note: String = "") -> Self {
        let trimmed = note.trimmingCharacters(in: .whitespacesAndNewlines)
        return Self(
            behavior: nil, message: trimmed.isEmpty ? nil : trimmed, always: false,
            answers: nil, dismiss: false, decision: .keepPlanning)
    }
}

struct RegisterRepoRequest: Encodable {
    var path: String
    var name: String?
}

struct MessageRequest: Encodable {
    var text: String
    var attachmentIDs: [String]
    /// Sent only when set: stop the running turn and run this message next.
    var interrupt: Bool?

    enum CodingKeys: String, CodingKey {
        case text, interrupt
        case attachmentIDs = "attachment_ids"
    }
}

struct FeedbackRequest: Encodable {
    var text: String
}

struct VisibilityRequest: Encodable {
    var visible: Bool
    var client: String
}

struct RepoOrderRequest: Encodable {
    var order: [String]
}

/// `PUT /api/repos/{name}/selected-place` (B131): a branch or a worktree; neither clears it.
public struct SelectPlaceRequest: Encodable, Sendable, Hashable {
    public var branch: String?
    public var worktreePath: String?

    public init(branch: String? = nil, worktreePath: String? = nil) {
        self.branch = branch
        self.worktreePath = worktreePath
    }

    enum CodingKeys: String, CodingKey {
        case branch
        case worktreePath = "worktree_path"
    }
}

/// `POST /api/repos/{name}/remote-branches` (B131).
struct TrackRemoteBranchRequest: Encodable {
    let remote: String
    let name: String
}

struct TrackedBranch: Decodable {
    let branch: String
}

/// `POST /api/repos/{name}/refresh` (B131): how each of the project's remotes answered.
public struct RemotesRefresh: Decodable, Sendable, Hashable {
    public var remotes: [Remote]

    public init(remotes: [Remote]) {
        self.remotes = remotes
    }

    public struct Remote: Decodable, Sendable, Hashable {
        public var name: String
        /// Why it could not be fetched; nil when it was.
        public var error: String?

        public init(name: String, error: String? = nil) {
            self.name = name
            self.error = error
        }
    }
}

struct OpenRepoRequest: Encodable {
    var app: String
}

/// Nil goes back to the first installed editor.
struct DefaultEditorRequest: Encodable {
    var `default`: String?
}

struct ArchiveRequest: Encodable {
    var archived: Bool
}

struct RewindRequest: Encodable {
    /// The user message's event id.
    var message: Int
    var restore: RewindRestore
    var confirmShared: Bool?

    enum CodingKeys: String, CodingKey {
        case message, restore
        case confirmShared = "confirm_shared"
    }
}

/// Body of `POST /api/sessions/{id}/shared-files` (B177.3).
public struct ClaimSharedFileRequest: Encodable, Sendable, Hashable {
    public var path: String
    public var ownerSessionID: String?
    public var expectedOID: String?

    public init(path: String, ownerSessionID: String?, expectedOID: String? = nil) {
        self.path = path
        self.ownerSessionID = ownerSessionID
        self.expectedOID = expectedOID
    }

    enum CodingKeys: String, CodingKey {
        case path
        case ownerSessionID = "owner_session_id"
        case expectedOID = "expected_oid"
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(path, forKey: .path)
        try container.encode(ownerSessionID, forKey: .ownerSessionID)
        try container.encodeIfPresent(expectedOID, forKey: .expectedOID)
    }
}

struct ShellRequest: Encodable {
    var command: String
}

struct MemoryRequest: Encodable {
    var text: String
    var scope: MemoryScope
}

struct ForkRequest: Encodable {
    /// The user message's event id.
    var message: Int
}

/// `POST /api/pixies`; fields left nil use the daemon's defaults.
public struct CreatePixieRequest: Encodable, Sendable, Hashable {
    public var name: String
    public var slug: String?
    public var mascot: Mascot?
    public var color: String?
    public var model: String?
    public var effort: Effort?
    public var permissionMode: PermissionMode?
    public var autonomy: Autonomy?
    public var projectAccess: ProjectAccess?
    public var skills: [String]?
    public var hidden: Bool?
    /// The first text of the pixie's `SOUL.md`.
    public var soul: String?

    public init(
        name: String, slug: String? = nil, mascot: Mascot? = nil, color: String? = nil,
        model: String? = nil, effort: Effort? = nil, permissionMode: PermissionMode? = nil,
        autonomy: Autonomy? = nil, projectAccess: ProjectAccess? = nil, skills: [String]? = nil,
        hidden: Bool? = nil, soul: String? = nil
    ) {
        self.name = name
        self.slug = slug
        self.mascot = mascot
        self.color = color
        self.model = model
        self.effort = effort
        self.permissionMode = permissionMode
        self.autonomy = autonomy
        self.projectAccess = projectAccess
        self.skills = skills
        self.hidden = hidden
        self.soul = soul
    }

    enum CodingKeys: String, CodingKey {
        case name, slug, mascot, color, model, effort, autonomy, skills, hidden, soul
        case permissionMode = "permission_mode"
        case projectAccess = "project_access"
    }
}

/// `POST /api/pixies/draft`.
struct DraftPixieRequest: Encodable {
    var description: String
}

/// `PATCH /api/pixies/{id}`; nil fields are left unchanged.
public struct UpdatePixieRequest: Encodable, Sendable, Hashable {
    public var name: String?
    public var slug: String?
    public var mascot: Mascot?
    public var color: String?
    /// The engine to run on (B91); another one sets its default model and thinking unless
    /// they are given too.
    public var provider: String?
    public var model: String?
    public var effort: Effort?
    public var compactAt: CompactAt?
    public var sandbox: PixieSandbox?
    public var permissionMode: PermissionMode?
    public var autonomy: Autonomy?
    public var projectAccess: ProjectAccess?
    public var skills: [String]?
    public var hidden: Bool?
    /// The team to join.
    public var teamID: String?
    /// True sends `"team_id": null`: the pixie leaves its team. A `teamID` set as well wins.
    public var leavesTeam: Bool
    /// `PixieLimits.running`.
    public var maxRunning: Int?
    /// `PixieLimits.perDay`.
    public var maxPerDay: Int?

    public init(
        name: String? = nil, slug: String? = nil, mascot: Mascot? = nil, color: String? = nil,
        provider: String? = nil, model: String? = nil, effort: Effort? = nil,
        compactAt: CompactAt? = nil, sandbox: PixieSandbox? = nil,
        permissionMode: PermissionMode? = nil, autonomy: Autonomy? = nil,
        projectAccess: ProjectAccess? = nil, skills: [String]? = nil, hidden: Bool? = nil,
        teamID: String? = nil,
        leavesTeam: Bool = false, maxRunning: Int? = nil, maxPerDay: Int? = nil
    ) {
        self.name = name
        self.slug = slug
        self.mascot = mascot
        self.color = color
        self.provider = provider
        self.model = model
        self.effort = effort
        self.compactAt = compactAt
        self.sandbox = sandbox
        self.permissionMode = permissionMode
        self.autonomy = autonomy
        self.projectAccess = projectAccess
        self.skills = skills
        self.hidden = hidden
        self.teamID = teamID
        self.leavesTeam = leavesTeam
        self.maxRunning = maxRunning
        self.maxPerDay = maxPerDay
    }

    enum CodingKeys: String, CodingKey {
        case name, slug, mascot, color, provider, model, effort, autonomy, skills, hidden
        case sandbox
        case permissionMode = "permission_mode"
        case projectAccess = "project_access"
        case teamID = "team_id"
        case maxRunning = "max_running"
        case maxPerDay = "max_per_day"
        case compactAt = "compact_at"
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encodeIfPresent(name, forKey: .name)
        try container.encodeIfPresent(slug, forKey: .slug)
        try container.encodeIfPresent(mascot, forKey: .mascot)
        try container.encodeIfPresent(color, forKey: .color)
        try container.encodeIfPresent(provider, forKey: .provider)
        try container.encodeIfPresent(model, forKey: .model)
        try container.encodeIfPresent(effort, forKey: .effort)
        try container.encodeIfPresent(compactAt, forKey: .compactAt)
        try container.encodeIfPresent(sandbox, forKey: .sandbox)
        try container.encodeIfPresent(permissionMode, forKey: .permissionMode)
        try container.encodeIfPresent(autonomy, forKey: .autonomy)
        try container.encodeIfPresent(projectAccess, forKey: .projectAccess)
        try container.encodeIfPresent(skills, forKey: .skills)
        try container.encodeIfPresent(hidden, forKey: .hidden)
        if let teamID {
            try container.encode(teamID, forKey: .teamID)
        } else if leavesTeam {
            try container.encodeNil(forKey: .teamID)
        }
        try container.encodeIfPresent(maxRunning, forKey: .maxRunning)
        try container.encodeIfPresent(maxPerDay, forKey: .maxPerDay)
    }
}

/// `POST /api/pixies/{id}/habits`: a habit needs a schedule or at least one trigger.
public struct CreateHabitRequest: Encodable, Sendable, Hashable {
    public var name: String
    public var prompt: String
    public var schedule: HabitSchedule?
    public var triggers: [HabitTrigger]
    /// Events on GitHub that run it (B148).
    public var github: [GitHubWatch]
    public var maxMinutes: Int
    public var enabled: Bool
    /// Its runs go on Autopilot (B120).
    public var autopilot: Bool

    public init(
        name: String, prompt: String, schedule: HabitSchedule?, triggers: [HabitTrigger],
        github: [GitHubWatch] = [], maxMinutes: Int, enabled: Bool = true,
        autopilot: Bool = false
    ) {
        self.name = name
        self.prompt = prompt
        self.schedule = schedule
        self.triggers = triggers
        self.github = github
        self.maxMinutes = maxMinutes
        self.enabled = enabled
        self.autopilot = autopilot
    }

    enum CodingKeys: String, CodingKey {
        case name, prompt, schedule, triggers, github, enabled, autopilot
        case maxMinutes = "max_minutes"
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(name, forKey: .name)
        try container.encode(prompt, forKey: .prompt)
        try container.encode(schedule, forKey: .schedule)
        try container.encode(triggers, forKey: .triggers)
        // None is the daemon's default, and what a daemon before B148 accepts.
        if !github.isEmpty {
            try container.encode(github, forKey: .github)
        }
        try container.encode(maxMinutes, forKey: .maxMinutes)
        try container.encode(enabled, forKey: .enabled)
        // Off is the daemon's default.
        if autopilot {
            try container.encode(true, forKey: .autopilot)
        }
    }
}

/// `PATCH /api/pixies/{id}/habits/{hid}`: only the fields given change.
public struct UpdateHabitRequest: Encodable, Sendable, Hashable {
    public var name: String?
    public var prompt: String?
    public var schedule: HabitSchedule?
    /// True sends `"schedule": null`: the habit runs on its triggers only.
    public var clearsSchedule: Bool
    public var triggers: [HabitTrigger]?
    public var github: [GitHubWatch]?
    public var maxMinutes: Int?
    public var enabled: Bool?
    public var autopilot: Bool?

    public init(
        name: String? = nil, prompt: String? = nil, schedule: HabitSchedule? = nil,
        clearsSchedule: Bool = false, triggers: [HabitTrigger]? = nil,
        github: [GitHubWatch]? = nil, maxMinutes: Int? = nil, enabled: Bool? = nil,
        autopilot: Bool? = nil
    ) {
        self.name = name
        self.prompt = prompt
        self.schedule = schedule
        self.clearsSchedule = clearsSchedule
        self.triggers = triggers
        self.github = github
        self.maxMinutes = maxMinutes
        self.enabled = enabled
        self.autopilot = autopilot
    }

    enum CodingKeys: String, CodingKey {
        case name, prompt, schedule, triggers, github, enabled, autopilot
        case maxMinutes = "max_minutes"
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encodeIfPresent(name, forKey: .name)
        try container.encodeIfPresent(prompt, forKey: .prompt)
        if let schedule {
            try container.encode(schedule, forKey: .schedule)
        } else if clearsSchedule {
            try container.encodeNil(forKey: .schedule)
        }
        try container.encodeIfPresent(triggers, forKey: .triggers)
        try container.encodeIfPresent(github, forKey: .github)
        try container.encodeIfPresent(maxMinutes, forKey: .maxMinutes)
        try container.encodeIfPresent(enabled, forKey: .enabled)
        try container.encodeIfPresent(autopilot, forKey: .autopilot)
    }
}

/// `POST /api/pixie-teams`; the daemon derives the handle from the name when it is nil.
public struct CreatePixieTeamRequest: Encodable, Sendable, Hashable {
    public var name: String
    public var handle: String?

    public init(name: String, handle: String? = nil) {
        self.name = name
        self.handle = handle
    }
}

/// `PATCH /api/pixie-teams/{id}`; nil fields are left unchanged. The leader must be a
/// member.
public struct UpdatePixieTeamRequest: Encodable, Sendable, Hashable {
    public var name: String?
    public var handle: String?
    public var leaderID: String?

    public init(name: String? = nil, handle: String? = nil, leaderID: String? = nil) {
        self.name = name
        self.handle = handle
        self.leaderID = leaderID
    }

    enum CodingKeys: String, CodingKey {
        case name, handle
        case leaderID = "leader_id"
    }
}

/// `PUT /api/pixies/order`: every pixie's id, in the new order.
public struct ReorderPixiesRequest: Encodable, Sendable, Hashable {
    public var ids: [String]

    public init(ids: [String]) {
        self.ids = ids
    }
}

/// `PUT /api/pixies/{id}/files/{name}`: the hash is the one the writer read, null for a
/// file that does not exist yet.
public struct WritePixieFileRequest: Encodable, Sendable, Hashable {
    public var text: String
    public var hash: String?

    public init(text: String, hash: String?) {
        self.text = text
        self.hash = hash
    }

    enum CodingKeys: String, CodingKey {
        case text, hash
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(text, forKey: .text)
        try container.encode(hash, forKey: .hash)
    }
}
