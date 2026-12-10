import Foundation
import Testing

@testable import NestKit

/// The local models (B106) as the app keeps them: the list, its engine, today's tokens, the
/// first run, the weak warning each device dismisses, and the chats whose server is down.
@MainActor @Suite struct LocalModelsStoreTests {
    /// What a load asks for, side by side.
    static let reload = ["localModels", "localUsage", "setup"]

    let api = FakeAPI()

    static let ready = LocalModel(
        id: "lm_q", serverID: "s1", model: "qwen3-coder-30b", name: "qwen3-coder-30b",
        address: "localhost:1234", app: "LM Studio", context: 65_536)
    static let thinking = LocalModel(
        id: "lm_g", serverID: "s1", model: "gpt-oss-20b", name: "gpt-oss-20b",
        address: "localhost:1234", app: "LM Studio", context: 131_072, thinking: true)
    static let down = LocalModel(
        id: "lm_d", serverID: "s2", model: "devstral", name: "devstral-small-2",
        address: "localhost:11434", app: "Ollama", running: false)
    static let weak = LocalModel(
        id: "lm_w", serverID: "s1", model: "qwen3-4b", name: "qwen3-4b",
        address: "localhost:1234", app: "LM Studio", context: 32_768, tools: .weak)

    static let servers = [
        LocalModelServer(
            id: "s1", address: "localhost:1234", app: "LM Studio", added: 3, served: 14),
        LocalModelServer(
            id: "s2", address: "localhost:11434", app: "Ollama", running: false, added: 1),
        LocalModelServer(id: "s3", address: "10.0.0.5:8080", hasKey: true),
    ]

    init() {
        api.set {
            $0.localList = LocalModelList(
                models: [Self.ready, Self.thinking, Self.down, Self.weak],
                servers: Self.servers, engine: "claude")
            $0.localUsage = LocalUsage(todayTokens: 48_600)
        }
    }

    func loaded(_ preferences: MemoryStore? = nil) async -> LocalModelsStore {
        let store = LocalModelsStore(api: api, preferences: preferences)
        await store.load()
        return store
    }

    @Test func loadsTheModelsUsageAndSetup() async {
        let store = LocalModelsStore(api: api)
        #expect(!store.hasModels)
        #expect(!store.signInOptional)
        await store.load()
        #expect(store.models.map(\.id) == ["lm_q", "lm_g", "lm_d", "lm_w"])
        #expect(store.engine == "claude")
        #expect(store.hasModels)
        #expect(store.signInOptional)
        #expect(store.usage?.todayTokens == 48_600)
        #expect(store.setup == SetupState(firstRun: false, localOnly: false))
        #expect(!store.isFirstRun)
        #expect(api.calls.sorted() == Self.reload)
        #expect(store.model("local:lm_g") == Self.thinking)
        #expect(store.model("lm_g") == nil)
        #expect(store.model(nil) == nil)
    }

    /// A daemon without local models (before B106), or one call failing, keeps the rest.
    @Test func aFailedLoadKeepsWhatWasThere() async {
        let store = await loaded()
        api.fail("localModels")
        api.fail("setup")
        api.fail("localUsage")
        await store.load()
        #expect(store.models.count == 4)
        #expect(store.usage?.todayTokens == 48_600)
        api.set { $0.localUsage = LocalUsage(todayTokens: 9) }
        await store.loadUsage()
        #expect(store.usage?.todayTokens == 48_600)
    }

    /// Local only, or the first-run welcome, as the daemon says.
    @Test func localOnlyMakesSigningInOptional() async {
        api.set {
            $0.localList = LocalModelList(models: [], localOnly: true)
            $0.setup = SetupState(firstRun: true, localOnly: false)
        }
        let store = await loaded()
        #expect(store.localOnly)
        #expect(store.signInOptional)
        #expect(store.isFirstRun)
    }

