import Foundation

/// Feeds the daemon's live events into the stores, and reloads them on each connect so
/// nothing missed while disconnected is lost.
@MainActor
public final class LiveSync {
    let source: any EventSource
    /// Waits out the window events are gathered in; tests hold it.
    var sleeper: any Sleeper = TaskSleeper()
    let app: AppStore
    let sessions: SessionsStore
    let approvals: ApprovalsStore
    let activity: ActivityStore
    let usage: UsageStore
    let connectors: ConnectorsStore
    let claudeChats: ClaudeChatsStore
    let agents: AgentsStore
    let providers: ProvidersStore
    let pixies: PixiesStore
    let reports: PixieReportsStore
    let habits: HabitsStore
    let chatPixies: ChatPixiesStore
    let accounts: AccountsStore
    let extensions: ExtensionsStore
    let configuration: ConfigurationStore
    let branchMaps: BranchMapStore
    let runs: RunStore
    let updates: UpdatesStore
    let releaseNotes: ReleaseNotesStore
    /// The island around the notch (B114), set by the app model.
    var island: IslandStore?
    /// Settings > Performance (B115), set by the app model.
    var performance: PerformanceStore?
    /// Computer use (B150), set by the app model.
    var computer: ComputerStore?
    var sideChats: SideChatStore?
    /// Called for each `usage.warning` event, for a notification (B81).
    public var onUsageWarning: ((UsageWarning) -> Void)?
    let artifacts: ArtifactsStore
    /// Called for each `notify` event, for notification delivery.
    public var onNotice: ((Notice) -> Void)?
    /// Called after each connect has reloaded the stores.
    public var onConnected: (() -> Void)?
    /// The reload of the engines and agent defaults an account change started.
    public private(set) var engineReload: Task<Void, Never>?
    /// The loads under way of the stores that keep no log of live events, with the events
    /// that came meanwhile.
    private var holds: [HeldStore: Hold] = [:]
    /// The loads the latest connect started.
    private var loading: Task<Void, Never>?

    public init(
        source: any EventSource, app: AppStore, sessions: SessionsStore, approvals: ApprovalsStore,
        activity: ActivityStore, usage: UsageStore,
        connectors: ConnectorsStore, claudeChats: ClaudeChatsStore, agents: AgentsStore,
        providers: ProvidersStore, pixies: PixiesStore, reports: PixieReportsStore,
        habits: HabitsStore,
        chatPixies: ChatPixiesStore, accounts: AccountsStore, extensions: ExtensionsStore,
        configuration: ConfigurationStore, artifacts: ArtifactsStore, branchMaps: BranchMapStore,
        runs: RunStore, updates: UpdatesStore, releaseNotes: ReleaseNotesStore
    ) {
        self.source = source
        self.app = app
        self.sessions = sessions
        self.approvals = approvals
        self.activity = activity
        self.usage = usage
        self.connectors = connectors
        self.claudeChats = claudeChats
        self.agents = agents
        self.providers = providers
        self.pixies = pixies
        self.reports = reports
        self.habits = habits
        self.chatPixies = chatPixies
        self.accounts = accounts
        self.extensions = extensions
        self.configuration = configuration
        self.artifacts = artifacts
        self.branchMaps = branchMaps
        self.runs = runs
        self.updates = updates
        self.releaseNotes = releaseNotes
    }

