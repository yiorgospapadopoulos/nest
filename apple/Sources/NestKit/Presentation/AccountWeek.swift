import Foundation

/// A week's tokens of each account, engine and local model, as Settings > Accounts shows them
/// in their rows (B177.8.9).
public struct AccountWeek: Sendable, Equatable {
    private static let local = "local"

    private let accounts: [String: Int]
    private let engines: [String: Int]
    private let localModels: [String: Int]

    /// `known` are the accounts Nest has now. Tokens without an account go to their engine's
    /// account when it has exactly one, else they are left out.
    public init?(_ week: UsagePeriod, accounts known: [EngineAccount]) {
        guard week.tokens.total > 0 else { return nil }
        var accounts: [String: Int] = [:]
        for account in known {
            let alone = known.count { $0.provider == account.provider } == 1
            accounts[account.id] =
                week.accounts.filter {
                    $0.provider == account.provider
                        && ($0.id == account.id || alone && $0.id == nil)
                }
                .reduce(0) { $0 + $1.tokens }
        }
        self.accounts = accounts
        engines = Dictionary(week.accounts.map { ($0.provider, $0.tokens) }, uniquingKeysWith: +)
        let models = week.engines.first { $0.provider == Self.local }?.models ?? []
        localModels = Dictionary(
            models.map { ($0.model ?? "", $0.tokens) }, uniquingKeysWith: +)
    }

    public func account(_ id: String) -> Int { accounts[id] ?? 0 }

    /// All of an engine's tokens, for an engine that has one row.
    public func engine(_ provider: String) -> Int { engines[provider] ?? 0 }

    /// A local model's, by its name.
    public func localModel(_ name: String) -> Int { localModels[name] ?? 0 }
}

extension AccountText {
    /// The account's own 5 hour and weekly windows, shortest first, as each account row shows
    /// them; a per-model window stays in the hover text and Usage.
    public static func mainLimits(_ limits: [AccountLimit]) -> [AccountLimit] {
        limits.filter { $0.scope == nil && [300, 10_080].contains($0.minutes) }
            .sorted { $0.minutes < $1.minutes }
    }
}
