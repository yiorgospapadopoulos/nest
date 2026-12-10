import Foundation

/// What a chat runs on, as its sidebar row shows it at the right end of the second line: the
/// engine's mark, or a local model's shortened name.
public struct RowEngine: Sendable, Hashable {
    public let provider: String
    /// "Claude Code, Opus 5.5", or a local model's whole name: the tooltip, and what the
    /// row's accessibility label adds.
    public let label: String
    /// A local model's name as the row has room for it; nil shows the engine's mark.
    public let short: String?

    /// The letters of a local model's name a row has room for.
    static let localLetters = 5

    /// "Qwen3.." from "Qwen3 Coder 30B"; a name that fits stays whole.
    public static func shortened(_ name: String) -> String {
        guard name.count > localLetters else { return name }
        let start = name.prefix(localLetters).trimmingCharacters(in: .whitespaces)
        return "\(start).."
    }

    /// The engine of a chat Nest did not start, which does not name its model.
    public init(_ chat: ClaudeChat) {
        self.init(provider: chat.engine.rawValue, label: chat.engineName)
    }

    init(provider: String, label: String, short: String? = nil) {
        self.provider = provider
        self.label = label
        self.short = short
    }

    init(provider: String, local name: String) {
        self.init(provider: provider, label: name, short: Self.shortened(name))
    }
}

extension ProvidersStore {
    /// What a Nest chat runs on, named from the lists already loaded; a removed local model
    /// reads "Local", never its id.
    public func rowEngine(of session: Session, claude: ModelCatalog) -> RowEngine {
        let provider = session.provider
        if LocalModel.isLocal(session.model) {
            return RowEngine(
                provider: provider,
                local: localModel(in: session)?.name ?? LocalModelText.menuTitle)
        }
        let catalog = catalog(for: provider, claude: claude)
        let info = catalog.info(for: session.model)
        if let info, info.local {
            return RowEngine(provider: provider, local: info.displayName)
        }
        let engine = provider == ProviderInfo.claude ? "Claude Code" : displayName(provider)
        let model = info?.displayName ?? session.model ?? catalog.defaultModel
        return RowEngine(
            provider: provider, label: model.map { "\(engine), \($0)" } ?? engine)
    }
}
