import Foundation
import Observation

/// The local models (B106): the ones added and their saved servers (B174), the engine local
/// chats run on, today's tokens, whether this is a first run, the weak-at-tools warnings this
/// device dismissed, and the chats whose server did not answer.
@MainActor @Observable
public final class LocalModelsStore {
    /// Where the dismissed warnings are kept, as model ids joined by commas.
    public static let dismissedKey = "local.weakDismissed"

    public private(set) var models: [LocalModel] = []
    /// The saved servers, also those with none of their models added.
    public private(set) var servers: [LocalModelServer] = []
    /// "claude" or "codex".
    public private(set) var engine = ProviderInfo.claude
    public private(set) var localOnly = false
    public private(set) var usage: LocalUsage?
    /// Nil until read.
    public private(set) var setup: SetupState?
    /// Asked for once since this store began, whatever the answer: until then the window
    /// cannot tell whether the guide shows.
    public private(set) var setupAsked = false
    /// Chats whose server did not answer, by session id.
    public private(set) var serverDown: [String: LocalServerDown] = [:]
    /// Apps whose server is being started.
    public private(set) var starting: Set<LocalApp> = []
    /// Saved servers whose models are being read again, by id.
    public private(set) var refreshing: Set<String> = []
    /// The reload an event started last.
    public private(set) var reload: Task<Void, Never>?
    private var dismissed: Set<String>

    let api: any NestAPI
    let preferences: (any KeyValueStore)?

    public init(api: any NestAPI, preferences: (any KeyValueStore)? = nil) {
        self.api = api
        self.preferences = preferences
        dismissed = Set(
            (preferences?.string(forKey: Self.dismissedKey) ?? "").split(separator: ",")
                .map(String.init))
    }

    /// Reads the list, the setup and today's tokens; a part the daemon cannot answer keeps
    /// its last value.
    public func load() async {
        async let usage: Void = loadUsage()
        async let setup = readSetup()
        if let list = try? await api.localModels() {
            models = list.models
            servers = list.servers
            engine = list.engine
            localOnly = list.localOnly
        }
        show(setup: await setup)
        await usage
    }

    /// Whether this is a first run, as the daemon says now; nil without an answer.
    func readSetup() async -> SetupState? {
        try? await api.setup()
    }

    /// The daemon was asked; no answer keeps the last one.
    func show(setup: SetupState?) {
        if let setup, self.setup != setup {
            self.setup = setup
        }
        if !setupAsked {
            setupAsked = true
        }
    }

    public func loadUsage() async {
        if let usage = try? await api.localUsage() {
            self.usage = usage
        }
    }

    public var hasModels: Bool { !models.isEmpty }

    /// Chats run without an engine sign-in: local models exist or the user chose them only
    /// before B174.
    public var signInOptional: Bool { localOnly || hasModels }

    public var isFirstRun: Bool { setup?.firstRun == true }

    /// Whether this is a first run, nil until the daemon was asked. One that does not answer
    /// counts as no first run, so the window does not wait for ever.
    public var firstRun: Bool? { setupAsked ? isFirstRun : nil }

    /// The local model a chat's model value names.
    public func model(_ value: String?) -> LocalModel? {
        guard let value, LocalModel.isLocal(value) else { return nil }
        let id = value.dropFirst(LocalModel.prefix.count)
        return models.first { $0.id == id }
    }

    /// The models as the menus list them; thinking where the model has it, never Auto.
    public var infos: [ModelInfo] {
        models.map { model in
            ModelInfo(
                value: model.value, displayName: model.name,
                description: LocalModelText.menuDetail(model),
                effortLevels: model.thinking ? [.low, .medium, .high] : [],
                supportsEffort: model.thinking)
        }
    }

    /// Adds the server's models; answers them, and they replace any listed with their id.
    @discardableResult
    public func add(address: String, key: String?, models ids: [String]) async throws
        -> [LocalModel]
    {
        let added = try await api.addLocalModels(address: address, key: key, models: ids)
        let addedIDs = Set(added.map(\.id))
        models = models.filter { !addedIDs.contains($0.id) } + added
        return added
    }

    /// The model's server stays, with one model fewer added.
    public func remove(_ id: String) async throws {
        try await api.removeLocalModel(id)
        models.removeAll { $0.id == id }
        await load()
    }

    /// The server's models under it.
    public func models(of server: LocalModelServer) -> [LocalModel] {
        models.filter { $0.serverID == server.id }
    }

    /// Models whose server the list does not name, as from a daemon before B174.
    public var modelsWithoutServer: [LocalModel] {
        models.filter { model in !servers.contains { $0.id == model.serverID } }
    }

    /// Reads the server's models again; the list is read after it either way.
    public func refresh(_ server: String) async throws {
        refreshing.insert(server)
        defer { refreshing.remove(server) }
        do {
            _ = try await api.refreshLocalServer(server)
        } catch {
            await load()
            throw error
        }
        await load()
    }

    /// The server goes with its models and its key.
    public func removeServer(_ id: String) async throws {
        try await api.removeLocalServer(id)
        servers.removeAll { $0.id == id }
        models.removeAll { $0.serverID == id }
        await load()
    }

    /// Shows the engine at once and goes back when the daemon refuses it.
    public func setEngine(_ engine: String) async throws {
        let previous = self.engine
        self.engine = engine
        do {
            try await api.setLocalEngine(engine)
        } catch {
            self.engine = previous
            throw error
        }
    }

    /// Starts the app's server, then reads who answers now.
    public func start(_ app: LocalApp) async throws {
        starting.insert(app)
        defer { starting.remove(app) }
        try await api.startLocalServer(app)
        await load()
    }

    public func finishSetup() async throws {
        try await api.finishSetup()
        setup = SetupState(firstRun: false, localOnly: setup?.localOnly ?? false)
    }

    // MARK: Weak at tools

    /// The chat's model when it is weak at tools and its warning was not dismissed here.
    public func weakWarning(for value: String?) -> LocalModel? {
        guard let model = model(value), model.isWeak, !dismissed.contains(model.id) else {
            return nil
        }
        return model
    }

    /// Don't show again, for this model on this device.
    public func dismissWarning(_ id: String) {
        dismissed.insert(id)
        preferences?.set(dismissed.sorted().joined(separator: ","), forKey: Self.dismissedKey)
    }

    // MARK: Server down

    public func markDown(_ chat: String, _ down: LocalServerDown) {
        serverDown[chat] = down
    }

    public func clearDown(_ chat: String) {
        serverDown[chat] = nil
    }

    // MARK: Events

    /// The list changed; a turn ended (today's tokens grew); a turn ended on a down server,
    /// or a new one started.
    public func apply(_ event: Event) {
        switch event.body {
        case .localModelsChanged:
            reload = Task { await load() }
        case .sessionState(let state, _, let down):
            guard let chat = event.sessionID else { return }
            if let down {
                markDown(chat, down)
            } else if state == .running || state == .starting {
                clearDown(chat)
            }
        default:
            if event.type == EventType.sessionResult, hasModels {
                reload = Task { await loadUsage() }
            }
        }
    }

    // MARK: Top bar

    /// "Local · 49k tokens today" while no account is signed in to show limits for.
    public func chip(accounts: [EngineAccount]) -> String? {
        guard signInOptional, !accounts.contains(where: { $0.signedIn == true }) else {
            return nil
        }
        return LocalModelText.chip(tokens: usage?.todayTokens ?? 0)
    }
}
