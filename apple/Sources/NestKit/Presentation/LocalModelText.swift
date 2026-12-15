import Foundation

/// The words of local models (B106): Settings > Accounts' rows, the Add local model sheet,
/// the model menu's Local section, and a local chat's header, bars and cards.
public enum LocalModelText {
    public static let sectionTitle = "Local models"
    public static let menuTitle = "Local"
    public static let menuDetail = "On this Mac, free, no limits"

    /// The section of an engine's own local models.
    public static func menuDetail(engine: String) -> String {
        "Run by \(engine)"
    }
    public static let runsOnTitle = "Tools for local models from:"
    public static let addTitle = "Add local model"
    public static let findTitle = "Find on this Mac"
    public static let addressTitle = "Enter address"
    public static let findNote =
        "Looked for running servers and in the LM Studio, Ollama and Hugging Face model folders."
    public static let runningTitle = "Running"
    public static let savedTitle = "Saved servers"
    public static let downloadedTitle = "Downloaded, not running"
    public static let othersTitle = "Not chat models"
    public static let refresh = "Refresh models"
    public static let showModels = "Show models"
    public static let noMatch = "No model matches the search."
    public static let addressLabel = "Where the model provider runs"
    public static let addressHint =
        "The server's address. A path is kept, and a pasted /v1 or /v1/models is fine."
    public static let keyLabel = "Key, only if the server asks for one"
    public static let noImages = "This model can't read images"
    public static let noWebSearch = "Not available on local models"
    public static let notSignedIn = "Not signed in, optional"
    /// The engines a local chat can run on, the default first.
    public static let engines = [ProviderInfo.claude, "codex"]

    /// "64k" from 65 536 tokens, "1M" from a million and more; nil when unknown.
    public static func context(_ tokens: Int?) -> String? {
        guard let tokens else { return nil }
        if tokens >= 1_048_576 {
            return "\(tokens / 1_048_576)M"
        }
        return tokens >= 1024 ? "\(tokens / 1024)k" : "\(tokens)"
    }

    /// A row's state in Settings > Accounts: a word and its tone.
    public struct RowState: Sendable, Equatable {
        public let text: String
        public let tone: StatusTone
    }

    /// A saved server by name: its app, else its address.
    public static func serverTitle(_ server: LocalModelServer) -> String {
        server.app ?? server.address
    }

    /// "2 of 14 models added · key saved"; without the total for a server saved before it
    /// was kept.
    public static func serverLine(_ server: LocalModelServer) -> String {
        let count =
            server.served.map { "\(server.added) of \($0) models added" }
            ?? "\(server.added) \(server.added == 1 ? "model" : "models") added"
        return server.hasKey ? "\(count) · key saved" : count
    }

    /// Whether the server answers, in Settings > Accounts.
    public static func serverState(_ server: LocalModelServer) -> RowState {
        server.running
            ? RowState(text: "Running", tone: .review)
            : RowState(text: "Not running", tone: .waiting)
    }

    /// Whether a saved server answers, in the sheet's Find tab.
    public static func savedState(_ server: LocalModelServer) -> RowState {
        server.running
            ? RowState(text: "Answers", tone: .review)
            : RowState(text: "Not answering", tone: .waiting)
    }

    /// What removing a server takes with it.
    public static func removeServerMessage(_ server: LocalModelServer) -> String {
        let models =
            switch server.added {
            case 0: ""
            case 1: "Its model goes with it. "
            default: "Its \(server.added) models go with it. "
            }
        let key = server.hasKey ? "Its saved key is deleted. " : ""
        return
            "\(models)\(key)Chats on its models keep their history; choose another model to go on with them."
    }

    /// A model's line under its server: "128k context", or nothing when unknown.
    public static func modelDetail(_ model: LocalModel) -> String? {
        context(model.context).map { "\($0) context" }
    }

