import Foundation
import Observation

/// One column of the usage chart.
public struct UsageBarCell: Sendable, Hashable, Identifiable {
    /// Its place in the period.
    public let id: Int
    /// The name under it; empty for most hours and days of a month.
    public let label: String
    /// Its height, the busiest being 1.
    public let fraction: Double
    /// "3.4M"; nil without tokens.
    public let total: String?
    /// Its engines from the bottom up.
    public let blocks: [UsageSplit.Block]
    /// "Wed 14 Oct: 3.4M tokens, 12 chats"; nil for a bar after now.
    public let tip: String?
}

/// The tokens of a day, week, month or year at a time, this week's for the popover, and the
/// usage settings. The limits are the accounts' (B98).
@MainActor @Observable
public final class UsageStore {
    /// The shown period's numbers; nil while it loads.
    public private(set) var period: UsagePeriod?
    public private(set) var unit = UsageUnit.month
    /// The local start of the shown period, starting with the current one.
    public private(set) var shownStart: Date
    /// Period loads on their way.
    private var loads = 0
    /// This week's numbers, for the popover, whatever period the page shows; nil until read.
    public private(set) var week: UsagePeriod?
    /// The `[usage]` settings; nil until loaded.
    public private(set) var settings: UsageSettings?
    /// The latest `usage.warning` not dismissed yet, for the in-app notice (B81).
    public private(set) var warning: UsageWarning?

    /// Minutes between automatic refreshes (0 is off); nil until loaded.
    public var refreshMinutes: Int? { settings?.refreshMinutes }

    let api: any NestAPI
    public let now: @Sendable () -> Date
    let calendar: Calendar

    public init(
        api: any NestAPI, calendar: Calendar = .current,
        now: @escaping @Sendable () -> Date = { Date() }
    ) {
        self.api = api
        self.calendar = calendar
        self.now = now
        shownStart = UsageText.periodStart(of: now(), unit: .month, calendar: calendar)
    }

    public var isLoading: Bool { loads > 0 }

    public func loadPeriod() async throws {
        let shown = (unit, shownStart)
        loads += 1
        defer { loads -= 1 }
        let loaded = try await api.usagePeriod(unit: unit, date: day(shownStart))
        // A newer navigation may have moved on while this one loaded.
        if (unit, shownStart) == shown {
            period = loaded
        }
    }

    public func loadWeek() async throws {
        week = try await api.usagePeriod(unit: .week, date: day(weekStart))
    }

    private var weekStart: Date {
        UsageText.periodStart(of: now(), unit: .week, calendar: calendar)
    }

    private func day(_ date: Date) -> CalendarDay {
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        return CalendarDay(year: parts.year!, month: parts.month!, day: parts.day!)
    }

    /// Switches the chart to another unit, at its current period.
    public func choose(_ unit: UsageUnit) async throws {
        self.unit = unit
        try await show(UsageText.periodStart(of: now(), unit: unit, calendar: calendar))
    }

    /// Later periods than the current one are not shown.
    public var canShowNext: Bool {
        shownStart < UsageText.periodStart(of: now(), unit: unit, calendar: calendar)
    }

    public func showPrevious() async throws {
        try await show(UsageText.shift(shownStart, unit: unit, by: -1, calendar: calendar))
    }

    public func showNext() async throws {
        guard canShowNext else { return }
        try await show(UsageText.shift(shownStart, unit: unit, by: 1, calendar: calendar))
    }

    private func show(_ start: Date) async throws {
        shownStart = start
        period = nil
        try await loadPeriod()
    }

    /// "October", "12 to 18 Oct", "Today".
    public var periodTitle: String {
        UsageText.periodTitle(start: shownStart, unit: unit, now: now(), calendar: calendar)
    }

    /// "12 to 18 Oct", this week's.
    public var weekTitle: String {
        UsageText.periodTitle(start: weekStart, unit: .week, now: now(), calendar: calendar)
    }

    /// The columns of a period this store loaded.
    public func bars(_ period: UsagePeriod, split: UsageSplit) -> [UsageBarCell] {
        let peak = Double(max(period.bars.map(\.tokens).max() ?? 0, 1))
        let date = now()
        return period.bars.enumerated().map { index, bar in
            UsageBarCell(
                id: index,
                label: UsageText.barLabel(bar.start, unit: period.unit, calendar: calendar),
                fraction: Double(bar.tokens) / peak,
                total: bar.tokens > 0 ? UsageText.tokens(bar.tokens) : nil,
                blocks: split.blocks(bar),
                tip: bar.start > date
                    ? nil : UsageText.barTip(bar, unit: period.unit, calendar: calendar))
        }
    }

    public func loadSettings() async throws {
        settings = try await api.usageSettings()
    }

    public func setRefreshMinutes(_ minutes: Int) async throws {
        try await changeSettings { $0.refreshMinutes = minutes }
    }

    /// The warning level in percent, or nil to turn the warning off.
    public func setWarnPercent(_ percent: Int?) async throws {
        try await changeSettings { $0.warnPercent = percent }
    }

    public func setWarnNotify(_ notify: Bool) async throws {
        try await changeSettings { $0.warnNotify = notify }
    }

    /// Shows the change at once and restores the old settings if the daemon refuses it. The
    /// whole section is sent, so it is read first when it was not yet.
    private func changeSettings(_ change: (inout UsageSettings) -> Void) async throws {
        if settings == nil {
            try await loadSettings()
        }
        guard let previous = settings else { return }
        var changed = previous
        change(&changed)
        settings = changed
        do {
            settings = try await api.updateUsageSettings(changed)
        } catch {
            settings = previous
            throw error
        }
    }

    /// Whether a usage warning should also be a notification on this Mac: the setting as
    /// last read, read now when it was not yet.
    public func warningNotifies() async -> Bool {
        if settings == nil {
            try? await loadSettings()
        }
        return settings?.warnNotify ?? false
    }

    public func dismissWarning() {
        warning = nil
    }

    /// "You have used 82% of your 5 hour limit. Resets 18:30."
    public func warningText(_ warning: UsageWarning) -> String {
        UsageText.warning(warning, now: now(), calendar: calendar)
    }

    public func apply(_ event: Event) {
        if case .usageWarning(let warning) = event.body {
            self.warning = warning
        }
    }
}
