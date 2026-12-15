import Foundation

/// How well a local model uses tools, as the daemon judges it from the server's word, its
/// size and its context (B106).
public enum LocalToolUse: String, UnknownSafeEnum {
    case good
    case weak
    /// The server says the model has no tool use.
    case noTools = "none"
    case unknown
}

/// An app that serves local models and that Nest can start (B106).
public enum LocalApp: String, Codable, Sendable, Hashable, CaseIterable {
    case lmstudio
    case ollama

    /// The app named by a server's label, such as "LM Studio".
    public init?(label: String?) {
        guard let app = Self.allCases.first(where: { $0.title == label }) else { return nil }
        self = app
    }

    /// The app's own name.
    public var title: String {
        switch self {
        case .lmstudio: "LM Studio"
        case .ollama: "Ollama"
        }
    }
}

/// A local model added like an account (B106): a model of a server on this Mac or the
/// network. Chats name it as `local:<id>`.
public struct LocalModel: Codable, Sendable, Hashable, Identifiable {
    public static let prefix = "local:"

    public var id: String
    public var serverID: String
    /// The server's own id for the model.
    public var model: String
    public var name: String
    /// As typed, such as "localhost:1234".
    public var address: String
    /// The serving app's label, such as "LM Studio"; nil when unknown.
    public var app: String?
    /// In tokens; nil when the server does not say.
    public var context: Int?
    public var tools: LocalToolUse
    /// One plain sentence on why it is weak at tools.
    public var weakReason: String?
    public var vision: Bool
    public var thinking: Bool
    /// The server answers now.
    public var running: Bool
    public var hasKey: Bool
    /// One sentence when the model needs more of this Mac's memory than is safe; nil when
    /// fine, and from daemons before it.
    public var memoryWarning: String?
    /// Whether its server has it loaded now; nil when the server does not say (B174).
    public var loaded: Bool?
    /// Its size on disk in bytes; nil when the server does not say (B177.8.9).
    public var size: Int?

    public init(
        id: String, serverID: String, model: String, name: String, address: String,
        app: String? = nil, context: Int? = nil, tools: LocalToolUse = .good,
        weakReason: String? = nil, vision: Bool = false, thinking: Bool = false,
        running: Bool = true, hasKey: Bool = false, memoryWarning: String? = nil,
        loaded: Bool? = nil, size: Int? = nil
    ) {
        self.id = id
        self.serverID = serverID
        self.model = model
        self.name = name
        self.address = address
        self.app = app
        self.context = context
        self.tools = tools
        self.weakReason = weakReason
        self.vision = vision
        self.thinking = thinking
        self.running = running
        self.hasKey = hasKey
        self.memoryWarning = memoryWarning
        self.loaded = loaded
        self.size = size
    }

    enum CodingKeys: String, CodingKey {
        case id, model, name, address, app, context, tools, vision, thinking, running, loaded, size
        case serverID = "server_id"
        case weakReason = "weak_reason"
        case hasKey = "has_key"
        case memoryWarning = "memory_warning"
    }

    /// What a chat's `model` holds for it.
    public var value: String { Self.prefix + id }

    /// The app Nest can start for its server, when it knows it.
    public var startApp: LocalApp? { LocalApp(label: app) }

    /// Weak at tools or without them: the chat warns until dismissed.
    public var isWeak: Bool { tools == .weak || tools == .noTools }

    /// Whether a chat's model value names a local model.
    public static func isLocal(_ value: String?) -> Bool {
        value?.hasPrefix(prefix) == true
    }
}

/// A saved server (B174): it stays until removed, also with none of its models added.
public struct LocalModelServer: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var address: String
    /// The serving app's label, such as "LM Studio"; nil when unknown.
    public var app: String?
    /// It answers now.
    public var running: Bool
    public var hasKey: Bool
    /// How many of its models Nest has.
    public var added: Int
    /// How many models it listed when last read; nil for one saved before this was kept.
    public var served: Int?

    public init(
        id: String, address: String, app: String? = nil, running: Bool = true,
        hasKey: Bool = false, added: Int = 0, served: Int? = nil
    ) {
        self.id = id
        self.address = address
        self.app = app
        self.running = running
        self.hasKey = hasKey
        self.added = added
        self.served = served
    }

    enum CodingKeys: String, CodingKey {
        case id, address, app, running, added, served
        case hasKey = "has_key"
    }

    /// The app Nest can start for it, when it knows it.
    public var startApp: LocalApp? { LocalApp(label: app) }
}

/// `GET /api/local/models`: the added models, their saved servers, the engine new local
/// chats run on and whether the user chose local models only before B174.
public struct LocalModelList: Codable, Sendable, Hashable {
    public var models: [LocalModel]
    public var servers: [LocalModelServer]
    /// "claude" or "codex".
    public var engine: String
    public var localOnly: Bool

