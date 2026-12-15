import CoreGraphics
import Foundation
import Testing

@testable import NestKit

private var utc: Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "UTC")!
    return calendar
}

/// 2026-10-06 12:00 UTC, a Tuesday.
private let tuesday = Date(timeIntervalSince1970: 1_791_288_000)

@MainActor
@Suite struct UsageTextTests {
    func window(_ utilization: Double, resets: Date?) -> LimitWindow {
        LimitWindow(utilization: utilization, resetsAt: resets, updatedAt: nil)
    }

    @Test func percentages() {
        #expect(UsageText.percent(window(0.304, resets: nil)) == "30%")
        #expect(UsageText.percent(nil) == "-")
    }

    @Test func resetTimesReadNaturally() {
        func reset(_ offset: TimeInterval) -> String {
            UsageText.reset(
                window(0.1, resets: tuesday.addingTimeInterval(offset)), now: tuesday,
                calendar: utc)
        }
        #expect(reset(6.5 * 3600) == "Resets 18:30")
        #expect(reset(6 * 24 * 3600 - 3 * 3600) == "Resets Mon 09:00")
        #expect(reset(9 * 24 * 3600) == "Resets 15 Oct")
        #expect(reset(-2 * 24 * 3600) == "Resets 4 Oct")
        #expect(UsageText.reset(nil, now: tuesday, calendar: utc) == "Not reported yet")
        #expect(
            UsageText.reset(window(0.1, resets: nil), now: tuesday, calendar: utc)
                == "Reset time not reported")
    }

    @Test func compactTokens() {
        #expect(
            [
                940, 1_499, 340_000, 1_200_000, 12_000_000, 999_999, 999_940_000, 999_960_000,
                1_500_000_000,
            ].map(UsageText.tokens) == [
                "940", "1k", "340k", "1.2M", "12M", "1M", "999.9M", "1B", "1.5B",
            ])
    }

    @Test func theStoreUsesItsCalendar() async throws {
        let api = FakeAPI()
        let usage = UsageStore(api: api, calendar: utc, now: { tuesday })
        try await usage.loadPeriod()
        #expect(usage.periodTitle == "October")
        let period = try #require(usage.period)
        let bars = usage.bars(period, split: UsageSplit(period.engines))
        #expect(bars.first?.tip == "Thu 1 Oct: 0 tokens, 0 chats")
    }
}

@MainActor
@Suite struct NotificationPolicyTests {
    func notice(_ kind: NoticeKind, session: String = "s1") -> Notice {
        Notice(kind: kind, sessionID: session, repo: "todo-ui", title: "Dark mode", text: "Done")
    }

    @Test func preferencesChooseKinds() {
        var preferences = NotificationPreferences()
        let kinds: [NoticeKind] = [
            .needsApproval, .question, .reviewReady, .failed, .finished, .ciFailed,
            .readyToMerge, .stuck, .pixieReport,
        ]
        #expect(kinds.allSatisfy(preferences.wants))
        #expect(!preferences.wants(.unknown))
        for (kind, toggle) in zip(kinds, NotificationPreferences.toggles) {
            preferences[keyPath: toggle.path] = false
            #expect(!preferences.wants(kind), "\(toggle.title)")
        }
        #expect(preferences.sound == false)
        // Review comments follow the Approvals toggle (B101).
        var approvalsOnly = NotificationPreferences()
        #expect(approvalsOnly.wants(.reviewComments))
        approvalsOnly.approvals = false
        #expect(!approvalsOnly.wants(.reviewComments))
    }