    /// The menus look local models up as models: their name, and thinking only where they
    /// have it; never Auto.
    @Test func eachModelIsAModelInfo() async {
        let store = await loaded()
        let infos = store.infos
        #expect(infos.map(\.value) == ["local:lm_q", "local:lm_g", "local:lm_d", "local:lm_w"])
        #expect(infos[0].displayName == "qwen3-coder-30b")
        #expect(infos[0].description == "LM Studio · 64k context")
        #expect(infos[0].thinkingLevels.isEmpty)
        #expect(infos[1].thinkingLevels == [.low, .medium, .high])
        #expect(!infos[1].supportsAutoMode)
        #expect(infos[2].description == "Ollama is not running")
    }

    /// Each server lists its own models; one with none added still shows, and a model whose
    /// server the list does not name (an older daemon) is not lost.
    @Test func serversHoldTheirModels() async {
        let store = await loaded()
        #expect(store.servers.map(\.id) == ["s1", "s2", "s3"])
        #expect(store.models(of: Self.servers[0]).map(\.id) == ["lm_q", "lm_g", "lm_w"])
        #expect(store.models(of: Self.servers[2]).isEmpty)
        #expect(store.modelsWithoutServer.isEmpty)
        api.set { $0.localList.servers = [] }
        await store.load()
        #expect(store.modelsWithoutServer.count == 4)
    }

