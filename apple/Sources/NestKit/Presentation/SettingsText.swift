import Foundation

/// The words and numbers of Settings > General > Storage (B81).
public enum StorageText {
    /// "540 bytes", "12 KB", "820 MB", "1.4 GB"; in thousands, as Finder counts.
    public static func bytes(_ count: Int) -> String {
        let value = Double(count)
        switch count {
        case ..<1_000: return "\(count) bytes"
        case ..<1_000_000: return "\(Int((value / 1_000).rounded())) KB"
        case ..<1_000_000_000: return "\(Int((value / 1_000_000).rounded())) MB"
        default: return String(format: "%.1f GB", value / 1_000_000_000)
        }
    }

    public enum Part: Sendable, Hashable, CaseIterable {
        case chats, attachments, artifacts, engines, backups, logs, app, other

        public var name: String {
            switch self {
            case .chats: "Chats"
            case .attachments: "Attachments"
            case .artifacts: "Artifacts"
            case .engines: "Engines"
            case .backups: "Backups"
            case .logs: "Logs"
            case .app: "Nest itself"
            case .other: "Other"
            }
        }

        /// What the part holds, shown while the pointer rests on its name (B173).
        public var help: String? {
            switch self {
            case .app: "The background service and the Python it runs on. Nest needs it to run."
            case .other:
                "The shared browser's profile, your pixies' files and the General chats' folder."
            default: nil
            }
        }
    }

    /// Each part's share of the total, for the space used bar; none while it is empty.
    public static func shares(_ usage: StorageUsage) -> [(part: Part, share: Double)] {
        guard usage.totalBytes > 0 else { return [] }
        let total = Double(usage.totalBytes)
        return parts(usage).map { ($0.part, Double($0.bytes) / total) }
    }

    /// A share as a whole percent: "<1%" above zero but under 1%, "0%" at zero.
    public static func share(_ share: Double) -> String {
        if share > 0 && share < 0.01 {
            return "<1%"
        }
        return "\(Int((share * 100).rounded()))%"
    }

    /// The ledger's lines (B86): each part with its size and share, all of them even at zero.
    public static func ledger(_ usage: StorageUsage) -> [(part: Part, size: String, share: String)]
    {
        let total = Double(usage.totalBytes)
        return parts(usage).map { part, bytes in
            (part, Self.bytes(bytes), share(total > 0 ? Double(bytes) / total : 0))
        }
    }

    /// The bar's segments at a width: parts above zero, `gap` apart, none narrower than
    /// `minimum`; the largest takes what the others leave, so they fill the width exactly.
    public static func segments(
        _ shares: [(part: Part, share: Double)], width: Double, gap: Double, minimum: Double
    ) -> [(part: Part, width: Double)] {
        let shown = shares.filter { $0.share > 0 }
        guard let largest = shown.max(by: { $0.share < $1.share })?.part else { return [] }
        let available = width - gap * Double(shown.count - 1)
        let others = shown.filter { $0.part != largest }
            .map { ($0.part, max(minimum, $0.share * available)) }
        let rest = available - others.reduce(0) { $0 + $1.1 }
        return shown.map { item in
            (item.part, others.first { $0.0 == item.part }?.1 ?? rest)
        }
    }

    private static func parts(_ usage: StorageUsage) -> [(part: Part, bytes: Int)] {
        [
            (.chats, usage.chatsBytes), (.attachments, usage.attachmentsBytes),
            (.artifacts, usage.artifactsBytes), (.engines, usage.enginesBytes),
            (.backups, usage.backupsBytes), (.logs, usage.logsBytes), (.app, usage.appBytes),
            (.other, usage.otherBytes),
        ]
    }

    /// Archive chats idle for: Never, 1, 2, 3, 7, 30 or 90 days.
    public static let archiveChoices: [Int?] = [nil, 1, 2, 3, 7, 30, 90]

    /// "Never", "1 day", "30 days".
    public static func archiveLabel(_ days: Int?) -> String {
        switch days {
        case nil: "Never"
        case 1: "1 day"
        case let days?: "\(days) days"
        }
    }

    /// Where an attachment came from: its chat, or none any more.
    public static func source(of attachment: LargeAttachment) -> String {
        attachment.sessionTitle ?? (attachment.sessionID == nil ? "No chat" : "Untitled chat")
    }
}

/// The choices of Settings > Pixies (B81).
public enum PixieSettingsText {
    public static let maxRunningChoices = [1, 2, 3, 5]
    public static let maxPerDayChoices = [3, 5, 10, 20]
    public static let habitUsageChoices = [70, 80, 90, 100]