    public init(
        models: [LocalModel], servers: [LocalModelServer] = [],
        engine: String = ProviderInfo.claude,
        localOnly: Bool = false
    ) {
        self.models = models
        self.servers = servers
        self.engine = engine
        self.localOnly = localOnly
    }

    /// A daemon before B174 sends no servers.
    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        models = try container.decode([LocalModel].self, forKey: .models)
        servers = try container.decodeIfPresent([LocalModelServer].self, forKey: .servers) ?? []
        engine = try container.decode(String.self, forKey: .engine)
        localOnly = try container.decode(Bool.self, forKey: .localOnly)
    }

    enum CodingKeys: String, CodingKey {
        case models, servers, engine
        case localOnly = "local_only"
    }
}

/// A model a server offers, found on this Mac or at an address.
public struct FoundModel: Codable, Sendable, Hashable, Identifiable {
    public var address: String
    public var app: String?
    public var model: String
    public var name: String
    public var context: Int?
    public var tools: LocalToolUse
    public var weakReason: String?
    public var vision: Bool
    public var thinking: Bool
    /// Already added.
    public var added: Bool
    /// One sentence when the model needs more of this Mac's memory than is safe.
    public var memoryWarning: String?
    /// Whether its server has it loaded now; nil when the server does not say (B174).
    public var loaded: Bool?

    public init(
        address: String, app: String? = nil, model: String, name: String, context: Int? = nil,
        tools: LocalToolUse = .good, weakReason: String? = nil, vision: Bool = false,
        thinking: Bool = false, added: Bool = false, memoryWarning: String? = nil,
        loaded: Bool? = nil
    ) {
        self.address = address
        self.app = app
        self.model = model
        self.name = name
        self.context = context
        self.tools = tools
        self.weakReason = weakReason
        self.vision = vision
        self.thinking = thinking
        self.added = added
        self.memoryWarning = memoryWarning
        self.loaded = loaded
    }

    enum CodingKeys: String, CodingKey {
        case address, app, model, name, context, tools, vision, thinking, added, loaded
        case weakReason = "weak_reason"
        case memoryWarning = "memory_warning"
    }

    public var id: String { "\(address)/\(model)" }
}

/// What a served model is for (B174); only a chat model can run a chat.
public enum LocalModelKind: String, UnknownSafeEnum {
    case chat, embedding, audio, speech, image, reranker, unknown
}

/// A model a server serves that cannot run a chat (B174): shown with its kind, never added.
public struct OtherModel: Codable, Sendable, Hashable, Identifiable {
    public var address: String
    public var model: String
    public var name: String
    public var kind: LocalModelKind

    public init(address: String, model: String, name: String, kind: LocalModelKind) {
        self.address = address
        self.model = model
        self.name = name
        self.kind = kind
    }

    public var id: String { "\(address)/\(model)" }
}

/// A model in a model folder whose server is not running.
public struct DownloadedModel: Codable, Sendable, Hashable, Identifiable {
    public var name: String
    /// Where it was found, such as "Ollama models folder".
    public var source: String
    public var path: String
    /// What to do to use it, such as "start Ollama to use it".
    public var hint: String
    /// The app Nest can start for it.
    public var start: LocalApp?

    public init(name: String, source: String, path: String, hint: String, start: LocalApp?) {
        self.name = name
        self.source = source
        self.path = path
        self.hint = hint
        self.start = start
    }

    public var id: String { path }
}

/// `GET /api/local/find`: what runs now, what waits in model folders, and the saved servers
/// Find does not look for, asked again now.
public struct LocalFind: Codable, Sendable, Hashable {
    public var running: [FoundModel]
    public var downloaded: [DownloadedModel]
    /// The running servers' models that cannot chat.
    public var others: [OtherModel]
    public var saved: [LocalModelServer]
    /// The ports that were tried.
    public var ports: [Int]

    public init(
        running: [FoundModel], downloaded: [DownloadedModel], others: [OtherModel] = [],
        saved: [LocalModelServer] = [], ports: [Int] = []
    ) {
        self.running = running
        self.downloaded = downloaded
        self.others = others
        self.saved = saved
        self.ports = ports
    }

    /// A daemon before B174 sends neither the other models, the saved servers nor the ports.
    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        running = try container.decode([FoundModel].self, forKey: .running)
        downloaded = try container.decode([DownloadedModel].self, forKey: .downloaded)
        others = try container.decodeIfPresent([OtherModel].self, forKey: .others) ?? []
        saved = try container.decodeIfPresent([LocalModelServer].self, forKey: .saved) ?? []
        ports = try container.decodeIfPresent([Int].self, forKey: .ports) ?? []
    }

    enum CodingKeys: String, CodingKey {
        case running, downloaded, others, saved, ports
    }
}

