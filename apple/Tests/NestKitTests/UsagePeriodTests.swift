import Foundation
import Testing

@testable import NestKit

private var utc: Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "UTC")!
    return calendar
}

/// 2026-10-17 12:00 UTC, a Saturday.
private let saturday = Date(timeIntervalSince1970: 1_792_238_400)

private func date(_ text: String) -> Date {
    try! Date.ISO8601FormatStyle().parse(text)
}

@Suite struct UsagePeriodModelTests {
    @Test func decodesThePeriod() {
        let period = Fixture.usagePeriod
        #expect(period.unit == .month)
        #expect(period.start == CalendarDay(year: 2026, month: 10, day: 1))
        #expect(period.end == CalendarDay(year: 2026, month: 10, day: 31))
        #expect(period.current)
        #expect(period.sessions == 74)
        #expect(period.tokens.total == 15_006_600)
        #expect(period.subagents.total == 1_600_000)
        #expect(period.bars.count == 31)
        #expect(
            period.bars[5]
                == PeriodBar(start: date("2026-10-06T00:00:00Z"), tokens: 1_060_000, sessions: 4))
        #expect(
            period.projects[3] == ProjectTokens(name: "Pixies", tokens: 1_120_000, pixies: true))
        #expect(period.probes == ProbeTotals(count: 12, tokens: 5_000))
    }

    @Test func barsKeepTheirOffset() {
        let json = #"{"start": "2026-10-01T00:00:00+03:00", "tokens": 5, "sessions": 1}"#
        let bar = Fixture.decode(PeriodBar.self, json: json)
        #expect(bar.start == date("2026-09-30T21:00:00Z"))
    }

    @Test func unitsAreTheQueryWords() {
        #expect(UsageUnit.allCases.map(\.rawValue) == ["day", "week", "month", "year"])
        #expect(UsageUnit.allCases.map(\.title) == ["Day", "Week", "Month", "Year"])
    }
}

@Suite struct UsagePeriodTextTests {
    func start(_ text: String, _ unit: UsageUnit) -> Date {
        UsageText.periodStart(of: date(text), unit: unit, calendar: utc)
    }

    @Test func periodsStartOnTheirFirstDay() {
        #expect(start("2026-10-17T12:00:00Z", .day) == date("2026-10-17T00:00:00Z"))
        // Weeks start on Monday, also from a Sunday.
        #expect(start("2026-10-17T12:00:00Z", .week) == date("2026-10-12T00:00:00Z"))
        #expect(start("2026-10-18T23:00:00Z", .week) == date("2026-10-12T00:00:00Z"))
        #expect(start("2026-10-12T00:00:00Z", .week) == date("2026-10-12T00:00:00Z"))
        #expect(start("2026-10-17T12:00:00Z", .month) == date("2026-10-01T00:00:00Z"))
        #expect(start("2026-10-17T12:00:00Z", .year) == date("2026-01-01T00:00:00Z"))
    }

    @Test func periodsMoveByTheirUnit() {
        func shifted(_ text: String, _ unit: UsageUnit, _ count: Int) -> Date {
            UsageText.shift(date(text), unit: unit, by: count, calendar: utc)
        }
        #expect(shifted("2026-10-17T00:00:00Z", .day, -1) == date("2026-10-16T00:00:00Z"))
        #expect(shifted("2026-10-12T00:00:00Z", .week, -2) == date("2026-09-28T00:00:00Z"))
        #expect(shifted("2026-01-01T00:00:00Z", .month, -1) == date("2025-12-01T00:00:00Z"))
        #expect(shifted("2026-01-01T00:00:00Z", .year, 1) == date("2027-01-01T00:00:00Z"))
    }

    @Test func titles() {
        func title(_ text: String, _ unit: UsageUnit) -> String {
            UsageText.periodTitle(
                start: start(text, unit), unit: unit, now: saturday, calendar: utc)
        }
        #expect(title("2026-10-17T08:00:00Z", .day) == "Today")
        #expect(title("2026-10-16T08:00:00Z", .day) == "Fri 16 Oct")
        #expect(title("2026-10-17T08:00:00Z", .week) == "12 to 18 Oct")
        #expect(title("2026-10-01T08:00:00Z", .week) == "28 Sep to 4 Oct")
        #expect(title("2026-10-17T08:00:00Z", .month) == "October")
        #expect(title("2025-10-17T08:00:00Z", .month) == "October 2025")
        #expect(title("2026-10-17T08:00:00Z", .year) == "2026")
    }