    /// The hover text of the rows of "New pixies start with" and Habits (B173).
    public static let modelHelp =
        "The Claude model a new pixie runs on. Each pixie can change its own."
    public static let autonomyHelp = "What a new pixie may do with the chats in your projects."
    public static let projectFilesHelp =
        "Whether a new pixie may edit your projects, only read them, or work only in its own folder."
    public static let maxRunningHelp =
        "The most chats one pixie may have running at the same time."
    public static let maxPerDayHelp = "The most chats one pixie may start in a day."
    public static let habitUsageHelp =
        "Counts your 5-hour and weekly Claude limits. If either is over this, the habit skips that run."

    /// The choices, with a value the daemon holds that is not one of them, in order.
    public static func choices(_ base: [Int], including value: Int?) -> [Int] {
        guard let value, !base.contains(value) else { return base }
        return (base + [value]).sorted()
    }
}

/// The words of Settings > Accounts (B81, B98).
public enum AccountText {
    /// "Claude", "Codex", the other known engines' names (B107), else the engine's name
    /// capitalized.
    public static func engine(_ provider: String) -> String {
        switch provider {
        case ProviderInfo.claude: "Claude"
        case "codex": "Codex"
        case "opencode": "OpenCode"
        case "gemini": "Gemini CLI"
        case "cursor": "Cursor agent"
        case "copilot": "Copilot CLI"
        case "antigravity": "Antigravity"
        case "grok": "Grok Build"
        case "local": "Local models"
        default: provider.capitalized
        }
    }

    /// The row's line under the title: the plan, then the email unless it is the title.
    public static func detail(_ account: EngineAccount) -> String? {
        let email = account.email.flatMap { $0.isEmpty || $0 == account.title ? nil : $0 }
        let parts = [account.plan, email].compactMap { $0 }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    /// Where a sign-in that started goes on: Claude Code's own login runs in a terminal
    /// (B162), Codex's page in the browser.
    public static func finishSignIn(_ provider: String) -> String {
        provider == "claude" ? "Finish in the terminal" : "Finish in the browser"
    }

    /// The login in a word; "Not checked" while the engine could not be asked. Signed out
    /// is optional while local models run chats (B106).
    public static func state(_ account: EngineAccount, optional: Bool = false) -> String {
        switch account.signedIn {
        case true: "Signed in"
        case false: optional ? LocalModelText.notSignedIn : "Signed out"
        case nil: "Not checked"
        }
    }

    /// The hover text on Claude's and Codex's section titles (B173).
    public static let pickAccountHelp =
        "Chats run on the selected account. Pick another to switch."

    /// "5 hour 64% · 23:40"; a window past its reset, or without a reset time, has no time.
    public static func limitLine(_ limit: AccountLimit, now: Date, calendar: Calendar) -> String {
        let window = limit.window
        let line = "\(limit.label) \(UsageText.percent(window))"
        guard let date = window.resetsAt else { return line }
        return "\(line) · \(UsageText.resetTime(date, now: now, calendar: calendar))"
    }

    /// Claude Code's limit reset (B161): the row, its button and what the button asks.
    public static let limitResetRow = "Limit reset"
    public static let limitResetAction = "Reset in Terminal"
    public static let limitResetMessage =
        "Claude Code opens in a terminal on your computer and runs /limit-reset, which uses this account's limit reset if it has one."
    public static let limitResetOpened = "Claude Code opened in a terminal"

    public static func limitResetTitle(_ account: EngineAccount) -> String {
        "Use the limit reset on \(account.title)?"
    }

    /// "Banked resets", with the count available when there are any.
    public static func bankedResetsTitle(_ available: Int) -> String {
        available > 0 ? "Banked resets \(available)" : "Banked resets"
    }

    public static func creditTitle(_ credit: BankedCredit) -> String {
        credit.title.flatMap { $0.isEmpty ? nil : $0 } ?? "Reset"
    }

    /// "expires 9 Nov"; nil when Codex gives no date.
    public static func creditExpiry(_ credit: BankedCredit, calendar: Calendar) -> String? {
        guard let date = credit.expiresAt else { return nil }
        let parts = calendar.dateComponents([.day, .month], from: date)
        return "expires \(parts.day!) \(UsageText.shortMonths[parts.month! - 1])"
    }

    /// What using a banked reset did, in plain words.
    public static func useOutcome(_ outcome: BankedResetOutcome) -> String {
        switch outcome {
        case .reset: "Limits reset"
        case .nothingToReset: "Nothing to reset yet"
        case .noCredit: "No banked resets left"
        case .alreadyRedeemed: "That reset was already used"
        case .unknown: "Could not use the reset"
        }
    }

    public static func githubState(_ state: GitHubLoginState) -> String {
        switch state {
        case .signedIn: "Signed in"
        case .signedOut: "Signed out"
        case .unavailable: "gh is not installed"
        case .unknown: "Unknown"
        }
    }
}