    /// Runs until the task is cancelled or the daemon refuses the connection. A cancelled
    /// run, replaced by a new connect, says nothing more about the connection: ending after
    /// the new one connected, it marked the window as not connected (B130).
    ///
    /// What the window paints first is asked for while the socket still opens, and read again
    /// once it is open, as no event tells what changed in between. Events are followed from
    /// then on, whatever still loads.
    public func run() async {
        app.connection = .connecting
        follow(false)
        var loads = Task { _ = await loadFirst(connected: false) }
        defer {
            if Task.isCancelled {
                loads.cancel()
            }
        }
        let ended: ConnectionState
        do {
            for try await update in source.batches(sleeper: sleeper) {
                guard !Task.isCancelled else { return }
                switch update {
                case .connected:
                    follow(true)
                    app.connection = .connected
                    computer?.reset()
                    loads = Task { [previous = loads] in
                        await previous.value
                        guard !Task.isCancelled else { return }
                        await load(connected: true)
                        if !Task.isCancelled {
                            onConnected?()
                        }
                    }
                    loading = loads
                case .reconnecting(let attempt, let delay):
                    loads.cancel()
                    follow(false)
                    app.connection = .reconnecting(attempt: attempt, delay: delay)
                case .events(let events):
                    events.forEach(route)
                }
            }
            ended = .disconnected
        } catch {
            loads.cancel()
            ended =
                switch error {
                case EventStreamError.unauthorized: .unauthorized
                case EventStreamError.forbiddenOrigin: .forbiddenOrigin
                default: .disconnected
                }
        }
        if !Task.isCancelled {
            follow(false)
            app.connection = ended
            await loads.value
        }
    }

    /// Tells the stores that read a chat once whether events keep what they read current.
    private func follow(_ live: Bool) {
        activity.reads.follow(live)
        runs.reads.follow(live)
        sideChats?.reads.follow(live)
    }

    /// Reloads every store that loads with the app: first what the window paints from, then
    /// all the rest side by side.
    public func refresh() async {
        await load(connected: false)
    }

    private func load(connected: Bool) async {
        var errors = await loadFirst(connected: true)
        guard !Task.isCancelled else { return }
        report(errors)
        errors += await loadRest(connected: connected)
        guard !Task.isCancelled else { return }
        report(errors)
    }

    private func report(_ errors: [any Error]) {
        app.syncError = errors.first.map {
            $0 as? APIError ?? .transport(String(describing: $0))
        }
    }

    /// The projects, the open chats, what waits for the user and whether this is a first run.
    /// That answer shows the window, so it is stored last: the window then comes up with its
    /// chats. Before the socket is `connected`, a failure says nothing, as the connect loads
    /// all of it again.
    private func loadFirst(connected: Bool) async -> [any Error] {
        async let setup = providers.local.readSetup()
        let errors = await inParallel([
            { try await self.app.loadRepos() },
            { try await self.approvals.load() },
            { try await self.sessions.loadOpen() },
        ])
        let answer = await setup
        if connected || (errors.isEmpty && answer != nil && !Task.isCancelled) {
            providers.local.show(setup: answer)
        }
        return errors
    }

    /// Everything no first paint waits for. The parts after the artifacts never fail the sync.
    private func loadRest(connected: Bool) async -> [any Error] {
        await inParallel([
            { try await self.sessions.loadArchived() },
            { try await self.holding(.connectors) { try await self.connectors.load() } },
            { try await self.usage.loadPeriod() },
            { try await self.holding(.claudeChats) { try await self.claudeChats.load() } },
            { try await self.loadPixies() },
            { try await self.holding(.reports) { try await self.reports.load() } },
            { try await self.holding(.artifacts) { try await self.artifacts.reload() } },
            { await self.agents.load() },
            { await self.providers.load() },
            { await self.holding(.localModels) { await self.providers.local.load() } },
            { try? await self.holding(.accounts) { try await self.accounts.load() } },
            { await self.holding(.branchMaps) { await self.branchMaps.reload() } },
            { await self.holding(.runs) { await self.runs.reload() } },
            { try? await self.app.loadEditors() },
            { await self.holding(.sideChats) { await self.sideChats?.reconnected() } },
            { try? await self.computer?.loadSettings() },
            {
                guard connected else { return }
                await self.holding(.updates) { await self.updates.connected() }
            },
            {
                guard connected else { return }
                await self.releaseNotes.load()
            },
        ])
    }

    /// The pixies, and then the island, which shows their habits and their chats' agents.
    private func loadPixies() async throws {
        async let groups: Void = chatPixies.load()
        let failure = await inParallel([
            { try await self.holding(.pixies) { try await self.pixies.load() } }
        ]).first
        await groups
        await island?.refresh()
        if let failure {
            throw failure
        }
    }

