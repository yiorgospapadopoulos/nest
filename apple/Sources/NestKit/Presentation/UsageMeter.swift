import Foundation

/// Which accounts the usage meter at the top right shows, on this Mac only (B98).
public struct UsageMeterChoice: Sendable, Equatable {
    /// Account ids in the user's order; accounts it does not name follow in the daemon's.
    public var order: [String]
    /// The checked accounts; nil until the user checks or unchecks one, while the active
    /// account of each engine shows.
    public var shown: Set<String>?
    /// The engines unchecked before B98: their accounts start unchecked.
    public var hiddenEngines: Set<String>

    public init(order: [String] = [], shown: Set<String>? = nil, hiddenEngines: Set<String> = []) {
        self.order = order
        self.shown = shown
        self.hiddenEngines = hiddenEngines
    }

    func shows(_ account: EngineAccount) -> Bool {
        shown?.contains(account.id) ?? (account.active && !hiddenEngines.contains(account.provider))
    }
}

/// One row of Settings > Usage > "Top bar shows" (B98).
public struct MeterAccount: Sendable, Equatable, Identifiable {
    public let id: String
    public let provider: String
    /// "Claude · Personal".
    public let name: String
    /// "Max 20x · selected in Accounts", "Signed out".
    public let detail: String
    public let shown: Bool
}

/// One line of the usage meter: an account's windows, nil before it reported any.
public struct UsageMeterLine: Sendable, Equatable, Identifiable {
    public let id: String
    public let provider: String
    /// "Claude · Personal", for the tooltip.
    public let name: String
    /// The account's title on the chip, only when both lines are of one engine.
    public let title: String?
    public let chip: UsageChip?
}

/// One account's windows in the usage popover and on the Usage page, under
/// "<Engine> · <title>".
public struct UsageLimitGroup: Sendable, Equatable, Identifiable {
    public let id: String
    public let provider: String
    public let title: String
    /// Such as "Max 20x".
    public let plan: String?
    /// Turns run on it, and another account of the same engine shows too: "selected in
    /// Accounts".
    public let selected: Bool
    /// Shortest first; empty before any was reported.
    public let windows: [LimitWindow]
    /// It can open Claude Code's limit reset in the terminal (B161).
    public let resettable: Bool

    public init(
        id: String, provider: String, title: String, plan: String? = nil, selected: Bool = false,
        windows: [LimitWindow] = [], resettable: Bool = false
    ) {
        self.id = id
        self.provider = provider
        self.title = title
        self.plan = plan
        self.selected = selected
        self.windows = windows
        self.resettable = resettable
    }

    /// Its first window that is nearly full, which the popover warns about.
    public var warned: LimitWindow? { windows.first(where: LimitTimeline.nearlyFull) }
}

/// The usage meter's accounts: the list to choose them in, the chip's lines and the
/// popover's groups.
public enum UsageMeter {
    /// The chip shows this many lines at most.
    public static let chipLines = 2

    /// Marks the account chats run on, in "Top bar shows" and the usage headings (B173).
    public static let selected = "selected in Accounts"

    /// The hover text on Settings > Usage's "Top bar shows" (B173).
    public static let topBarHelp = "The accounts whose limits show in the meter at the top right."

    /// Every account, in the user's order.
    public static func entries(_ accounts: [EngineAccount], choice: UsageMeterChoice)
        -> [MeterAccount]
    {
        ordered(accounts, choice).map { account in
            let state = account.signedIn == false ? "Signed out" : account.plan
            let detail = [state, account.active ? selected : nil].compactMap { $0 }
            return MeterAccount(
                id: account.id, provider: account.provider, name: name(account),
                detail: detail.joined(separator: " · "), shown: choice.shows(account))
        }
    }

    /// The chip's lines: the top two checked accounts that are not signed out.
    public static func lines(_ accounts: [EngineAccount], choice: UsageMeterChoice, now: Date)
        -> [UsageMeterLine]
    {
        let shown = Array(shownAccounts(accounts, choice).prefix(chipLines))
        guard !shown.isEmpty else {
            return [
                UsageMeterLine(
                    id: ProviderInfo.claude, provider: ProviderInfo.claude,
                    name: AccountText.engine(ProviderInfo.claude), title: nil, chip: nil)
            ]
        }
        let oneEngine = shown.count > 1 && Set(shown.map(\.provider)).count == 1
        return shown.map { account in
            UsageMeterLine(
                id: account.id, provider: account.provider, name: name(account),
                title: oneEngine ? account.title : nil,
                chip: UsageChip.of(account.chipLimits, now: now))
        }
    }

