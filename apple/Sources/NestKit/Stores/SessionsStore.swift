import Foundation
import Observation

/// The groups of the iPhone's chat list, in display order (`design/ui-rules.json`).
public enum SessionGroupKind: String, Sendable, CaseIterable {
    case pinned, needsYou, running, idle, done, archived
}

/// The Board view's columns, in display order.
public enum BoardColumn: String, Sendable, CaseIterable {
    case running, waiting, review, done

    public var title: String {
        switch self {
        case .running: "Running"
        case .waiting: "Waiting on you"
        case .review: "Ready for review"
        case .done: "Done"
        }
    }
}

/// The kinds of Needs you cards, in the order they are listed (`design/ui-rules.json`).
public enum NeedsYouSection: String, Sendable, CaseIterable {
    /// Pending approvals, oldest first.
    case approvals
    /// Chats whose pull request failed its checks (`SessionsStore.checksFailed`).
    case checksFailed = "checks_failed"
    /// Chats that look stuck (`SessionsStore.stuck`).
    case stuck
}

/// What a project's tab shows: how much needs the user and whether a chat runs.
public struct ProjectStatus: Sendable, Equatable {
    public var attention = 0
    /// The color of what needs the user; nil when nothing does.
    public var tone: StatusTone?
    public var running = false

    public init() {}

    init(attention: Int, tone: StatusTone?, running: Bool) {
        self.attention = attention
        self.tone = tone
        self.running = running
    }
}

/// All sessions (chats) by id, with the actions of the sidebar and composer.
@MainActor @Observable
public final class SessionsStore {
    /// Each chat on its own, so a change to one wakes only what shows it.
    @ObservationIgnored private let chats = PerChat<Session>()
    /// The chats each chat started, as its tree lists them.
    @ObservationIgnored private let startedChats = PerChat<[String]>()
    /// Sessions whose pull request is being read from GitHub now.
    public private(set) var refreshingPR: Set<String> = []
    /// Paused sessions whose Resume now is on its way to the daemon (B78).
    public private(set) var resumingLimit: Set<String> = []
    /// Chats whose Autopilot change the daemon has not answered yet (B120).
    public private(set) var settingAutopilot: Set<String> = []
    /// Chats whose computer use switch or Stop the daemon has not answered yet (B150).
    public private(set) var settingComputer: Set<String> = []
    /// Chats whose branch is being rebased or pushed onto its new base (B149).
    public private(set) var restacking: Set<String> = []
    /// Chats whose review guide is being asked for or posted (B149).
    public private(set) var guideBusy: Set<String> = []

    let api: any NestAPI
    let approvals: ApprovalsStore
    @ObservationIgnored private let live = LiveEventLog()
    /// Open sessions the last read of those did not list, until the archived ones are read.
    @ObservationIgnored private var unlisted: Set<String> = []

    public init(api: any NestAPI, approvals: ApprovalsStore) {
        self.api = api
        self.approvals = approvals
    }

    /// Loads open and archived sessions of every repo; live events that arrive meanwhile
    /// apply again on top. The daemon lists no pixie chats, so the ones already read stay
    /// (D072).
    public func load() async throws {
        _ = try await live.read {
            async let open = self.api.sessions(repo: nil, archived: false)
            async let archived = self.api.sessions(repo: nil, archived: true)
            return try await (open, archived)
        } store: { open, archived in
            storeOpen(open)
            storeArchived(archived)
        } replay: {
            apply($0)
        }
    }

    /// Loads the open sessions, all a window needs at first. One no longer among them may
    /// have been archived, which only the archived ones tell, so it stays until those load.
    func loadOpen() async throws {
        _ = try await live.read {
            try await self.api.sessions(repo: nil, archived: false)
        } store: {
            storeOpen($0)
        } replay: {
            apply($0)
        }
    }

    private func storeOpen(_ list: [Session]) {
        let listed = Set(list.map(\.id))
        unlisted = Set(
            sessions.values.filter {
                $0.pixieID == nil && !$0.isArchived && !listed.contains($0.id)
            }.map(\.id))
        list.forEach { store($0) }
    }

    /// Loads the archived sessions; those gone from both lists leave.
    func loadArchived() async throws {
        _ = try await live.read {
            try await self.api.sessions(repo: nil, archived: true)
        } store: {
            storeArchived($0)
        } replay: {
            apply($0)
        }
    }

