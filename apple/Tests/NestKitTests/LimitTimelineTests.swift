import Foundation
import Testing

@testable import NestKit

private var utc: Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "UTC")!
    return calendar
}

/// Saturday 12 December 2026, 14:05 UTC.
private let now = try! Date.ISO8601FormatStyle().parse("2026-12-12T14:05:00Z")

/// The same cases as the web's limitTimeline.test.ts, so the two keep the same rules.
@Suite struct LimitTimelineTests {
    private func window(
        _ used: Double, resetsIn hours: Double?, minutes: Int = 10_080, label: String = "Weekly",
        reset: Bool = false, scope: String? = nil
    ) -> LimitWindow {
        LimitWindow(
            utilization: used, resetsAt: hours.map { now + $0 * 3_600 }, minutes: minutes,
            label: label, reset: reset, scope: scope)
    }

    private func warning(_ window: LimitWindow) -> String? {
        LimitTimeline.warning(window, now: now, calendar: utc)
    }

    private func resetText(_ window: LimitWindow) -> String {
        LimitTimeline.resetText(window, now: now, calendar: utc)
    }

    @Test func saysWhenAWindowRunsOutAtItsPace() {
        // Five of seven days gone and 88% used: full after 5 / 0.88 days, in about 16 hours.
        let full = window(0.88, resetsIn: 48)
        #expect(warning(full) == "12% left, full around Sun 06:26")
        #expect(
            LimitTimeline.shortWarning(full, now: now, calendar: utc) == "Full around Sun 06:26")
        // Slower than the clock: it lasts until the reset.
        #expect(warning(window(0.85, resetsIn: 8)) == "15% left")
        #expect(warning(window(1, resetsIn: 48)) == "Used up")
        #expect(warning(window(0.6, resetsIn: 48)) == nil)
    }

    @Test func namesTheResetAndAWindowTheColumnDoesNotName() {
        let short = window(0.2, resetsIn: 2, minutes: 300, label: "5 hour")
        #expect(resetText(short) == "Resets in 2h")
        #expect(resetText(window(0.4, resetsIn: 43)) == "Resets Mon 09:05")
        #expect(
            resetText(window(0.5, resetsIn: 43, label: "Opus weekly", scope: "Opus"))
                == "Opus weekly, resets Mon 09:05")
        #expect(resetText(window(0.2, resetsIn: nil)) == "Reset time not reported")
        #expect(LimitTimeline.timeLeft(window(0, resetsIn: nil, reset: true), now: now) == "Reset")
    }

    @Test func theAxisSpansEveryWindowWithNowOnIt() throws {
        func axis(_ windows: [LimitWindow], hours: Bool) -> LimitTimeline.Axis? {
            LimitTimeline.axis(windows, hours: hours, now: now, calendar: utc)
        }
        let hours = try #require(axis([window(0.2, resetsIn: 3, minutes: 300)], hours: true))
        #expect(abs(hours.now - 0.4) < 0.001)
        #expect(hours.ticks.map(\.label) == ["14:05", "13", "15", "16", "17"])
        let days = try #require(axis([window(0.4, resetsIn: 43)], hours: false))
        #expect(days.ticks.map(\.label) == ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])
        #expect(days.ticks.filter(\.current).map(\.label) == ["Sat"])
        // Eleven days are named every second day, today among them.
        let long = try #require(
            axis([window(0.4, resetsIn: 43), window(0.1, resetsIn: 160)], hours: false))
        #expect(long.ticks.map(\.label) == ["Tue", "Thu", "Sat", "Mon", "Wed", "Fri"])
        #expect(axis([window(0.2, resetsIn: nil)], hours: true) == nil)
    }

    @Test func aPercentageStaysInItsFillOrClearOfNow() {
        #expect(
            LimitTimeline.percentPlace(fill: 0...0.6, now: 0.4) == .init(start: 0, inside: true))
        // Too narrow a fill, with now just after it.
        #expect(
            LimitTimeline.percentPlace(fill: 0.3...0.35, now: 0.4)
                == .init(start: 0.4, inside: false))
        #expect(
            LimitTimeline.percentPlace(fill: 0.3...0.35, now: nil)
                == .init(start: 0.35, inside: false))
    }
}