    /// Removing a model reads the list again; its server stays.
    @Test func removingTakesTheModelAway() async throws {
        let store = await loaded()
        try await store.remove("lm_w")
        #expect(store.models.map(\.id) == ["lm_q", "lm_g", "lm_d"])
        #expect(store.servers.map(\.id) == ["s1", "s2", "s3"])
        #expect(
            api.calls.suffix(4).first == "removeLocalModel lm_w"
                && api.calls.suffix(3).sorted() == Self.reload)
    }

    /// Refresh asks the daemon to read the server again, then reads the list, also when the
    /// server does not answer.
    @Test func refreshingAServerReadsTheListAgain() async throws {
        let store = await loaded()
        api.set { $0.localList.servers[0].served = 15 }
        try await store.refresh("s1")
        #expect(
            api.calls.suffix(4).first == "refreshLocalServer s1"
                && api.calls.suffix(3).sorted() == Self.reload)
        #expect(store.servers[0].served == 15)
        #expect(store.refreshing.isEmpty)
        let down = LocalServerDown(app: "Ollama", address: "localhost:11434", start: .ollama)
        api.fail(
            "refreshLocalServer", with: APIError.localServerDown("Ollama is not running", down))
        await #expect(throws: APIError.self) { try await store.refresh("s2") }
        #expect(api.calls.suffix(3).sorted() == Self.reload)
        #expect(store.refreshing.isEmpty)
    }

    /// A server goes with its models.
    @Test func removingAServerTakesItsModels() async throws {
        let store = await loaded()
        try await store.removeServer("s1")
        #expect(api.calls.contains("removeLocalServer s1"))
        #expect(store.servers.map(\.id) == ["s2", "s3"])
        #expect(store.models.map(\.id) == ["lm_d"])
        api.fail("removeLocalServer")
        await #expect(throws: APIError.self) { try await store.removeServer("s2") }
        #expect(store.servers.map(\.id) == ["s2", "s3"])
    }

    @Test func addingPutsTheModelsInTheList() async throws {
        let store = await loaded()
        let added = try await store.add(address: "localhost:8080", key: "k", models: ["m1"])
        #expect(added.map(\.id) == ["lm_m1"])
        #expect(store.models.last?.id == "lm_m1")
        #expect(api.calls.last == "addLocalModels localhost:8080 key=k m1")
        // Adding one already listed replaces it.
        _ = try await store.add(address: "localhost:8080", key: nil, models: ["m1"])
        #expect(store.models.filter { $0.id == "lm_m1" }.count == 1)
        #expect(store.models.last?.hasKey == false)
    }

    /// The engine shows at once and goes back when the daemon refuses it.
    @Test func theEngineChangesAndGoesBackOnFailure() async throws {
        let store = await loaded()
        try await store.setEngine("codex")
        #expect(store.engine == "codex")
        #expect(api.calls.last == "setLocalEngine codex")
        api.fail("setLocalEngine")
        await #expect(throws: APIError.self) { try await store.setEngine("claude") }
        #expect(store.engine == "codex")
    }

    /// Start runs the app's server; the list is read again for who answers now.
    @Test func startingAnAppReadsTheListAgain() async throws {
        let store = await loaded()
        try await store.start(.ollama)
        #expect(
            api.calls.suffix(4).first == "startLocalServer ollama"
                && api.calls.suffix(3).sorted() == Self.reload)
        #expect(store.starting.isEmpty)
        api.fail("startLocalServer", with: APIError.notFound("Ollama is not installed"))
        await #expect(throws: APIError.notFound("Ollama is not installed")) {
            try await store.start(.ollama)
        }
        #expect(store.starting.isEmpty)
    }

    @Test func finishingEndsTheFirstRun() async throws {
        api.set { $0.setup = SetupState(firstRun: true, localOnly: false) }
        let other = await loaded()
        try await other.finishSetup()
        #expect(!other.isFirstRun)
        #expect(api.calls.last == "finishSetup")
        // Before the setup was read, finishing still ends it.
        let fresh = LocalModelsStore(api: api)
        try await fresh.finishSetup()
        #expect(fresh.setup == SetupState(firstRun: false, localOnly: false))
    }

    /// The weak warning shows for a weak model until dismissed on this device, per model.
    @Test func theWeakWarningIsDismissedPerModelOnThisDevice() async {
        let preferences = MemoryStore()
        let store = await loaded(preferences)
        #expect(store.weakWarning(for: "local:lm_w") == Self.weak)
        #expect(store.weakWarning(for: "local:lm_q") == nil)
        #expect(store.weakWarning(for: "opus") == nil)
        store.dismissWarning("lm_w")
        #expect(store.weakWarning(for: "local:lm_w") == nil)
        #expect(preferences.values[LocalModelsStore.dismissedKey] == "lm_w")
        store.dismissWarning("lm_x")
        #expect(preferences.values[LocalModelsStore.dismissedKey] == "lm_w,lm_x")

        let again = await loaded(preferences)
        #expect(again.weakWarning(for: "local:lm_w") == nil)
        // Without a place to keep it, the dismissal lasts while the app runs.
        let memoryOnly = await loaded()
        memoryOnly.dismissWarning("lm_w")
        #expect(memoryOnly.weakWarning(for: "local:lm_w") == nil)
    }

    /// A refused send or a turn that ended on a down server shows the card; a new turn
    /// clears it.
    @Test func aChatRemembersItsDownServer() async {
        let store = await loaded()
        let down = LocalServerDown(app: "LM Studio", address: "localhost:1234", start: .lmstudio)
        store.markDown("c1", down)
        #expect(store.serverDown["c1"] == down)
        store.clearDown("c1")
        #expect(store.serverDown["c1"] == nil)

        store.apply(
            Fixture.event(
                EventType.sessionState,
                #"{"state": "failed", "error": "LM Studio is not running", "code": "local_server_down", "app": "LM Studio", "address": "localhost:1234", "start": "lmstudio"}"#,
                session: "c2"))
        #expect(store.serverDown["c2"] == down)
        store.apply(
            Fixture.event(
                EventType.sessionState, #"{"state": "failed", "error": "boom"}"#, session: "c2"))
        #expect(store.serverDown["c2"] == down)
        store.apply(
            Fixture.event(
                EventType.sessionState, #"{"state": "running", "error": null}"#, session: "c2"))
        #expect(store.serverDown["c2"] == nil)
        // An event without a chat changes nothing.
        store.apply(
            Fixture.event(
                EventType.sessionState, #"{"state": "failed", "code": "local_server_down"}"#,
                session: nil))
        #expect(store.serverDown.isEmpty)
    }

    @Test func eventsReadTheListAndTodaysTokensAgain() async {
        let store = await loaded()
        api.set {
            $0.localList.models = [Self.ready]
            $0.localUsage = LocalUsage(todayTokens: 50_000)
        }
        store.apply(Fixture.event(EventType.localModelsChanged, "{}", session: nil))
        await store.reload?.value
        #expect(store.models == [Self.ready])
        store.apply(
            Fixture.event(
                EventType.sessionResult,
                "{}"))
        await store.reload?.value
        #expect(store.usage?.todayTokens == 50_000)
        // Without local models a turn's end does not ask.
        api.set { $0.localList.models = [] }
        await store.load()
        let calls = api.calls.count
        store.apply(
            Fixture.event(
                EventType.sessionResult,
                "{}"))
        await store.reload?.value
        #expect(api.calls.count == calls)
        store.apply(Fixture.event(EventType.reposReordered, "{}", session: nil))
    }

    /// The top bar shows today's local tokens when no account is signed in.
    @Test func theChipShowsWhenNoAccountIsSignedIn() async {
        let store = await loaded()
        let signedOut = EngineAccount(
            id: "a", provider: "claude", title: "Claude", signedIn: false, active: true,
            first: true)
        var signedIn = signedOut
        signedIn.signedIn = true
        #expect(store.chip(accounts: [signedOut]) == "Local · 49k tokens today")
        #expect(store.chip(accounts: []) == "Local · 49k tokens today")
        #expect(store.chip(accounts: [signedOut, signedIn]) == nil)
        api.set { $0.localList.models = [] }
        await store.load()
        #expect(store.chip(accounts: [signedOut]) == nil)
        let fresh = LocalModelsStore(api: api)
        api.set { $0.localList = LocalModelList(models: [], localOnly: true) }
        await fresh.load()
        api.fail("localUsage")
        let noUsage = LocalModelsStore(api: api)
        await noUsage.load()
        #expect(noUsage.chip(accounts: []) == "Local · 0 tokens today")
    }
}

/// The Add local model sheet (B106, B174): Find on this Mac or an address checked, a search
/// with All and None, then Add. Nothing starts chosen.
@MainActor @Suite struct AddLocalFlowTests {
    let api = FakeAPI()

    static let good = FoundModel(
        address: "localhost:1234", app: "LM Studio", model: "q30", name: "qwen3-coder-30b",
        context: 65_536)
    static let other = FoundModel(
        address: "localhost:1234", app: "LM Studio", model: "gpt", name: "gpt-oss-20b")
    static let weak = FoundModel(
        address: "localhost:1234", app: "LM Studio", model: "q4", name: "qwen3-4b",
        tools: .weak)
    static let ollama = FoundModel(
        address: "localhost:11434", app: "Ollama", model: "llama", name: "llama3.2:3b",
        tools: .unknown)
    static let added = FoundModel(
        address: "localhost:1234", app: "LM Studio", model: "old-qwen", name: "old", added: true)
    static let embedding = OtherModel(
        address: "localhost:1234", model: "nomic-embed", name: "nomic-embed", kind: .embedding)
    static let saved = LocalModelServer(
        id: "s3", address: "10.0.0.5:8080", hasKey: true, added: 1, served: 3)

    init() {
        api.set {
            $0.localFind = LocalFind(
                running: [Self.good, Self.other, Self.weak, Self.ollama, Self.added],
                downloaded: [
                    DownloadedModel(
                        name: "d", source: "Ollama models folder", path: "/d", hint: "h",
                        start: .ollama)
                ],
                others: [Self.embedding], saved: [Self.saved], ports: [1234, 11434])
            $0.localList = LocalModelList(models: [], servers: [Self.saved])
        }
    }

    func flow(_ tab: AddLocalFlow.Tab = .find) -> AddLocalFlow {
        AddLocalFlow(store: LocalModelsStore(api: api), tab: tab)
    }

    /// Nothing starts chosen, whatever its tools: only an added one shows checked.
    @Test func nothingStartsChosen() async throws {
        let flow = flow()
        #expect(flow.choices.isEmpty)
        try await flow.find()
        #expect(flow.found?.downloaded.count == 1)
        #expect(!flow.finding)
        #expect(flow.choices.map(\.model) == ["q30", "gpt", "q4", "llama", "old-qwen"])
        #expect(flow.choices.filter(flow.isSelected).map(\.model) == ["old-qwen"])
        #expect(flow.addTitle == "Add models")
        #expect(!flow.canAdd)
        // An address checked starts with nothing chosen too.
        api.set {
            $0.localChecks["localhost:8080"] = LocalCheck(
                ok: true,
                server: LocalServerInfo(
                    address: "localhost:8080", app: nil, messages: true, responses: true,
                    chat: true),
                models: [FoundModel(address: "localhost:8080", model: "m", name: "m")])
        }
        let address = self.flow(.address)
        address.address = "localhost:8080"
        try await address.checkAddress()
        #expect(address.choices.count == 1)
        #expect(!address.canAdd)
    }

    /// All and None act on what the search shows and keep the rest as it was.
    @Test func allAndNoneActOnWhatTheSearchShows() async throws {
        let flow = flow()
        try await flow.find()
        #expect(flow.total == 6)
        #expect(flow.searchLabel == "Search 6 models")
        flow.toggle(Self.ollama)
        flow.query = " QWEN "
        #expect(flow.shown.map(\.model) == ["q30", "q4", "old-qwen"])
        #expect(flow.shownOthers.isEmpty)
        flow.chooseAll()
        #expect(flow.isSelected(Self.good))
        #expect(flow.isSelected(Self.weak))
        #expect(!flow.isSelected(Self.other))
        #expect(flow.isSelected(Self.ollama))
        #expect(flow.addTitle == "Add 3 models")
        flow.toggle(Self.weak)
        flow.query = "q30"
        flow.chooseNone()
        #expect(!flow.isSelected(Self.good))
        #expect(flow.addTitle == "Add 1 model")
        // A tab of its own starts the search again.
        flow.tab = .address
        #expect(flow.query.isEmpty)
    }

    /// An added model shows checked, cannot be unchosen, and is never sent again.
    @Test func anAddedModelIsNeverSentAgain() async throws {
        let flow = flow()
        try await flow.find()
        flow.toggle(Self.added)
        #expect(flow.isSelected(Self.added))
        #expect(!flow.canToggle(Self.added))
        flow.chooseAll()
        flow.chooseNone()
        #expect(flow.isSelected(Self.added))
        flow.chooseAll()
        try await flow.add()
        let sent = api.calls.filter { $0.hasPrefix("addLocalModels") }
        #expect(
            sent == [
                "addLocalModels localhost:1234 key=none q30,gpt,q4",
                "addLocalModels localhost:11434 key=none llama",
            ])
    }

    /// A model that cannot chat is listed and searched for, but never in the choices, so
    /// never sent.
    @Test func aModelThatCannotChatIsNeverChoosable() async throws {
        let flow = flow()
        try await flow.find()
        #expect(flow.others == [Self.embedding])
        #expect(!flow.choices.contains { $0.id == Self.embedding.id })
        flow.query = "nomic"
        #expect(flow.shown.isEmpty)
        #expect(flow.shownOthers == [Self.embedding])
        flow.chooseAll()
        #expect(!flow.canAdd)
        // Find with nothing running at all says so.
        api.set { $0.localFind = LocalFind(running: [], downloaded: [], ports: [1234]) }
        try await flow.find()
        #expect(flow.noneFound)
        api.set {
            $0.localFind = LocalFind(running: [], downloaded: [], others: [Self.embedding])
        }
        try await flow.find()
        #expect(!flow.noneFound)
    }

    @Test func aFailedFindStopsLooking() async {
        api.fail("findLocalModels")
        let flow = flow()
        await #expect(throws: APIError.self) { try await flow.find() }
        #expect(!flow.finding)
        #expect(flow.found == nil)
    }

    /// Add sends each server's chosen models, with no key from Find, then reads the list.
    @Test func addSendsEachServersModels() async throws {
        let flow = flow()
        try await flow.find()
        flow.toggle(Self.good)
        flow.toggle(Self.ollama)
        try await flow.add()
        #expect(
            api.calls.suffix(5).prefix(2) == [
                "addLocalModels localhost:1234 key=none q30",
                "addLocalModels localhost:11434 key=none llama",
            ])
        #expect(api.calls.suffix(3).sorted() == LocalModelsStoreTests.reload)
        #expect(!flow.adding)
    }

    /// Enter address: Check with the key, the server's chat models and others listed only
    /// when it answered, then Add with the key.
    @Test func anAddressIsCheckedThenAdded() async throws {
        let server = LocalServerInfo(
            address: "localhost:8080", app: nil, messages: false, responses: false, chat: true)
        let model = FoundModel(address: "localhost:8080", model: "m", name: "M", tools: .unknown)
        api.set {
            $0.localChecks["localhost:8080"] = LocalCheck(
                ok: true, server: server, models: [model], others: [Self.embedding])
        }
        let flow = flow(.address)
        #expect(flow.checkLine == nil)
        #expect(!flow.canCheck)
        flow.address = "  localhost:8080 "
        flow.key = "secret"
        #expect(flow.canCheck)
        try await flow.checkAddress()
        #expect(api.calls.last == "checkLocalServer localhost:8080 key=secret")
        #expect(flow.checkLine?.ok == true)
        #expect(flow.choices.map(\.model) == ["m"])
        #expect(flow.others == [Self.embedding])
        #expect(!flow.withServer)
        #expect(!flow.checking)
        flow.toggle(model)
        try await flow.add()
        #expect(api.calls.contains("addLocalModels localhost:8080 key=secret m"))
    }

    /// A failed check lists nothing, says why, and sends no key when none was typed.
    @Test func aFailedCheckSaysWhy() async throws {
        let flow = flow(.address)
        flow.address = "localhost:8081"
        try await flow.checkAddress()
        #expect(api.calls.last == "checkLocalServer localhost:8081 key=none")
        #expect(flow.choices.isEmpty)
        #expect(flow.others.isEmpty)
        #expect(flow.checkLine?.ok == false)
        #expect(flow.checkLine?.text.hasPrefix("Nothing answered at localhost:8081") == true)
        api.fail("checkLocalServer")
        await #expect(throws: APIError.self) { try await flow.checkAddress() }
        #expect(!flow.checking)
        // Switching tabs shows that tab's models.
        try await flow.find()
        flow.tab = .find
        #expect(flow.choices.count == 5)
    }

    /// A saved server's Show models checks its address with no key typed, so the daemon uses
    /// the saved one; the key field says a key is saved.
    @Test func aSavedServerIsCheckedWithItsOwnKey() async throws {
        let store = LocalModelsStore(api: api)
        await store.load()
        let flow = AddLocalFlow(store: store)
        try await flow.find()
        #expect(!flow.keySaved)
        flow.key = "typed"
        try await flow.showSaved(Self.saved)
        #expect(flow.tab == .address)
        #expect(flow.address == "10.0.0.5:8080")
        #expect(flow.key.isEmpty)
        #expect(api.calls.last == "checkLocalServer 10.0.0.5:8080 key=none")
        #expect(flow.keySaved)
        // Opened on a saved server, the sheet starts on Enter address with it filled.
        let opened = AddLocalFlow(store: store, address: "10.0.0.5:8080")
        #expect(opened.tab == .address)
        #expect(opened.address == "10.0.0.5:8080")
    }

    /// Start runs the app, then looks again.
    @Test func startLooksAgain() async throws {
        let flow = flow()
        try await flow.start(.ollama)
        #expect(api.calls.contains("startLocalServer ollama"))
        #expect(api.calls.last == "findLocalModels")
    }

    /// An add the daemon refuses keeps the sheet's choices.
    @Test func aFailedAddKeepsTheChoices() async throws {
        let flow = flow()
        try await flow.find()
        flow.toggle(Self.good)
        flow.toggle(Self.other)
        api.fail("addLocalModels")
        await #expect(throws: APIError.self) { try await flow.add() }
        #expect(!flow.adding)
        #expect(flow.addTitle == "Add 2 models")
    }
}

/// Local models in every model menu (B106): looked up on any engine, listed in their own
/// section, greyed while their server is down, the weak ones warned.
@MainActor @Suite struct LocalModelMenuTests {
    let api = FakeAPI()

    init() {
        api.set {
            $0.providers =
                Fixture.decode(ProviderList.self, json: ProviderDecodingTests.json).providers
            $0.providerModels = ["codex": ProviderDecodingTests.codexModels]
            $0.providerDefaults = ["codex": "gpt-5.5-codex"]
            $0.localList = LocalModelList(
                models: [
                    LocalModelsStoreTests.ready, LocalModelsStoreTests.thinking,
                    LocalModelsStoreTests.down, LocalModelsStoreTests.weak,
                ], engine: "codex")
        }
    }

    func loaded() async -> ProvidersStore {
        let store = ProvidersStore(api: api)
        await store.load()
        await store.local.load()
        return store
    }

    static let claude = ModelCatalog(
        models: [
            ModelInfo(
                value: "opus", displayName: "Opus 5.5", description: "Most capable",
                effortLevels: [.low, .medium, .high], supportsEffort: true, supportsAutoMode: true)
        ], defaultModel: "opus")

    /// Every engine's catalog knows the local models by their values, without listing them.
    @Test func everyCatalogLooksUpLocalModels() async {
        let store = await loaded()
        for engine in [nil, "claude", "codex"] {
            let catalog = store.catalog(for: engine, claude: Self.claude)
            #expect(catalog.label(for: "local:lm_q") == "qwen3-coder-30b")
            #expect(catalog.thinkingLevels(for: "local:lm_q").isEmpty)
            #expect(catalog.thinkingLevels(for: "local:lm_g") == [.low, .medium, .high])
            #expect(!catalog.models.contains { $0.value.hasPrefix("local:") })
        }
        #expect(
            store.modelTitle("local:lm_q", on: "codex", claude: Self.claude) == "qwen3-coder-30b")
        #expect(
            store.modelTitle("gpt-5.5-mini", on: "codex", claude: Self.claude)
                == "Codex · GPT-5.5 Mini")
    }

    /// A new chat's menu ends with the Local section on the local engine; a chat that
    /// exists keeps its own engine for it.
    @Test func theLocalSectionFollowsTheEngines() async {
        let store = await loaded()
        let sections = store.modelSections(claude: Self.claude, provider: nil, isDraft: true)
        // Codex is signed out, so it leaves; the local models still run on it.
        #expect(sections.map(\.id) == ["claude", "local"])
        let local = sections[1]
        #expect(local.title == "Local")
        #expect(local.detail == "On this Mac, free, no limits")
        #expect(local.local)
        #expect(local.provider == "codex")
        #expect(
            local.catalog.models.map(\.value) == [
                "local:lm_q", "local:lm_g", "local:lm_d", "local:lm_w",
            ])
        let entries = local.catalog.models
        #expect(!local.isDisabled(entries[0]))
        #expect(local.isDisabled(entries[2]))
        #expect(local.warns(entries[3]))
        #expect(!local.warns(entries[0]))
        #expect(!sections[0].isDisabled(entries[0]))
        // A local model is checked whatever engine the chat runs on.
        #expect(local.isSelected(entries[0], provider: nil, model: "local:lm_q"))
        #expect(local.isSelected(entries[0], provider: "codex", model: "local:lm_q"))
        // Opus is not checked while the chat is on a local model.
        let opus = sections[0].catalog.models[0]
        #expect(!sections[0].isSelected(opus, provider: nil, model: "local:lm_q"))

        let existing = store.modelSections(claude: Self.claude, provider: nil, isDraft: false)
        #expect(existing.map(\.id) == ["claude", "local"])
        #expect(existing[1].provider == "claude")
    }

    /// The list leaves out a stopped server's models, but for the one in use (B177.8.12).
    @Test func theListLeavesOutStoppedModels() async {
        let store = await loaded()
        let local = store.modelSections(claude: Self.claude, provider: nil, isDraft: true)[1]
        let running = ["local:lm_q", "local:lm_g", "local:lm_w"]

        let other = ModelListSection(local, provider: nil, model: "opus")
        #expect(other.entries.map(\.id) == running)

        let inUse = ModelListSection(local, provider: nil, model: "local:lm_d")
        #expect(inUse.entries.map(\.id).contains("local:lm_d"))
        #expect(inUse.entries.first(where: \.checked)?.note == "Ollama is not running")
    }

    /// With one engine listed, the Model section and the Local one.
    @Test func oneEngineAndLocalModels() async {
        api.set { $0.providers = [] }
        let store = await loaded()
        let sections = store.modelSections(claude: Self.claude, provider: nil, isDraft: true)
        #expect(sections.map(\.title) == ["Model", "Local"])
    }

    /// No local models, no Local section.
    @Test func noLocalModelsNoSection() async {
        api.set { $0.localList = LocalModelList(models: []) }
        let store = await loaded()
        #expect(
            store.modelSections(claude: Self.claude, provider: nil, isDraft: true).map(\.id)
                == ["claude"])
    }

    /// A local chat's header has its own words, so no engine label; and no sign-in nag
    /// once local models make signing in optional.
    @Test func localChatsNeedNoEngineLabelOrSignIn() async throws {
        let store = await loaded()
        var session = Fixture.session("s1")
        session.provider = "codex"
        session.model = "local:lm_q"
        #expect(store.label(for: session) == nil)
        #expect(store.localModel(in: session) == LocalModelsStoreTests.ready)
        session.model = "gpt-5.5-mini"
        #expect(store.label(for: session) == "Codex")
        #expect(store.localModel(in: session) == nil)
        #expect(store.localModel(in: nil) == nil)
        #expect(store.signInHint(for: "codex") == nil)
        api.set { $0.localList = LocalModelList(models: []) }
        await store.local.load()
        #expect(store.signInHint(for: "codex") == ProviderDecodingTests.hint)
    }

    /// A pixie's picker lists the local models too, greyed or warned as in the menu.
    @Test func thePixiePickerHasTheLocalModels() async {
        let store = await loaded()
        let pixie = Fixture.decode(Pixie.self, "pixie")
        let picker = PixieModelPicker(pixie: pixie, providers: store, claude: Self.claude)
        let local = picker.sections.last!
        #expect(local.title == "Local")
        #expect(
            local.entries.map(\.id) == ["local:lm_q", "local:lm_g", "local:lm_d", "local:lm_w"])
        #expect(local.entries[2].disabled)
        #expect(local.entries[3].warns)
        #expect(!local.entries[0].disabled)
        // The pixie runs on Claude; a local model runs on the local engine.
        #expect(
            local.entries[0].request == UpdatePixieRequest(provider: "codex", model: "local:lm_q"))
        var onLocal = pixie
        onLocal.model = "local:lm_q"
        let chosen = PixieModelPicker(pixie: onLocal, providers: store, claude: Self.claude)
        #expect(chosen.sections.last?.entries[0].checked == true)
        #expect(chosen.value == "qwen3-coder-30b")
    }
}

/// Signing in is optional once local models run chats (B106).
@Suite struct OptionalSignInTextTests {
    @Test func aSignedOutAccountIsOptional() {
        let account = EngineAccount(
            id: "a", provider: "claude", title: "Claude", signedIn: false, active: true,
            first: true)
        #expect(AccountText.state(account, optional: true) == "Not signed in, optional")
        #expect(AccountText.state(account) == "Signed out")
        var signedIn = account
        signedIn.signedIn = true
        #expect(AccountText.state(signedIn, optional: true) == "Signed in")
    }

    @Test func configurationDoesNotAskToSignIn() {
        #expect(
            ConfigurationText.footer(signInOptional: false)
                == "Other engines appear here once you sign in to them under Accounts.")
        #expect(ConfigurationText.footer(signInOptional: true) == nil)
    }
}