    /// A model's state under its server: what stands against it as an agent first, then
    /// whether the server has it loaded, where the server says. Nothing while its server is
    /// not running.
    public static func modelState(_ model: LocalModel) -> RowState? {
        guard model.running else { return nil }
        switch model.tools {
        case .weak: return RowState(text: "Weak at tools", tone: .waiting)
        case .noTools: return RowState(text: "Can't use tools", tone: .failed)
        case .good, .unknown:
            return model.loaded.map {
                $0
                    ? RowState(text: "Loaded", tone: .review)
                    : RowState(text: "Not loaded", tone: .done)
            }
        }
    }

    /// What stands against an added model, in a few words, with the whole sentence for its hover
    /// text; nil when nothing does.
    public static func risk(_ model: LocalModel) -> (text: String, help: String)? {
        switch model.tools {
        case .weak: ("Weak at tools", model.weakReason ?? menuDetail(model))
        case .noTools: ("Can't use tools", model.weakReason ?? menuDetail(model))
        case .good, .unknown: model.memoryWarning.map { ("Needs too much memory", $0) }
        }
    }

    /// A found model's line: "LM Studio · localhost:1234 · 64k context · loaded". In one
    /// server's own list the server is left out.
    public static func foundPlace(_ model: FoundModel, withServer: Bool) -> String {
        [
            withServer ? model.app : nil,
            withServer ? model.address : nil,
            context(model.context).map { "\($0) context" },
            model.loaded == true ? "loaded" : nil,
        ].compactMap { $0 }.joined(separator: " · ")
    }

    /// "Start Ollama".
    public static func start(_ app: LocalApp) -> String {
        "Start \(app.title)"
    }

    /// The model menu's line under a local model.
    public static func menuDetail(_ model: LocalModel) -> String {
        if !model.running {
            return model.app.map { "\($0) is not running" } ?? "Its server is not running"
        }
        switch model.tools {
        case .weak: return "Weak at tools: edits may fail"
        case .noTools: return "Can't use tools: no edits or commands"
        case .good, .unknown:
            return [model.app, context(model.context).map { "\($0) context" }]
                .compactMap { $0 }.joined(separator: " · ").nonEmpty ?? model.address
        }
    }

    /// The quiet tag at a found model's end: added, or good at tools.
    public static func tag(_ model: FoundModel) -> String? {
        if model.added {
            return "Added"
        }
        return model.tools == .good ? "Good at tools" : nil
    }

    /// The warning under a found model that may fail as an agent.
    public static func warning(_ model: FoundModel) -> String? {
        switch model.tools {
        case .weak:
            model.weakReason ?? "Likely too weak at tools: edits and commands may fail"
        case .noTools:
            model.weakReason ?? "Can't use tools, so an agent can't edit files or run commands"
        case .good, .unknown: nil
        }
    }

    /// What "Good at tools" means, at the foot of the sheet's list.
    public static let toolsNote =
        "Good at tools: the server does not rule tools out, the context is 64k or more and the model is 14B or larger."

    /// A model that cannot chat, by its kind; nil for a kind this app does not know.
    public static func kind(_ kind: LocalModelKind) -> String? {
        switch kind {
        case .chat: "Chat"
        case .embedding: "Embedding"
        case .audio: "Audio"
        case .speech: "Speech"
        case .image: "Image"
        case .reranker: "Reranker"
        case .unknown: nil
        }
    }

    /// The search field over the sheet's list.
    public static func search(count: Int) -> String {
        count == 1 ? "Search 1 model" : "Search \(count) models"
    }

    /// Find on this Mac with no server found; Enter address follows it as a link.
    public static func noneFound(ports: [Int]) -> String {
        let tried =
            ports.count < 2
            ? ports.map(String.init).joined()
            : "\(ports.dropLast().map(String.init).joined(separator: ", ")) and \(ports[ports.count - 1])"
        let place = ports.isEmpty ? "" : " on the usual ports: \(tried)"
        return "None found\(place). For another port or a server under a path, use"
    }

    /// "Ollama models folder · start Ollama to use it".
    public static func downloaded(_ model: DownloadedModel) -> String {
        "\(model.source) · \(model.hint)"
    }

    /// The sheet's primary button.
    public static func add(count: Int) -> String {
        switch count {
        case 0: "Add models"
        case 1: "Add 1 model"
        default: "Add \(count) models"
        }
    }

