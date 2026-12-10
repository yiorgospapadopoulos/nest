import Foundation

/// Each engine's one colour, everywhere usage shows (B177.8.9).
public enum EngineColors {
    private typealias Engine = DesignTokens.Colors.Engine

    /// The engine's fill; an engine without a colour of its own has the local models' grey.
    public static func fill(_ provider: String) -> ThemedColor {
        colors[provider] ?? Engine.local
    }

    /// Text on the engine's fill: dark where the light theme's fill is bright.
    public static func ink(_ provider: String) -> ThemedColor {
        let bright = ["claude", "opencode", "cursor", "local"].contains(provider)
        return bright || colors[provider] == nil ? Engine.inkBright : Engine.ink
    }

    private static let colors = [
        "claude": Engine.claude, "antigravity": Engine.antigravity, "codex": Engine.codex,
        "gemini": Engine.gemini, "copilot": Engine.copilot, "opencode": Engine.opencode,
        "cursor": Engine.cursor, "grok": Engine.grok, "local": Engine.local,
    ]
}

/// Who used what (B177.8.9): a period's engines, each with its models as shades of its colour,
/// the most used one at full strength. The web's usageSplit.ts has the same rules.
public struct UsageSplit: Sendable, Equatable {
    public struct Model: Sendable, Equatable, Identifiable {
        /// The model's id; empty for tokens of an unknown one.
        public let id: String
        public let label: String
        /// The opacity of the engine's colour.
        public let shade: Double
        public let tokens: Int
    }

    public struct Engine: Sendable, Equatable, Identifiable {
        public let provider: String
        public let title: String
        public let tokens: Int
        /// None when not one of its models is known.
        public let models: [Model]

        public var id: String { provider }
    }

    /// A bar's tokens of one engine, from the bottom of the bar up.
    public struct Block: Sendable, Hashable, Identifiable {
        public struct Shade: Sendable, Hashable, Identifiable {
            public let id: String
            public let opacity: Double
            public let tokens: Int
        }

        /// Nil for a bar from a daemon that does not say whose its tokens are.
        public let provider: String?
        public let title: String
        public let tokens: Int
        public let shades: [Shade]

        public var id: String { provider ?? "" }
    }

    private static let shades = [1, 0.66, 0.42, 0.28]

    public let engines: [Engine]

    public init(_ engines: [EngineTokens]) {
        self.engines = engines.map { engine in
            let models = engine.models ?? []
            let known = models.contains { $0.model != nil }
            return Engine(
                provider: engine.provider, title: AccountText.engine(engine.provider),
                tokens: engine.tokens,
                models: known
                    ? models.enumerated().map { index, model in
                        Model(
                            id: model.model ?? "", label: model.label ?? "Model not known",
                            shade: Self.shades[min(index, Self.shades.count - 1)],
                            tokens: model.tokens)
                    } : [])
        }
    }

    /// The bar as blocks, one per engine, each split into its models' shades.
    public func blocks(_ bar: PeriodBar) -> [Block] {
        let parts = bar.parts ?? []
        if parts.isEmpty {
            guard bar.tokens > 0 else { return [] }
            return [
                Block(
                    provider: nil, title: "Tokens", tokens: bar.tokens,
                    shades: [.init(id: "", opacity: 1, tokens: bar.tokens)])
            ]
        }
        return engines.compactMap { engine in
            let own = parts.filter { $0.provider == engine.provider }
            guard !own.isEmpty else { return nil }
            return Block(
                provider: engine.provider, title: engine.title,
                tokens: own.reduce(0) { $0 + $1.tokens },
                shades: own.map { part in
                    let id = part.model ?? ""
                    return .init(
                        id: id, opacity: engine.models.first { $0.id == id }?.shade ?? 1,
                        tokens: part.tokens)
                })
        }
    }
}