    /// The popover's groups: every checked account that is not signed out.
    public static func groups(_ accounts: [EngineAccount], choice: UsageMeterChoice)
        -> [UsageLimitGroup]
    {
        groups(of: shownAccounts(accounts, choice))
    }

    /// The Usage page's groups: every account with limits that is not signed out, in the
    /// user's order, whatever the top bar shows (B177.8.9).
    public static func allGroups(_ accounts: [EngineAccount], choice: UsageMeterChoice)
        -> [UsageLimitGroup]
    {
        groups(of: ordered(accounts, choice).filter { $0.signedIn != false })
    }

    private static func groups(of accounts: [EngineAccount]) -> [UsageLimitGroup] {
        accounts.map { account in
            UsageLimitGroup(
                id: account.id, provider: account.provider, title: name(account),
                plan: account.plan,
                selected: account.active
                    && accounts.contains {
                        $0.provider == account.provider && $0.id != account.id
                    },
                windows: account.limits.map(\.window), resettable: account.offersLimitReset)
        }
    }

    /// The engines ready to run that report no limits (B177.8.9).
    public static func enginesWithoutLimits(
        _ accounts: [EngineAccount], providers: [ProviderInfo]
    ) -> [String] {
        let reporting = Set(metered(accounts).map(\.provider))
        return providers.filter { $0.state == .ready && $0.signedIn != false }
            .map(\.name)
            .filter { name in
                let own = accounts.filter { $0.provider == name }
                let signedOut = !own.isEmpty && own.allSatisfy { $0.signedIn == false }
                return !reporting.contains(name) && !signedOut
            }
    }

    /// "Claude · Personal: 5 hour: 30%, resets in 2h. Codex: not reported yet".
    public static func tooltip(_ lines: [UsageMeterLine]) -> String {
        lines.map { "\($0.name): \($0.chip?.tooltip ?? "not reported yet")" }
            .joined(separator: ". ")
    }

    /// The ids with `id` moved by `offset` places, as Alt and an arrow key move it; a move
    /// past either end changes nothing.
    public static func moved(_ ids: [String], _ id: String, by offset: Int) -> [String] {
        guard let index = ids.firstIndex(of: id), ids.indices.contains(index + offset) else {
            return ids
        }
        return moved(ids, from: index, to: index + offset)
    }

    /// The ids with the one at `from` placed at `to`, as a drag ends.
    public static func moved(_ ids: [String], from: Int, to: Int) -> [String] {
        var ids = ids
        ids.insert(ids.remove(at: from), at: to)
        return ids
    }

    /// "Claude · Personal", or only the engine for an account without a name of its own.
    private static func name(_ account: EngineAccount) -> String {
        let engine = AccountText.engine(account.provider)
        return account.title == engine ? engine : "\(engine) · \(account.title)"
    }

    /// Checked and not signed out, in the user's order; else the first active account, so
    /// the meter stays.
    private static func shownAccounts(_ accounts: [EngineAccount], _ choice: UsageMeterChoice)
        -> [EngineAccount]
    {
        let shown = ordered(accounts, choice).filter {
            choice.shows($0) && $0.signedIn != false
        }
        return shown.isEmpty ? metered(accounts).filter(\.active).prefix(1).map { $0 } : shown
    }

    /// Accounts with limits to show: Claude's and Codex's, and any other that reported
    /// some; the engines added in B107 report tokens only.
    private static func metered(_ accounts: [EngineAccount]) -> [EngineAccount] {
        accounts.filter {
            [ProviderInfo.claude, "codex"].contains($0.provider) || !$0.limits.isEmpty
        }
    }

    private static func ordered(_ accounts: [EngineAccount], _ choice: UsageMeterChoice)
        -> [EngineAccount]
    {
        let accounts = metered(accounts)
        let named = choice.order.compactMap { id in accounts.first { $0.id == id } }
        return named + accounts.filter { !choice.order.contains($0.id) }
    }
}