    /// Runs the loads side by side; their errors, in the order of the loads.
    private func inParallel(_ loads: [@MainActor () async throws -> Void]) async -> [any Error] {
        await withTaskGroup(of: (Int, any Error)?.self) { group in
            for (index, load) in loads.enumerated() {
                group.addTask {
                    do {
                        try await load()
                        return nil
                    } catch {
                        return (index, error)
                    }
                }
            }
            var errors: [(Int, any Error)] = []
            for await case let error? in group {
                errors.append(error)
            }
            return errors.sorted { $0.0 < $1.0 }.map(\.1)
        }
    }

    /// The stores whose answer replaces what they have: an event that comes while they load
    /// waits and applies on top of the answer, which may be from before it. The other stores
    /// keep their own log (`LiveEventLog`).
    private enum HeldStore: Hashable {
        case connectors, claudeChats, pixies, reports, artifacts, localModels, accounts
        case branchMaps, runs, sideChats, updates
    }

    private struct Hold {
        var loads = 0
        var events: [Event] = []
    }

    private func holding(
        _ store: HeldStore, _ load: () async throws -> Void
    ) async rethrows {
        holds[store, default: Hold()].loads += 1
        defer {
            holds[store]?.loads -= 1
            if holds[store]?.loads == 0 {
                holds.removeValue(forKey: store)?.events.forEach { apply($0, to: store) }
            }
        }
        try await load()
    }

    /// Applies the event to the store, or keeps it until the store has loaded.
    private func deliver(_ event: Event, to store: HeldStore) {
        if holds[store] != nil {
            holds[store]?.events.append(event)
        } else {
            apply(event, to: store)
        }
    }

    private func apply(_ event: Event, to store: HeldStore) {
        switch store {
        case .connectors: connectors.apply(event)
        case .claudeChats: claudeChats.apply(event)
        case .pixies: pixies.apply(event)
        case .reports: reports.apply(event)
        case .artifacts: artifacts.apply(event)
        case .localModels: providers.local.apply(event)
        case .accounts: accounts.apply(event)
        case .branchMaps: branchMaps.apply(event)
        case .runs: runs.apply(event)
        case .sideChats: sideChats?.apply(event)
        case .updates: updates.apply(event)
        }
    }

    /// The engines' logins and models, and the defaults the daemon may now resolve.
    private func reloadEngines() {
        // After a connect's own loads, whose older answers would replace these.
        engineReload = Task { [loading] in
            await loading?.value
            async let engines: Void = providers.load()
            async let defaults: Void = agents.load()
            _ = await (engines, defaults)
        }
    }

    public func route(_ event: Event) {
        sessions.apply(event)
        approvals.apply(event)
        activity.apply(event)
        usage.apply(event)
        deliver(event, to: .connectors)
        deliver(event, to: .claudeChats)
        deliver(event, to: .pixies)
        deliver(event, to: .reports)
        habits.apply(event)
        chatPixies.apply(event)
        deliver(event, to: .accounts)
        deliver(event, to: .localModels)
        extensions.apply(event)
        configuration.apply(event)
        deliver(event, to: .artifacts)
        deliver(event, to: .branchMaps)
        deliver(event, to: .runs)
        deliver(event, to: .updates)
        island?.apply(event)
        performance?.apply(event)
        computer?.apply(event)
        deliver(event, to: .sideChats)
        switch event.body {
        case .usageWarning(let warning):
            onUsageWarning?(warning)
        case .sessionDeleted(let id):
            app.forgetChat(id)
        case .notify(let notice):
            onNotice?(notice)
        case .reposChanged, .branchesChanged:
            // A branch change may be the project folder's own, which its label shows.
            app.reloadRepos()
        case .codexAccount, .engineState:
            // Signed in or out, or installed: the engines' lists and the defaults may
            // change (B94, B107).
            reloadEngines()
        case .accountsChanged(let accounts):
            // An engine Nest checks itself signed in or out, such as from Terminal (B107).
            if providers.signInChanged(accounts) {
                reloadEngines()
            }
        case .result:
            // A turn in a plain folder may have run git init; the repo update event, when
            // the daemon sends one, makes this redundant but harmless.
            if let id = event.sessionID, let repo = sessions.session(id)?.repo,
                app.repo(repo)?.git == false
            {
                app.reloadRepos()
            }
        default:
            break
        }
    }
}