    @Test func barTips() {
        func tip(_ text: String, _ unit: UsageUnit, tokens: Int = 3_400_000, sessions: Int = 12)
            -> String
        {
            UsageText.barTip(
                PeriodBar(start: date(text), tokens: tokens, sessions: sessions), unit: unit,
                calendar: utc)
        }
        #expect(tip("2026-10-14T00:00:00Z", .month) == "Wed 14 Oct: 3.4M tokens, 12 chats")
        #expect(tip("2026-10-14T00:00:00Z", .week) == "Wed 14 Oct: 3.4M tokens, 12 chats")
        #expect(tip("2026-10-14T14:00:00Z", .day, sessions: 1) == "14:00: 3.4M tokens, 1 chat")
        #expect(
            tip("2026-10-01T00:00:00Z", .year, tokens: 0, sessions: 0)
                == "October: 0 tokens, 0 chats")
    }

    @Test func barLabels() {
        func labels(_ texts: [String], _ unit: UsageUnit) -> [String] {
            texts.map { UsageText.barLabel(date($0), unit: unit, calendar: utc) }
        }
        #expect(labels(["2026-10-14T06:00:00Z", "2026-10-14T07:00:00Z"], .day) == ["6", ""])
        #expect(labels(["2026-10-14T00:00:00Z"], .week) == ["Wed"])
        #expect(labels(["2026-10-08T00:00:00Z", "2026-10-09T00:00:00Z"], .month) == ["8", ""])
        #expect(labels(["2026-10-01T00:00:00Z"], .year) == ["Oct"])
    }

    @Test func shares() {
        #expect(UsageText.share(89, of: 100) == "89%")
        #expect(UsageText.share(7, of: 1_000) == "0.7%")
        #expect(UsageText.share(1, of: 10_000) == "0.01%")
        #expect(UsageText.share(1, of: 1_000_000) == "<0.01%")
        #expect(UsageText.share(0, of: 100) == "0%")
        #expect(UsageText.share(5, of: 0) == "0%")
    }

    @Test func chats() {
        #expect(UsageText.chats(1) == "1 chat")
        #expect(UsageText.chats(74) == "74 chats")
    }

    @Test func probes() {
        #expect(
            UsageText.probes(ProbeTotals(count: 12, tokens: 5_000))
                == "12 usage checks, 5k tokens, not counted above")
        #expect(
            UsageText.probes(ProbeTotals(count: 1, tokens: 400))
                == "1 usage check, 400 tokens, not counted above")
        #expect(UsageText.probes(ProbeTotals(count: 340, tokens: 0)) == "340 usage checks, free")
        #expect(UsageText.probes(ProbeTotals(count: 0, tokens: 0)) == nil)
    }
}

/// Who used what (B177.8.9): the same rules as the web's usageSplit.ts.
@Suite struct UsageSplitTests {
    private let claude = EngineTokens(
        provider: "claude", tokens: 90, sessions: 2,
        models: [
            ModelTokens(model: "claude-opus-5-5", label: "Opus 5.5", tokens: 60),
            ModelTokens(model: "claude-haiku-5-5", label: "Haiku 5.5", tokens: 20),
            ModelTokens(model: nil, label: nil, tokens: 10),
        ])
    private let codex = EngineTokens(
        provider: "codex", tokens: 10, sessions: 1,
        models: [ModelTokens(model: nil, label: nil, tokens: 10)])

    private func bar(_ tokens: Int, _ parts: [UsagePart]?) -> PeriodBar {
        PeriodBar(start: saturday, tokens: tokens, sessions: 1, parts: parts)
    }