    @Test func togglesUseTheIPhonesNames() {
        #expect(
            NotificationPreferences.toggles.map(\.title) == [
                "Approvals", "Questions", "Work ready for review", "Agent errors",
                "Finished turns", "Pull request checks failed", "Pull requests ready to merge",
                "Chats that look stuck", "Pixie reports",
                "Pixies waiting on you", "Usage limit pauses", "Sound",
            ])
    }

    @Test func pullRequestNoticesAreRead() {
        for (name, kind) in [
            ("ci_failed", NoticeKind.ciFailed), ("ready_to_merge", .readyToMerge),
            ("review_comments", .reviewComments),
        ] {
            let event = Fixture.event(
                EventType.notify,
                #"{"kind": "\#(name)", "session_id": "s1", "repo": "r", "title": "t", "text": "x"}"#
            )
            #expect(
                event.body
                    == .notify(
                        Notice(kind: kind, sessionID: "s1", repo: "r", title: "t", text: "x")))
        }
    }

    @Test func buildsTheNotification() {
        var preferences = NotificationPreferences()
        preferences.sound = true
        let content = NotificationPolicy.content(
            for: notice(.reviewReady), preferences: preferences, visibleChats: ["other"])
        #expect(
            content
                == NotificationContent(
                    title: "todo-ui · Dark mode", body: "Done", sessionID: "s1",
                    project: "todo-ui", playsSound: true))
    }

    @Test func skipsVisibleChatsAndSwitchedOffKinds() {
        var preferences = NotificationPreferences()
        #expect(
            NotificationPolicy.content(
                for: notice(.failed), preferences: preferences, visibleChats: ["s1"]) == nil)
        preferences.errors = false
        #expect(
            NotificationPolicy.content(
                for: notice(.failed), preferences: preferences, visibleChats: []) == nil)
    }

    /// A chat on screen posts no notification, so VoiceOver must say it instead, and only
    /// then: an off-screen chat's notification already speaks.
    @Test func onlyAChatOnScreenIsAnnounced() {
        var preferences = NotificationPreferences()
        #expect(
            NotificationPolicy.announcement(
                for: notice(.finished), preferences: preferences, visibleChats: ["s1"])
                == "Dark mode: Done")
        #expect(
            NotificationPolicy.announcement(
                for: notice(.finished), preferences: preferences, visibleChats: ["other"]) == nil)
        preferences.finished = false
        #expect(
            NotificationPolicy.announcement(
                for: notice(.finished), preferences: preferences, visibleChats: ["s1"]) == nil)
    }

    @Test func pixieChatsNotifyUnderThePixiesName() {
        var pixie = notice(.needsApproval)
        pixie.repo = "pixie:p1"
        let preferences = NotificationPreferences()
        let known = NotificationPolicy.content(
            for: pixie, preferences: preferences, visibleChats: [],
            pixies: [Fixture.decode(Pixie.self, "pixie")])
        #expect(known?.title == "Tester · Dark mode")
        #expect(known?.sessionID == "s1")
        let unknown = NotificationPolicy.content(
            for: pixie, preferences: preferences, visibleChats: [])
        #expect(unknown?.title == "Pixie · Dark mode")
    }

    @Test func visibleChatsAreTheFocusedWorkspacesPanes() async throws {
        let api = FakeAPI()
        let app = AppStore(api: api, store: MemoryStore())
        #expect(NotificationPolicy.visibleChats(app: app, windowFocused: true).isEmpty)
        try await app.loadRepos()
        let size = CGSize(width: 1200, height: 800)
        app.update { state in
            state.openChat("a", in: size)
            state.openChat("b", in: size)
        }
        #expect(NotificationPolicy.visibleChats(app: app, windowFocused: true) == ["a", "b"])
        #expect(NotificationPolicy.visibleChats(app: app, windowFocused: false).isEmpty)
        app.update { $0.layout.toggleMaximize("b") }
        #expect(NotificationPolicy.visibleChats(app: app, windowFocused: true) == ["b"])
        app.update { $0.view = .board }
        #expect(NotificationPolicy.visibleChats(app: app, windowFocused: true).isEmpty)
    }

    /// A pixie's call counts as seen only in the chat the user focused, not in any pane on
    /// screen (B114, user 2026-11-02).
    @Test func focusedChatIsTheFocusedPaneOnly() async throws {
        let api = FakeAPI()
        let app = AppStore(api: api, store: MemoryStore())
        try await app.loadRepos()
        let size = CGSize(width: 1200, height: 800)
        app.update { state in
            state.openChat("a", in: size)
            state.openChat("b", in: size)
            state.focusPane("a")
        }
        func focused(_ windowFocused: Bool = true) -> String? {
            NotificationPolicy.focusedChat(
                app: app, pixies: [], pixiesOpen: false, windowFocused: windowFocused)
        }
        #expect(focused() == "a")
        #expect(focused(false) == nil)
        app.update { $0.focusPane("b") }
        #expect(focused() == "b")
        app.update { $0.view = .board }
        #expect(focused() == nil)
    }

    @Test func dockBadge() {
        #expect(NotificationPolicy.badge(pending: 0) == nil)
        #expect(NotificationPolicy.badge(pending: 3) == "3")
    }
}
