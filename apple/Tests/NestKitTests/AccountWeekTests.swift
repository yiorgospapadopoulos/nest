import Foundation
import Testing

@testable import NestKit

/// A two-day week as the daemon sends it: two Claude accounts with some tokens from before Nest
/// kept the account, one Codex account with the same, Gemini without accounts and a local model.
private func week(accounts: Bool = true) -> UsagePeriod {
    let byAccount = """
        , "accounts": [
          {"provider": "claude", "id": "c1", "tokens": 600},
          {"provider": "claude", "id": null, "tokens": 50},
          {"provider": "codex", "id": "x1", "tokens": 100},
          {"provider": "codex", "id": null, "tokens": 150},
          {"provider": "gemini", "id": null, "tokens": 70}]
        """
    let totals = """
        {"input_tokens": 0, "output_tokens": 0, "cache_creation_input_tokens": 0,
         "cache_read_input_tokens": 0, "total": 1000}
        """
    return Fixture.decode(
        UsagePeriod.self,
        json: """
            {"unit": "week", "start": "2026-10-12", "end": "2026-10-13", "current": true,
             "sessions": 5, "tokens": \(totals), "subagents": \(totals), "projects": [],
             "probes": {"count": 0, "tokens": 0},
             "bars": [
              {"start": "2026-10-12T00:00:00Z", "tokens": 620, "sessions": 3,
               "parts": [{"provider": "claude", "model": "opus", "tokens": 450},
                         {"provider": "claude", "model": "haiku", "tokens": 100},
                         {"provider": "gemini", "model": "pro", "tokens": 70}]},
              {"start": "2026-10-13T00:00:00Z", "tokens": 380, "sessions": 2,
               "parts": [{"provider": "claude", "model": "opus", "tokens": 100},
                         {"provider": "codex", "model": "gpt", "tokens": 250},
                         {"provider": "local", "model": "qwen3-4b", "tokens": 30}]}],
             "engines": [
              {"provider": "claude", "tokens": 650, "sessions": 3, "models": [
                {"model": "opus", "label": "Opus 5.5", "tokens": 550},
                {"model": "haiku", "label": "Haiku 5.5", "tokens": 100}]},
              {"provider": "codex", "tokens": 250, "sessions": 1, "models": [
                {"model": "gpt", "label": "GPT-5.5", "tokens": 250}]},
              {"provider": "gemini", "tokens": 70, "sessions": 1, "models": [
                {"model": "pro", "label": "Gemini 3 Pro", "tokens": 70}]},
              {"provider": "local", "tokens": 30, "sessions": 1, "models": [
                {"model": "qwen3-4b", "label": "qwen3-4b", "tokens": 30}]}]
             \(accounts ? byAccount : "")}
            """)
}

@Suite struct AccountWeekTests {
    static let known = [
        Fixture.account("c1", title: "Personal"),
        Fixture.account("c2", title: "Work"),
        Fixture.account("x1", "codex", title: "Codex"),
    ]

    /// Tokens without an account belong to the engine's only account, and to none of several.
    @Test func tokensWithoutAnAccount() throws {
        let week = try #require(AccountWeek(week(), accounts: Self.known))
        #expect(week.account("c1") == 600)
        #expect(week.account("c2") == 0)
        #expect(week.account("x1") == 250)
        #expect(week.engine("gemini") == 70)
        #expect(week.localModel("qwen3-4b") == 30)
    }

    @Test func anOlderDaemonSendsNoAccounts() throws {
        let week = try #require(AccountWeek(week(accounts: false), accounts: Self.known))
        #expect(week.account("c1") == 0)
    }

    @Test func aRowShowsTheFiveHourAndWeeklyWindowsOnly() {
        var fable = Fixture.limit("Fable weekly", 10_080, 0.7, resetsIn: 40)
        fable.scope = "Fable"
        let limits = [
            Fixture.limit("Weekly", 10_080, 0.9, resetsIn: 40), fable,
            Fixture.limit("5 hour", 300, 0.2, resetsIn: 2),
        ]
        #expect(AccountText.mainLimits(limits).map(\.label) == ["5 hour", "Weekly"])
        #expect(AccountText.mainLimits([]).isEmpty)
    }
}