    private func storeArchived(_ list: [Session]) {
        let listed = Set(list.map(\.id))
        let archived = sessions.values.filter { $0.pixieID == nil && $0.isArchived }
        for id in unlisted.union(archived.map(\.id)) where !listed.contains(id) {
            set(nil, for: id)
        }
        unlisted = []
        list.forEach { store($0) }
    }

    /// Every chat. What shows only one reads `session(_:)`, which its changes alone wake.
    public var sessions: [String: Session] { chats.all }

    public func session(_ id: String) -> Session? {
        chats[id]
    }

    /// The chats `parent` started that its tree lists (`SpawnedChats.children`).
    public func started(by parent: String) -> [Session] {
        (startedChats[parent] ?? []).compactMap(session)
    }

    /// The repo's sessions, most recently updated first. Pixie chats belong to no project
    /// and are left out (D072).
    public func sessions(in repo: String) -> [Session] {
        sessions.values.filter { $0.repo == repo && $0.pixieID == nil }.sorted {
            ($0.updatedAt, $0.id) > ($1.updatedAt, $1.id)
        }
    }

    /// A chat's group in the iPhone's chat list (`design/ui-rules.json`); the Mac lists
    /// chats by time instead (B77) but shares the rule.
    public func group(of session: Session) -> SessionGroupKind {
        if session.isArchived {
            return .archived
        }
        if session.pinned {
            return .pinned
        }
        if needsYou(session) {
            return .needsYou
        }
        switch session.state {
        case .starting, .running: return .running
        case .closed: return .done
        default: return .idle
        }
    }

    /// Waiting on a prompt or question, holding work to review or a pull request to
    /// merge, or looking stuck, as on the iPhone (`design/ui-rules.json`).
    public func needsYou(_ session: Session) -> Bool {
        let tone = tone(of: session)
        return tone == .waiting || tone == .review || session.stuck != nil
    }

    /// The status color of a session's dot and pill: a prompt, question or plan waits
    /// first; work to review or a pull request to merge shows as review while idle; a
    /// chat paused at the usage limit takes the interrupted grey, as on the iPhone (B78).
    public func tone(of session: Session) -> StatusTone {
        let kinds = pendingKinds(of: session)
        if session.state == .waiting || !kinds.isDisjoint(with: Self.promptKinds) {
            return .waiting
        }
        let idle = session.state == .idle || session.state == .unknown
        let ready = idle && (kinds.contains(.review) || kinds.contains(.merge))
        if idle && session.isLimitPaused && !ready {
            return .interrupted
        }
        return StatusTone.of(session.state, hasReview: ready)
    }

    /// The status words of a session's pill, sidebar row and palette entry: a question
    /// first, then a plan, then a permission prompt, as on the iPhone.
    public func statusLabel(of session: Session) -> String {
        let kinds = pendingKinds(of: session)
        if kinds.contains(.question) {
            return "Question"
        }
        if kinds.contains(.plan) {
            return "Plan ready"
        }
        if kinds.contains(.permission) || session.state == .waiting {
            return "Needs approval"
        }
        switch session.state {
        case .starting: return "Starting"
        case .running: return "Running"
        case .interrupted: return "Interrupted"
        case .failed: return "Failed"
        case .closed: return "Done"
        case .idle, .waiting, .unknown:
            if kinds.contains(.review) {
                return "Ready for review"
            }
            if kinds.contains(.merge) {
                return "Ready to merge"
            }
            return session.isLimitPaused ? "Paused" : "Idle"
        }
    }

    /// Approvals that make a chat wait on the user before anything else.
    static let promptKinds: Set<ApprovalKind> = [.question, .plan, .permission]

    private func pendingKinds(of session: Session) -> Set<ApprovalKind> {
        Set(approvals.pending(session: session.id).map(\.kind))
    }

    /// The Board view of a repo's open (not archived) sessions.
    public func board(in repo: String) -> [BoardColumn: [Session]] {
        var columns: [BoardColumn: [Session]] = [:]
        for session in sessions(in: repo) where !session.isArchived {
            columns[column(of: session), default: []].append(session)
        }
        return columns
    }

    func column(of session: Session) -> BoardColumn {
        switch session.state {
        case .starting, .running: .running
        case .waiting: .waiting
        default: approvals.hasPendingReview(session: session.id) ? .review : .done
        }
    }