/// Every store of the Mac app, wired to one daemon.
@MainActor
public final class AppModel {
    public let api: any NestAPI
    public let app: AppStore
    public let sessions: SessionsStore
    public let approvals: ApprovalsStore
    public let activity: ActivityStore
    public let usage: UsageStore
    public let connectors: ConnectorsStore
    public let claudeChats: ClaudeChatsStore
    public let completions: CompletionStore
    /// `!` commands run since each chat's last message (B59).
    public let bash: BashStore
    /// Tool result images, read once each.
    public let images: AttachmentImages
    public let settings: SettingsStore
    public let devices: DevicesStore
    public let visibility: VisibilityReporter
    public let search: MessageSearch
    public let stuck: StuckSettingsStore
    public let agents: AgentsStore
    /// The engines chats run on, and their models apart from Claude's (B91).
    public let providers: ProvidersStore
    /// The local models (B106), which the engines' menus offer too.
    public let local: LocalModelsStore
    public let pixies: PixiesStore
    public let reports: PixieReportsStore
    public let habits: HabitsStore
    /// Each chat's pixies and the open work page (B46).
    public let chatPixies: ChatPixiesStore
    /// Settings (B81): storage, pixie defaults, accounts, extensions and the shortcuts.
    public let storage: StorageStore
    public let pixieSettings: PixieSettingsStore
    public let limitSettings: LimitSettingsStore
    public let worktreeSettings: WorktreeSettingsStore
    public let notificationRules: NotificationRulesStore
    /// The setup checks and the bug report (B130).
    public let setup: SetupChecksStore
    public let accounts: AccountsStore
    public let extensions: ExtensionsStore
    /// Settings > Configuration (B97).
    public let configuration: ConfigurationStore
    /// Settings > Features (B103).
    public let features: FeaturesStore
    /// Settings > Performance (B115).
    public let performance: PerformanceStore
    /// Computer use (B150).
    public let computer: ComputerStore
    /// Ephemeral side chats attached to any chat (B177.8).
    public let sideChats: SideChatStore
    public let terminalAgents: TerminalAgentsStore
    public let shortcuts: ShortcutsStore
    /// Artifacts the chats saved and the Artifacts view (B79).
    public let artifacts: ArtifactsStore
    /// The projects' branch maps (B96).
    public let branchMaps: BranchMapStore
    /// The projects' open GitHub issues (B101).
    public let issues: IssuesStore
    /// The chats' folders' runs (B108).
    public let runs: RunStore
    /// The engine updates (B121).
    public let updates: UpdatesStore
    /// Every version's release notes (B175).
    public let releaseNotes: ReleaseNotesStore
    /// The island around the notch (B114).
    public let island: IslandStore
    public let live: LiveSync
    /// Where `local()` got the device token, to ask again.
    var tokens: (store: any TokenStore, token: DeviceToken)?
    /// The daemon's address and this device's token, for a page the app hosts (D151); nil
    /// for a model without a real daemon, as in samples and snapshots.
    public var pageConnection: (baseURL: URL, token: String)? {
        guard let client = api as? APIClient, let tokens else { return nil }
        return (client.baseURL, tokens.token.current)
    }
    /// The live sync `connect()` started last.
    private var liveTask: Task<Void, Never>?

    /// The daemon this model talks to (B105).
    public let link: DaemonLink
    let now: @Sendable () -> Date