    @Test func modelsAreShadesOfTheirEngine() {
        let split = UsageSplit([claude, codex])
        #expect(split.engines.map(\.title) == ["Claude", "Codex"])
        #expect(
            split.engines[0].models.map(\.label) == ["Opus 5.5", "Haiku 5.5", "Model not known"])
        #expect(split.engines[0].models.map(\.shade) == [1, 0.66, 0.42])
        // Not one model known, as before the update: the engine alone.
        #expect(split.engines[1].models.isEmpty)
    }

    @Test func aBarStacksItsEnginesInThePeriodsOrder() {
        let split = UsageSplit([claude, codex])
        let blocks = split.blocks(
            bar(
                40,
                [
                    UsagePart(provider: "codex", model: nil, tokens: 10),
                    UsagePart(provider: "claude", model: "claude-opus-5-5", tokens: 10),
                    UsagePart(provider: "claude", model: "claude-haiku-5-5", tokens: 20),
                ]))
        #expect(blocks.map(\.provider) == ["claude", "codex"])
        #expect(blocks.map(\.tokens) == [30, 10])
        #expect(blocks[0].shades.map(\.opacity) == [1, 0.66])
        // An older daemon does not say whose the tokens are: one plain block, never none.
        #expect(split.blocks(bar(40, nil)).map(\.provider) == [nil])
        #expect(split.blocks(bar(0, nil)).isEmpty)
    }
}

@Suite struct UsageBreakdownTests {
    /// A daemon before B177.8.9: no engines, pixies or chats.
    @Test func splitsAnOlderDaemonsPeriod() {
        let breakdown = UsageBreakdown(Fixture.usagePeriod)
        #expect(
            breakdown.chats == [
                .init(label: "Your chats", value: "13.4M"),
                .init(label: "Subagents", value: "1.6M"),
            ])
        #expect(
            breakdown.kinds == [
                .init(label: "Cache read", value: "12.1M"),
                .init(label: "Cache write", value: "2.8M"),
                .init(label: "Output", value: "105k"),
                .init(label: "Input", value: "2k"),
            ])
        #expect(
            breakdown.projects.map(\.name) == [
                "DEMO", "Todo-ui", "b59-live", "Pixies", "nest", "map-viewer", "Others (8)",
            ])
        #expect(
            breakdown.projects.map(\.value) == [
                "7.2M", "2.2M", "1.4M", "1.1M", "400k", "250k", "475k",
            ])
        #expect(breakdown.projects[0].fraction == 1)
        #expect(breakdown.projects.allSatisfy { $0.engines.isEmpty })
        #expect(breakdown.pixies.isEmpty)
        #expect(breakdown.probes == "12 usage checks, 5k tokens, not counted above")
    }

    @Test func pixiesAndChatsAddUpToTheTotal() {
        var period = Fixture.usagePeriod
        period.chats = 10_000_000
        period.pixies = (1...8).map {
            PixieTokens(id: "p\($0)", name: "Pixie \($0)", tokens: 100_000)
        }
        let breakdown = UsageBreakdown(period)
        // 15,006,600 less the chats' 10M and the pixies' 800k.
        #expect(breakdown.chats.map(\.value) == ["10M", "4.2M"])
        #expect(breakdown.pixies.count == 7)
        #expect(breakdown.pixies.last?.name == "Others (2)")
        #expect(breakdown.pixies.last?.value == "200k")
    }

    /// The rest folds engine by engine, in the period's order whatever each project lists first.
    @Test func othersKeepTheEnginesOrder() {
        var period = Fixture.usagePeriod
        period.engines = ["claude", "codex"].map {
            EngineTokens(provider: $0, tokens: 1, sessions: 1)
        }
        period.projects = (0..<8).map { index in
            let shares = [
                EngineShare(provider: "claude", tokens: 10 - index),
                EngineShare(provider: "codex", tokens: 1),
            ]
            return ProjectTokens(
                name: "p\(index)", tokens: 11 - index, pixies: false,
                engines: index == 6 ? shares.reversed() : shares)
        }
        let projects = UsageBreakdown(period).projects
        #expect(projects.count == 7)
        #expect(
            projects[6].engines == [
                EngineShare(provider: "claude", tokens: 7),
                EngineShare(provider: "codex", tokens: 2),
            ])
    }
}

@MainActor
@Suite struct UsagePeriodStoreTests {
    let api = FakeAPI()

    func store(now: Date = saturday) -> UsageStore {
        UsageStore(api: api, calendar: utc, now: { now })
    }