    /// Chats whose open pull request has failed checks and that wait for the user: not
    /// working, closed or archived, and with no review of new work pending. The ones whose
    /// checks changed longest ago come first.
    public func checksFailed(in repo: String?) -> [Session] {
        listed(in: repo).compactMap { session -> (Session, Date)? in
            guard let pr = session.pr, pr.state == .open, pr.checks.state == .failure,
                !session.state.isInFlight, session.state != .closed, !session.isArchived,
                !approvals.hasPendingReview(session: session.id)
            else { return nil }
            return (session, pr.changedAt)
        }
        .sorted { ($0.1, $0.0.id) < ($1.1, $1.0.id) }
        .map(\.0)
    }

    /// Chats that look stuck, for their Needs you cards, the longest stuck first; archived
    /// ones and pixie chats are left out.
    public func stuck(in repo: String?) -> [Session] {
        listed(in: repo).compactMap { session -> (Session, Date)? in
            guard let flag = session.stuck, !session.isArchived else { return nil }
            return (session, flag.since)
        }
        .sorted { ($0.1, $0.0.id) < ($1.1, $1.0.id) }
        .map(\.0)
    }

    /// The pending approvals that need the user now, of one project or of all. A review or
    /// merge waits while its chat is at work: it cannot be acted on yet, and the turn may
    /// replace it. An archived chat's are left out, as its failed checks and stuck flag are;
    /// unarchiving it brings them back (B160).
    public func waitingApprovals(in repo: String? = nil) -> [Approval] {
        let pending = repo.map(approvals.pending(repo:)) ?? approvals.pending
        return pending.filter { approval in
            if chats[approval.sessionID]?.isArchived == true { return false }
            guard approval.kind == .review || approval.kind == .merge else { return true }
            return chats[approval.sessionID]?.state.isInFlight != true
        }
    }

    /// The color of what waits on the user in a project: review when it is only finished
    /// work, waiting for anything else or a mix; nil when nothing does.
    public func attentionTone(of repo: String) -> StatusTone? {
        guard attention(of: repo) > 0 else { return nil }
        let onlyWork =
            checksFailed(in: repo).isEmpty && stuck(in: repo).isEmpty
            && waitingApprovals(in: repo).allSatisfy { $0.kind == .review || $0.kind == .merge }
        return onlyWork ? .review : .waiting
    }

    /// The bar of a chat's pending review; nil while the chat is at work, as the turn may
    /// replace the review.
    public func reviewBar(of id: String) -> ReviewBar? {
        guard chats[id]?.state.isInFlight != true else { return nil }
        return ReviewBar.pending(session: id, in: approvals.pending)
    }

    /// What needs the user, for the project's tab and the Dock badge (every project's
    /// without a repo): waiting approvals, pull requests whose checks failed and chats
    /// that look stuck, as on the iPhone. A pixie's pending approvals count in the Dock
    /// badge, but no project's count; its chat is not a project chat, so it adds no failed
    /// checks or stuck flags (D072).
    public func attention(of repo: String? = nil) -> Int {
        waitingApprovals(in: repo).count + checksFailed(in: repo).count + stuck(in: repo).count
    }

    public func status(of repo: String) -> ProjectStatus {
        ProjectStatus(
            attention: attention(of: repo), tone: attentionTone(of: repo),
            running: sessions.values.contains {
                $0.pixieID == nil && $0.repo == repo
                    && ($0.state == .running || $0.state == .starting)
            })
    }

    private func listed(in repo: String?) -> [Session] {
        repo.map(sessions(in:)) ?? sessions.values.filter { $0.pixieID == nil }
    }

    // MARK: Actions

    @discardableResult
    public func create(_ request: CreateSessionRequest) async throws -> Session {
        try await fetch { try await self.api.createSession(request) }
    }

    /// Reads one session, such as a pixie's chat, which no list carries.
    public func fetch(_ id: String) async throws {
        store(try await api.session(id))
    }

    /// A session the app got from another call, such as an adopted Claude Code chat.
    public func insert(_ session: Session) {
        store(session)
    }

    /// Sends a message; while a turn runs the daemon queues it, and the queued message
    /// comes back.
    @discardableResult
    public func send(_ id: String, text: String, attachmentIDs: [String] = []) async throws
        -> QueuedMessage?
    {
        try await sendFetched {
            try await self.api.sendMessage(id, text: text, attachmentIDs: attachmentIDs)
        }
    }

    /// A chat forks from one of its messages while no turn runs, as it rewinds (B59).
    public static func canFork(_ session: Session?) -> Bool {
        RewindFlow.isAvailable(for: session)
    }

    /// Starts a new chat continuing the conversation as it was before the message; the
    /// new chat is listed at once, and the message comes back for its composer.
    public func fork(_ id: String, message: Int) async throws -> ForkedChat {
        let fork = try await api.fork(id, message: message)
        store(fork.session)
        return fork
    }