    /// `daemonPreferences` keeps what belongs to this daemon, its tabs and panes, apart
    /// from the app's own look and shortcuts in `preferences`.
    public init(
        api: any NestAPI, events: any EventSource,
        preferences: any KeyValueStore = UserDefaultsStore(),
        daemonPreferences: (any KeyValueStore)? = nil, calendar: Calendar = .current,
        now: @escaping @Sendable () -> Date = { Date() }, link: DaemonLink = DaemonLink()
    ) {
        self.api = api
        self.link = link
        self.now = now
        approvals = ApprovalsStore(api: api)
        settings = SettingsStore(store: preferences)
        app = AppStore(
            api: api, store: daemonPreferences ?? preferences
        ) { [settings] in settings.paneGrid }
        sessions = SessionsStore(api: api, approvals: approvals)
        activity = ActivityStore(api: api)
        usage = UsageStore(api: api, calendar: calendar, now: now)
        connectors = ConnectorsStore(api: api)
        claudeChats = ClaudeChatsStore(api: api, settings: settings)
        completions = CompletionStore(api: api)
        bash = BashStore(api: api)
        images = AttachmentImages(api: api)
        devices = DevicesStore(api: api, now: now, link: link)
        visibility = VisibilityReporter(api: api, now: now)
        search = MessageSearch(api: api)
        stuck = StuckSettingsStore(api: api)
        agents = AgentsStore(api: api)
        local = LocalModelsStore(api: api, preferences: preferences)
        providers = ProvidersStore(api: api, local: local)
        pixies = PixiesStore(api: api)
        reports = PixieReportsStore(api: api, now: now)
        habits = HabitsStore(api: api)
        chatPixies = ChatPixiesStore(api: api)
        storage = StorageStore(api: api)
        pixieSettings = PixieSettingsStore(api: api)
        limitSettings = LimitSettingsStore(api: api)
        worktreeSettings = WorktreeSettingsStore(api: api)
        notificationRules = NotificationRulesStore(api: api)
        setup = SetupChecksStore(api: api)
        accounts = AccountsStore(api: api)
        extensions = ExtensionsStore(api: api)
        configuration = ConfigurationStore(api: api)
        features = FeaturesStore(api: api, store: preferences)
        performance = PerformanceStore(api: api)
        computer = ComputerStore(api: api)
        sideChats = SideChatStore(api: api)
        terminalAgents = TerminalAgentsStore(api: api)
        shortcuts = ShortcutsStore(store: preferences)
        artifacts = ArtifactsStore(api: api)
        branchMaps = BranchMapStore(api: api, store: daemonPreferences ?? preferences)
        issues = IssuesStore(api: api, store: daemonPreferences ?? preferences)
        runs = RunStore(api: api)
        updates = UpdatesStore(api: api)
        releaseNotes = ReleaseNotesStore(api: api)
        live = LiveSync(
            source: events, app: app, sessions: sessions, approvals: approvals,
            activity: activity, usage: usage, connectors: connectors,
            claudeChats: claudeChats, agents: agents, providers: providers, pixies: pixies,
            reports: reports,
            habits: habits, chatPixies: chatPixies, accounts: accounts, extensions: extensions,
            configuration: configuration, artifacts: artifacts, branchMaps: branchMaps,
            runs: runs, updates: updates, releaseNotes: releaseNotes)
        island = IslandStore(
            api: api, store: preferences, sessions: sessions, approvals: approvals,
            activity: activity, chatPixies: chatPixies, pixies: pixies, now: now)
        live.island = island
        live.performance = performance
        live.computer = computer
        live.sideChats = sideChats
        // A restarted daemon has forgotten that this app is on screen.
        live.onConnected = { [weak self, visibility] in
            visibility.resend()
            Task { await self?.noteConnected() }
        }
    }

    public var isRemote: Bool { link.isRemote }
    /// The remote's machine name, or "This Mac".
    public var machineName: String { link.machineName }
    /// The remote's machine name, nil on This Mac: what a run's port chips say instead of
    /// opening localhost, which is the other machine's (B108).
    public var remoteMachine: String? { link.isRemote ? link.machineName : nil }