    @Test func loadsTheCurrentMonth() async throws {
        let usage = store()
        #expect(usage.unit == .month)
        #expect(usage.period == nil)

        try await usage.loadPeriod()

        #expect(api.calls == ["usagePeriod month 2026-10-01"])
        #expect(usage.periodTitle == "October")
        #expect(usage.period?.tokens.total == 15_006_600)
        #expect(!usage.canShowNext)
    }

    @Test func barsScaleToTheBusiestAndStopAtNow() async throws {
        let usage = store()
        try await usage.loadPeriod()
        let period = try #require(usage.period)
        let bars = usage.bars(period, split: UsageSplit(period.engines))
        #expect(bars.count == 31)
        #expect(bars[0].fraction == 0)
        #expect(bars[0].total == nil)
        #expect(bars[14].fraction == 1)
        #expect(bars[5].total == "1.1M")
        #expect(bars[5].tip == "Tue 6 Oct: 1.1M tokens, 4 chats")
        // Today's bar (the 17th) is the last one that is not in the future.
        #expect(bars[16].tip != nil)
        #expect(bars[17].tip == nil)
    }

    /// The popover's week leaves the period the page shows alone.
    @Test func theWeekIsItsOwn() async throws {
        let usage = store()
        try await usage.showPrevious()
        try await usage.loadWeek()
        #expect(usage.weekTitle == "12 to 18 Oct")
        #expect(usage.week?.start == CalendarDay(year: 2026, month: 10, day: 12))
        #expect(usage.unit == .month)
        #expect(usage.periodTitle == "September")
    }

    @Test func movesBetweenPeriodsButNotIntoTheFuture() async throws {
        let usage = store()
        try await usage.loadPeriod()
        try await usage.showNext()
        #expect(api.calls == ["usagePeriod month 2026-10-01"])

        try await usage.showPrevious()
        #expect(usage.periodTitle == "September")
        #expect(usage.canShowNext)
        #expect(usage.period?.start == CalendarDay(year: 2026, month: 9, day: 1))
        try await usage.showNext()
        #expect(usage.periodTitle == "October")
        #expect(
            api.calls.suffix(2) == ["usagePeriod month 2026-09-01", "usagePeriod month 2026-10-01"])
    }

    @Test func choosingAUnitShowsItsCurrentPeriod() async throws {
        let usage = store()
        try await usage.showPrevious()
        try await usage.choose(.week)
        #expect(usage.unit == .week)
        #expect(usage.periodTitle == "12 to 18 Oct")
        #expect(api.calls.last == "usagePeriod week 2026-10-12")
        try await usage.showPrevious()
        #expect(usage.periodTitle == "5 to 11 Oct")

        try await usage.choose(.day)
        #expect(usage.periodTitle == "Today")
        try await usage.showPrevious()
        #expect(usage.periodTitle == "Fri 16 Oct")

        try await usage.choose(.year)
        #expect(usage.periodTitle == "2026")
        try await usage.showPrevious()
        #expect(usage.periodTitle == "2025")
        #expect(api.calls.last == "usagePeriod year 2025-01-01")
    }

    @Test func theLastNavigationWins() async throws {
        let usage = store()
        async let first: Void = usage.showPrevious()
        async let second: Void = usage.showPrevious()
        _ = try await (first, second)
        #expect(usage.periodTitle == "August")
        #expect(usage.period?.start == CalendarDay(year: 2026, month: 8, day: 1))
    }

    @Test func showsLoadingWhileAPeriodLoads() async throws {
        let usage = store()
        let gate = AsyncStream<Void>.makeStream()
        api.set { $0.gates["usagePeriod"] = gate.stream }
        let task = Task { try await usage.loadPeriod() }
        await api.reached("usagePeriod")
        #expect(usage.isLoading)
        gate.continuation.finish()
        try await task.value
        #expect(!usage.isLoading)
        #expect(usage.period != nil)
    }

    @Test func aFailedLoadStopsLoading() async throws {
        let usage = store()
        api.fail("usagePeriod")
        await #expect(throws: APIError.self) { try await usage.loadPeriod() }
        #expect(!usage.isLoading)
        #expect(usage.period == nil)
    }
}
