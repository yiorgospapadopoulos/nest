import Foundation
import Testing

@testable import NestKit

private let now = Fixture.date("2026-10-14T12:00:00Z")

private var utc: Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = .gmt
    return calendar
}

@MainActor @Suite struct QuietHoursTests {
    private func store(_ quiet: JSONValue?) async throws -> (NotificationRulesStore, FakeAPI) {
        let api = FakeAPI()
        api.set {
            $0.notificationRules = NotificationRules(
                fields: quiet.map { ["quiet_hours": $0] } ?? [:])
        }
        let store = NotificationRulesStore(api: api)
        try await store.load()
        return (store, api)
    }

    @Test func readsTheHoursAsMinutesOfTheDay() async throws {
        let (store, _) = try await store(
            .object(["start": .string("18:00"), "end": .string("06:00")]))
        let quiet = try #require(store.rules?.quietHours)
        #expect(quiet == QuietHours(start: 18 * 60, end: 6 * 60))
    }

    @Test func turnsOnAndOffAndKeepsTheLastGoodHours() async throws {
        let (store, api) = try await store(nil)
        #expect(store.rules?.quietHours == nil)
        try await store.setQuietHours(.standard)
        let saved = api.state.withLock { $0.notificationRules.fields["quiet_hours"] }
        #expect(saved == .object(["start": .string("22:00"), "end": .string("07:00")]))
        // The daemon refuses hours of no length, so they are never sent.
        try await store.setQuietHours(QuietHours(start: 60, end: 60))
        #expect(store.rules?.quietHours == .standard)
        try await store.setQuietHours(nil)
        #expect(store.rules?.quietHours == nil)
    }
}

@Suite struct PerformancePlotsTests {
    private func metric(
        _ id: String, _ label: String, _ value: Double?, previous: Double? = nil
    ) -> PerfMetric {
        PerfMetric(
            id: id, label: label, value: value, unit: .count,
            text: value.map { "\(Int($0))" } ?? "-",
            previous: previous)
    }

    @Test func aNumberHasOneRowWithItsEnginesInTheHover() {
        let rows = PerfRow.rows([
            metric("reply", "First reply", 2), metric("reply_codex", "First reply, Codex", 3),
            metric("reply_grok", "First reply, Grok", nil), metric("turn", "Typical turn", 48),
        ])
        #expect(rows.map(\.label) == ["First reply", "Typical turn"])
        #expect(rows.map(\.help) == ["Codex 3", nil])
    }

    @Test func thisRunStaysOnTheTrack() {
        #expect(PerfPlots.runPlace(metric("a", "A", 10, previous: 10)) == 0.5)
        #expect(PerfPlots.runPlace(metric("a", "A", 900, previous: 10)) == 0.94)
        #expect(PerfPlots.runPlace(metric("a", "A", 0, previous: 10)) == 0.06)
        #expect(PerfPlots.runPlace(metric("a", "A", 5, previous: 0)) == 0.94)
        #expect(PerfPlots.runPlace(metric("a", "A", 5)) == nil)
    }

    @Test func theContextsBandsKeepApartAndLeaveOutEmptyParts() throws {
        var section = PerfSection(id: "context", title: "Context cost")
        section.metrics = [
            metric("total", "New chat context", 1_000), metric("tools", "Tools", 990),
            metric("skills", "Skills", 10), metric("memory", "Memory files", 0),
        ]
        let flow = try #require(ContextFlow(section))
        #expect(flow.bands.map(\.id) == ["tools", "skills"])
        let (tools, skills) = (flow.bands[0], flow.bands[1])
        #expect(abs(tools.start + tools.thickness - skills.start) < 0.001)
        // Room for a line of words each.
        #expect(skills.middle - tools.middle >= 16)
        #expect(skills.end + skills.thickness <= flow.height)
        #expect(!flow.shows(section.metrics[3]))
        section.metrics = [metric("total", "New chat context", nil)]
        #expect(ContextFlow(section) == nil)
    }
}

@MainActor @Suite struct ArtifactSettingsStoreTests {
    @Test func aRefusedChangeGoesBack() async throws {
        let api = FakeAPI()
        let store = ArtifactSettingsStore(api: api)
        try await store.load()
        let asks = try #require(store.settings?.ask)
        try await store.update { $0.ask.toggle() }
        #expect(store.settings?.ask == !asks)
        api.fail("updateArtifactSettings")
        await #expect(throws: APIError.self) { try await store.update { $0.ask.toggle() } }
        #expect(store.settings?.ask == !asks)
    }
}