    /// Asks Claude Code to compact the chat's context; queued while a turn runs.
    @discardableResult
    public func compact(_ id: String) async throws -> QueuedMessage? {
        try await send(id, text: "/compact")
    }

    /// Has the daemon send the failing checks, with their logs' tails, into the chat for
    /// the agent to fix (IMP-08); the daemon reads them with its own GitHub login, which
    /// agents lack. Nothing is sent while no check failed; whether it was.
    @discardableResult
    public func sendChecksFailure(_ id: String) async throws -> Bool {
        guard let names = chats[id]?.pr?.failingChecks, !names.isEmpty else { return false }
        try await api.ciFeedback(id)
        return true
    }

    /// Whether new review comments on the chat's pull request go to the agent as they
    /// arrive, rather than waiting in Needs you (B101).
    public func setReviewAutoSend(_ id: String, _ on: Bool) async throws {
        try await fetch { try await self.api.setReviewAutoSend(id, on) }
    }

    /// Merge when checks pass, on or off (B149).
    public func setAutoMerge(_ id: String, _ on: Bool) async throws {
        try await fetch { try await self.api.setAutoMerge(id, enabled: on) }
    }

    /// Moves a stacked chat's branch onto its new base, and pushes it for an open pull
    /// request (B149).
    public func restack(_ id: String) async throws {
        restacking.insert(id)
        defer { restacking.remove(id) }
        try await fetch { try await self.api.restack(id) }
    }

    public func writeReviewGuide(_ id: String) async throws {
        guideBusy.insert(id)
        defer { guideBusy.remove(id) }
        try await fetch { try await self.api.writeReviewGuide(id) }
    }

    public func postReviewGuide(_ id: String) async throws {
        guideBusy.insert(id)
        defer { guideBusy.remove(id) }
        try await fetch { try await self.api.postReviewGuide(id) }
    }

    /// Reads the pull request from GitHub now.
    public func refreshPR(_ id: String) async throws {
        refreshingPR.insert(id)
        defer { refreshingPR.remove(id) }
        try await fetch { try await self.api.refreshPR(id) }
    }

    /// Resume now on a chat paused at the usage limit: it goes on at once, with its queued
    /// messages or else Nest's continue message (B78).
    public func resumeAfterLimit(_ id: String) async throws {
        resumingLimit.insert(id)
        defer { resumingLimit.remove(id) }
        try await fetch { try await self.api.resumeLimit(id) }
    }

    public func setAutopilot(_ id: String, _ request: SetAutopilotRequest) async throws {
        settingAutopilot.insert(id)
        defer { settingAutopilot.remove(id) }
        try await fetch { try await self.api.setAutopilot(id, request) }
    }

    /// Stop on the preview (B150): the chat lets go, asks again next time, and its turn
    /// stops.
    public func stopComputer(_ id: String) async throws {
        settingComputer.insert(id)
        defer { settingComputer.remove(id) }
        try await fetch { try await self.api.stopComputer(id) }
    }

    /// Send a nudge: stops the stuck turn and sends a message asking for another
    /// approach; nothing is sent once the chat no longer looks stuck.
    @discardableResult
    public func nudge(_ id: String) async throws -> QueuedMessage? {
        guard let flag = chats[id]?.stuck else { return nil }
        return try await sendFetched {
            try await self.api.sendMessage(id, text: flag.nudge, attachmentIDs: [], interrupt: true)
        }
    }

    /// Approves a review (`ApprovalsStore.publish`). A refusal (409) means the chat
    /// changed since it was shown, so the chat and its diff are read again before the
    /// error is passed on: the moved branch or the changed files then show, and Approve
    /// waits for them.
    @discardableResult
    public func publish(_ approval: Approval, _ form: PublishForm) async throws -> Session {
        do {
            return try await fetch { try await self.approvals.publish(approval, form) }
        } catch let error as APIError where error.isConflict {
            _ = try? await fetch { try await self.api.session(approval.sessionID) }
            _ = try? await approvals.loadDiff(for: approval)
            throw error
        }
    }

    public func interrupt(_ id: String) async throws {
        try await api.interrupt(id)
    }

    public func setPinned(_ id: String, _ pinned: Bool) async throws {
        try await update(id, UpdateSessionRequest(pinned: pinned))
    }

    public func rename(_ id: String, to title: String) async throws {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, trimmed != chats[id]?.title else { return }
        try await update(id, UpdateSessionRequest(title: trimmed))
    }

