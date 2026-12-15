import Foundation

/// What used a period's tokens (B177.8.9): its projects split by engine, its pixies, the
/// chats and the kinds of tokens, with the usage checks counted apart.
public struct UsageBreakdown: Sendable, Equatable {
    public struct Row: Sendable, Equatable, Identifiable {
        public let label: String
        public let value: String

        public var id: String { label }
    }

    public struct Project: Sendable, Equatable, Identifiable {
        public let name: String
        public let value: String
        /// The bar's length, the largest entry being 1.
        public let fraction: Double
        /// In the period's order, so the colours of the bars line up.
        public let engines: [EngineShare]

        public var id: String { name }
    }

    public struct Pixie: Sendable, Equatable, Identifiable {
        /// Nil for a deleted pixie and for "Others (n)".
        public let pixie: String?
        public let name: String
        public let value: String

        public var id: String { pixie ?? name }
    }

    /// Projects and pixies shown by name; the rest share one "Others (n)" entry.
    static let named = 6

    public let projects: [Project]
    public let pixies: [Pixie]
    /// Your chats and Subagents; with the pixies they add up to the period's total.
    public let chats: [Row]
    /// Cache read, Cache write, Output and Input.
    public let kinds: [Row]
    /// "12 usage checks, 5k tokens, not counted above"; nil when there were none.
    public let probes: String?

    public init(_ period: UsagePeriod) {
        func row(_ label: String, _ count: Int) -> Row {
            Row(label: label, value: UsageText.tokens(count))
        }
        let tokens = period.tokens
        let order = period.engines.map(\.provider)
        var entries = period.projects.prefix(Self.named).map { ($0.name, [$0]) }
        let rest = Array(period.projects.dropFirst(Self.named))
        if !rest.isEmpty {
            entries.append(("Others (\(rest.count))", rest))
        }
        let totals = entries.map { $0.1.reduce(0) { $0 + $1.tokens } }
        let peak = Double(max(totals.max() ?? 0, 1))
        projects = zip(entries, totals).map { entry, total in
            var used: [String: Int] = [:]
            for share in entry.1.flatMap({ $0.engines ?? [] }) {
                used[share.provider, default: 0] += share.tokens
            }
            return Project(
                name: entry.0, value: UsageText.tokens(total), fraction: Double(total) / peak,
                engines: order.compactMap { provider in
                    used[provider].map { EngineShare(provider: provider, tokens: $0) }
                })
        }

        let others = period.pixies.dropFirst(Self.named)
        var pixies = period.pixies.prefix(Self.named).map {
            Pixie(pixie: $0.id, name: $0.name, value: UsageText.tokens($0.tokens))
        }
        if !others.isEmpty {
            pixies.append(
                Pixie(
                    pixie: nil, name: "Others (\(others.count))",
                    value: UsageText.tokens(others.reduce(0) { $0 + $1.tokens })))
        }
        self.pixies = pixies

        let own = period.chats ?? tokens.total - period.subagents.total
        let byPixies = period.pixies.reduce(0) { $0 + $1.tokens }
        chats = [row("Your chats", own), row("Subagents", tokens.total - own - byPixies)]
        kinds = [
            row("Cache read", tokens.cacheReadInputTokens),
            row("Cache write", tokens.cacheCreationInputTokens),
            row("Output", tokens.outputTokens),
            row("Input", tokens.inputTokens),
        ]
        probes = UsageText.probes(period.probes)
    }
}