/// The APIs a server answers.
public struct LocalServerInfo: Codable, Sendable, Hashable {
    public var address: String
    public var app: String?
    /// Anthropic Messages.
    public var messages: Bool
    /// OpenAI Responses.
    public var responses: Bool
    /// OpenAI Chat Completions, which Nest's translator turns into either.
    public var chat: Bool

    public init(address: String, app: String?, messages: Bool, responses: Bool, chat: Bool) {
        self.address = address
        self.app = app
        self.messages = messages
        self.responses = responses
        self.chat = chat
    }

    /// Claude Code needs Messages, or Chat Completions through the translator.
    public var worksWithClaude: Bool { messages || chat }
    /// Codex needs Responses, or Chat Completions through the translator.
    public var worksWithCodex: Bool { responses || chat }
}

/// Why checking an address failed.
public enum LocalCheckError: String, UnknownSafeEnum {
    case unreachable
    case noTools = "no_tools"
    case noModels = "no_models"
    /// It lists models but answers none of the chat APIs (B174).
    case noAPI = "no_api"
    case unknown
}

/// `POST /api/local/check`: whether the server at an address can run agents, and its models.
public struct LocalCheck: Codable, Sendable, Hashable {
    public var ok: Bool
    public var error: LocalCheckError?
    public var server: LocalServerInfo?
    public var models: [FoundModel]
    /// Its models that cannot chat.
    public var others: [OtherModel]

    public init(
        ok: Bool, error: LocalCheckError? = nil, server: LocalServerInfo? = nil,
        models: [FoundModel] = [], others: [OtherModel] = []
    ) {
        self.ok = ok
        self.error = error
        self.server = server
        self.models = models
        self.others = others
    }

    /// A daemon before B174 sends no other models.
    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        ok = try container.decode(Bool.self, forKey: .ok)
        error = try container.decodeIfPresent(LocalCheckError.self, forKey: .error)
        server = try container.decodeIfPresent(LocalServerInfo.self, forKey: .server)
        models = try container.decode([FoundModel].self, forKey: .models)
        others = try container.decodeIfPresent([OtherModel].self, forKey: .others) ?? []
    }

    enum CodingKeys: String, CodingKey {
        case ok, error, server, models, others
    }
}

/// `POST /api/local/models`: the models added.
struct AddedLocalModels: Codable, Sendable, Hashable {
    var models: [LocalModel]
}

/// One model's tokens today.
public struct LocalModelUsage: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var inputTokens: Int
    public var outputTokens: Int

    public init(id: String, inputTokens: Int, outputTokens: Int) {
        self.id = id
        self.inputTokens = inputTokens
        self.outputTokens = outputTokens
    }

    enum CodingKeys: String, CodingKey {
        case id
        case inputTokens = "input_tokens"
        case outputTokens = "output_tokens"
    }
}

/// `GET /api/local/usage`: today's tokens on local models; never a cost.
public struct LocalUsage: Codable, Sendable, Hashable {
    public var todayTokens: Int
    public var models: [LocalModelUsage]

    public init(todayTokens: Int, models: [LocalModelUsage] = []) {
        self.todayTokens = todayTokens
        self.models = models
    }

    enum CodingKeys: String, CodingKey {
        case models
        case todayTokens = "today_tokens"
    }
}

/// `GET /api/setup`: whether the app shows the setup guide.
public struct SetupState: Codable, Sendable, Hashable {
    /// No engine signed in, no local model and the guide never finished.
    public var firstRun: Bool
    public var localOnly: Bool

    public init(firstRun: Bool, localOnly: Bool) {
        self.firstRun = firstRun
        self.localOnly = localOnly
    }

    enum CodingKeys: String, CodingKey {
        case firstRun = "first_run"
        case localOnly = "local_only"
    }
}

/// A local chat's server does not answer: from a refused send (409 `local_server_down`) or
/// a turn that ended with that code.
public struct LocalServerDown: Sendable, Hashable {
    /// The serving app's label, such as "LM Studio".
    public var app: String?
    public var address: String?
    public var start: LocalApp?

    public init(app: String?, address: String?, start: LocalApp?) {
        self.app = app
        self.address = address
        self.start = start
    }

    /// The code's fields in an error body.
    init(_ body: JSONValue) {
        app = body["app"]?.stringValue
        address = body["address"]?.stringValue
        start = body["start"]?.stringValue.flatMap(LocalApp.init(rawValue:))
    }

    public static let code = "local_server_down"
}

/// `POST /api/local/check` and `POST /api/local/models`: the key is sent as null when none.
struct LocalServerRequest: Encodable {
    var address: String
    var key: String?
    var models: [String]?

    func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(address, forKey: .address)
        try container.encode(key, forKey: .key)
        try container.encodeIfPresent(models, forKey: .models)
    }

    enum CodingKeys: String, CodingKey {
        case address, key, models
    }
}

struct LocalEngineRequest: Encodable {
    var engine: String
}

struct LocalStartRequest: Encodable {
    var app: LocalApp
}