    public func archive(_ id: String) async throws {
        try await update(id, UpdateSessionRequest(archived: true))
    }

    public func unarchive(_ id: String) async throws {
        try await update(id, UpdateSessionRequest(archived: false))
    }

    /// With an effort when the new model needs a different one (`AgentsStore.effort`).
    public func setModel(_ id: String, _ model: String, effort: Effort? = nil) async throws {
        try await update(id, UpdateSessionRequest(model: model, effort: effort))
    }

    /// The engine takes effort when a run opens, so it applies from the chat's next message.
    public func setEffort(_ id: String, _ effort: Effort) async throws {
        try await update(id, UpdateSessionRequest(effort: effort))
    }

    public func setPermissionMode(_ id: String, _ mode: PermissionMode) async throws {
        try await update(id, UpdateSessionRequest(permissionMode: mode))
    }

    /// Applies when the agent run next opens. A pixie's own chat changes through its pixie.
    public func setCompactAt(_ id: String, _ compactAt: CompactAt) async throws {
        try await update(id, UpdateSessionRequest(compactAt: compactAt))
    }

    public func setSandbox(_ id: String, _ on: Bool) async throws {
        try await update(id, UpdateSessionRequest(sandbox: on))
    }

    /// Deletes the session for good, with its worktree and history; its branch stays.
    public func delete(_ id: String) async throws {
        try await api.deleteSession(id)
        set(nil, for: id)
    }

    public func openInClaudeCode(_ id: String) async throws -> ClaudeCodeLaunch {
        try await api.openInClaudeCode(id)
    }

    // MARK: Events

    public func apply(_ event: Event) {
        live.record(event)
        switch event.body {
        case .sessionCreated(let session), .sessionUpdated(let session):
            store(session)
        case .sessionState(let state, let error, _):
            guard let id = event.sessionID, var session = chats[id] else { return }
            session.state = state
            session.lastError = error ?? session.lastError
            session.updatedAt = max(session.updatedAt, event.ts)
            store(session)
        case .prOpened(let url):
            guard let id = event.sessionID else { return }
            chats[id]?.prURL = url
        case .context(let context):
            guard let id = event.sessionID else { return }
            chats[id]?.context = context
        case .pullRequest(let pr):
            guard let id = event.sessionID else { return }
            chats[id]?.pr = pr
        case .prReview(let review):
            guard let id = event.sessionID else { return }
            chats[id]?.review = review
        case .stuck(let flag):
            guard let id = event.sessionID else { return }
            chats[id]?.stuck = flag
        case .unstuck:
            guard let id = event.sessionID else { return }
            chats[id]?.stuck = nil
        case .workspace(let workspace):
            guard let id = event.sessionID, var session = chats[id] else { return }
            if let mode = workspace.mode {
                session.mode = mode
                session.worktreePath = workspace.worktreePath
                session.earlierWorktrees = workspace.earlierWorktrees
            } else {
                session.worktreePath = workspace.path
            }
            session.cwd = workspace.path
            session.branch = workspace.branch
            session.baseRef = workspace.baseRef
            store(session)
        case .sessionDeleted(let id):
            set(nil, for: id)
        default:
            break
        }
    }

    private func update(_ id: String, _ request: UpdateSessionRequest) async throws {
        try await fetch { try await self.api.updateSession(id, request) }
    }

    /// Stores the session a call answers with, then the live events that arrived while it
    /// ran: the answer may be older than they are. The session as it stands is returned.
    @discardableResult
    private func fetch(_ call: () async throws -> Session) async throws -> Session {
        let session = try await live.read(call, store: { store($0) }, replay: apply)
        return chats[session.id] ?? session
    }

    private func sendFetched(_ call: () async throws -> SentMessage) async throws
        -> QueuedMessage?
    {
        try await live.read(call, store: { store($0.session) }, replay: apply).queuedMessage
    }

    @discardableResult
    private func store(_ session: Session) -> Session {
        set(session, for: session.id)
        return session
    }

    private func set(_ session: Session?, for id: String) {
        unlisted.remove(id)
        let old = chats[id]
        chats[id] = session
        guard
            old?.startedBySession != session?.startedBySession
                || old?.isArchived != session?.isArchived
        else { return }
        for case let parent? in Set([old?.startedBySession, session?.startedBySession]) {
            let listed = Set(startedChats[parent] ?? []).union([id]).compactMap { chats[$0] }
            startedChats[parent] = SpawnedChats.children(of: parent, in: listed).map(\.id)
        }
    }
}