    /// A connect to a remote reads its machine name again; This Mac asks nothing.
    func noteConnected() async {
        guard link.isRemote else { return }
        let machine = try? await api.health().machine
        link.seen(machine: machine, at: now())
    }

    /// Restarts the daemon over its API, as the PWA does: a remote's, whose service this
    /// Mac cannot start, and This Mac's, so it stops cleanly.
    public func restartDaemon() async throws {
        try await api.restartService()
    }

    /// Whether a device token is in use; false while the daemon was not running to give one.
    public var hasDeviceToken: Bool { tokens.map { !$0.token.current.isEmpty } ?? true }

    /// Asks the daemon for the device token again when it refused the one in use or none
    /// was given yet (the daemon may have started since, or made a new token). True when
    /// the token changed. Models not built by `local()` keep theirs.
    @discardableResult
    public func rereadToken() async throws -> Bool {
        guard let tokens, app.connection == .unauthorized || !hasDeviceToken,
            let token = try await Self.read(tokens.store), token != tokens.token.current
        else { return false }
        tokens.token.replace(with: token)
        return true
    }

    /// Drops the current connection and connects again at once, asking the daemon for its
    /// token first when needed (`rereadToken()`). A failed request is returned, and the
    /// connection runs with the token it has.
    @discardableResult
    public func connect() async -> (any Error)? {
        var failure: (any Error)?
        do {
            try await rereadToken()
        } catch {
            failure = error
        }
        liveTask?.cancel()
        liveTask = Task { await runLive() }
        return failure
    }

    /// Stops the live sync and tells the daemon the app is no longer on screen, as when the
    /// window switches to another daemon.
    /// A cancelled run says nothing more about the connection (`LiveSync.run`), so closing
    /// says it is over itself.
    public func close() {
        liveTask?.cancel()
        liveTask = nil
        app.connection = .disconnected
        visibility.update(visible: false)
    }

    /// Runs the live sync. When the daemon refuses the token, it is asked for again once,
    /// and a different one connects at once: the daemon started after the app, or made a
    /// new token. Otherwise the refusal stays for the user's Retry.
    func runLive() async {
        await live.run()
        while app.connection == .unauthorized, !Task.isCancelled,
            (try? await rereadToken()) == true
        {
            await live.run()
        }
    }

    /// The socket read blocks, so it runs away from the main actor.
    @concurrent
    private static func read(_ tokens: any TokenStore) async throws -> String? {
        try tokens.deviceToken()
    }

    /// The model for the daemon on this Mac, with the device token the daemon gives over its
    /// socket. Without a running daemon the model starts without a token, so the app shows
    /// the daemon as unreachable (with the offer to start it), and asks again on connect.
    public static func local(
        tokens: any TokenStore = SocketTokenStore(), baseURL: URL = APIClient.defaultBaseURL
    ) async throws -> AppModel {
        let token = DeviceToken(try await read(tokens) ?? "")
        let model = AppModel(
            api: APIClient(token: token, baseURL: baseURL),
            events: EventStream(token: token, baseURL: baseURL))
        model.tokens = (tokens, token)
        return model
    }

    /// The model for a paired daemon on another machine, with the token from its Keychain
    /// item; without one it starts without a token, which the daemon refuses. Its tabs
    /// and panes are kept under its own prefix in the preferences.
    public static func remote(
        _ daemon: RemoteDaemon, tokens: any TokenStore,
        preferences: any KeyValueStore = UserDefaultsStore()
    ) async throws -> AppModel {
        let token = DeviceToken(try await read(tokens) ?? "")
        let model = AppModel(
            api: APIClient(token: token, baseURL: daemon.baseURL),
            events: EventStream(token: token, baseURL: daemon.baseURL), preferences: preferences,
            daemonPreferences: PrefixedStore(preferences, prefix: daemon.preferencesPrefix),
            link: DaemonLink(remote: daemon))
        model.tokens = (tokens, token)
        return model
    }
}