    /// The line under Check: green when chats can run on the server.
    public struct CheckLine: Sendable, Equatable {
        public let text: String
        public let ok: Bool
    }

    /// What answered and which engines chats on it run on, or why no chat could. A server
    /// none of whose chat APIs answers is never called usable. `typed` is the address as
    /// sent, for when no server answered to give its own.
    public static func checked(_ check: LocalCheck, typed: String) -> CheckLine {
        let address = check.server?.address ?? typed
        let engines =
            check.server.map { server in
                [
                    server.worksWithClaude ? "Claude Code" : nil,
                    server.worksWithCodex ? "Codex" : nil,
                ].compactMap { $0 }
            } ?? []
        if check.ok, let server = check.server, let first = engines.first {
            let total = check.models.count + check.others.count
            let count = total == 1 ? "1 model" : "\(total) models"
            let runs =
                engines.count == 1
                ? "Chats on it run on \(first)."
                : "Chats on it can run on \(engines.joined(separator: " or "))."
            return CheckLine(
                text: "\(server.app ?? "A server") answered at \(address) with \(count). \(runs)",
                ok: true)
        }
        return CheckLine(text: failure(check, address: address), ok: false)
    }

    private static func failure(_ check: LocalCheck, address: String) -> String {
        switch check.error {
        case .unreachable:
            "Nothing answered at \(address). Start the app that serves your model, then Check again."
        case .noTools:
            "The server at \(address) answered, but it can't run tools, so an agent can't edit files or run commands on it."
        case .noModels where !check.others.isEmpty:
            "The server at \(address) answered, but none of its models can chat."
        case .noModels:
            "The server at \(address) answered, but it has no models loaded. Load one, then Check again."
        case .noAPI, .unknown, nil:
            "The server at \(address) answered, but it has none of the chat APIs that Claude Code and Codex use, so chats can't run on it."
        }
    }

    /// The bar above a local chat's composer while its model is weak at tools.
    public static func weakBar(_ model: LocalModel) -> String {
        model.tools == .noTools
            ? "\(model.name) can't use tools: file edits and commands will fail. Choose a model that can."
            : "\(model.name) is likely too weak at tool use: file edits and commands may fail. A model of about 20B or larger works better."
    }

    /// The card in a chat whose server did not answer.
    public static func downTitle(_ down: LocalServerDown) -> String {
        let what = down.app.map { "\($0) is" } ?? "The model's server is"
        return down.address.map { "\(what) not running at \($0)" } ?? "\(what) not running"
    }

    public static func downBody(_ down: LocalServerDown) -> String {
        let start =
            down.app.map { "Start \($0)'s server" } ?? "Start the app that serves your model"
        return "\(start), then Retry. Your message is kept and nothing was lost."
    }

    /// "Claude Code" or "Codex", as the engine a local chat runs on.
    public static func engineName(_ engine: String) -> String {
        engine == ProviderInfo.claude ? "Claude Code" : AccountText.engine(engine)
    }

    /// The top bar's chip when no account's limits show.
    public static func chip(tokens: Int) -> String {
        "Local · \(UsageText.tokens(tokens)) tokens today"
    }

    /// Beside the local models' heading in Settings > Accounts.
    public static func runsOn(engine: String) -> String {
        "run on \(engineName(engine))"
    }

    /// What that means, shown while the pointer rests on it.
    public static func accountsNote(engine: String) -> String {
        let other = engine == ProviderInfo.claude ? "codex" : ProviderInfo.claude
        return
            "Chats on a local model run on \(engineName(engine)); to use \(engineName(other)), change \"Tools for local models from\" in a model menu. No limits apply, so Usage shows token counts only."
    }

    /// A local chat's header line after its Local label: "qwen3-coder-30b · Claude Code".
    public static func header(_ model: LocalModel, engine: String) -> String {
        "\(model.name) · \(engineName(engine))"
    }
}

extension String {
    /// Nil for an empty string.
    fileprivate var nonEmpty: String? { isEmpty ? nil : self }
}
