import Foundation

/// Limits as windows on a clock (B177.8.9): where each window starts and resets, the axis they
/// share, and when one fills up at its pace so far. The web's limitTimeline.ts has the same
/// rules.
public enum LimitTimeline {
    private static let hour: TimeInterval = 3_600
    private static let day: TimeInterval = 24 * hour
    private static let weekMinutes = 7 * 24 * 60
    /// From this percent on a limit is drawn as nearly full, as the meter turns amber.
    private static let nearlyFullPercent = 80
    /// Hours closer to the time now than this share of the axis are left out.
    private static let nowGap = 0.09
    /// The share of a column a percentage takes.
    private static let percentWidth = 0.14

    public struct Tick: Sendable, Equatable {
        /// From 0 at the axis' start to 1 at its end.
        public let place: Double
        public let label: String
        /// The time now on an axis of hours, today on one of days.
        public let current: Bool
    }

    public struct Axis: Sendable, Equatable {
        public let span: DateInterval
        /// Where "now" is, from 0 to 1.
        public let now: Double
        public let ticks: [Tick]
    }

    /// Where a window's percentage stands: the share of the column it starts at, and whether
    /// it is written on the fill.
    public struct PercentPlace: Sendable, Equatable {
        public let start: Double
        public let inside: Bool
    }

    /// The used share in whole percent, 0 to 100.
    public static func used(_ window: LimitWindow) -> Int {
        Int((min(max(window.utilization, 0), 1) * 100).rounded())
    }

    /// The window from its start to its reset; nil when its reset or length is not known.
    public static func span(of window: LimitWindow) -> DateInterval? {
        guard !window.reset, let end = window.resetsAt, let minutes = window.minutes, minutes > 0
        else { return nil }
        let length = Double(minutes) * 60
        return DateInterval(start: end - length, duration: length)
    }

    /// Windows of a day or less share the hour axis, the longer ones the day axis.
    public static func isShort(_ window: LimitWindow) -> Bool {
        window.minutes.map { $0 <= 24 * 60 } ?? false
    }

    public static func nearlyFull(_ window: LimitWindow) -> Bool {
        used(window) >= nearlyFullPercent
    }

    /// When the window is used up at its pace so far, if that is before it resets.
    public static func fullAround(_ window: LimitWindow, now: Date) -> Date? {
        guard let span = span(of: window), window.utilization > 0, window.utilization < 1 else {
            return nil
        }
        let elapsed = now.timeIntervalSince(span.start)
        guard elapsed > 0 else { return nil }
        let full = span.start + elapsed / window.utilization
        return full < span.end ? full : nil
    }

    /// "12% left, full around Sun 04:00", "12% left" or "Used up"; nil below nearly full.
    public static func warning(_ window: LimitWindow, now: Date, calendar: Calendar) -> String? {
        guard nearlyFull(window) else { return nil }
        let left = 100 - used(window)
        guard left > 0 else { return "Used up" }
        guard let full = fullAround(window, now: now) else { return "\(left)% left" }
        return
            "\(left)% left, full around \(UsageText.resetTime(full, now: now, calendar: calendar))"
    }

    /// "Full around Sun 04:00" beside a row that already says how much is used; without a pace,
    /// the warning itself.
    public static func shortWarning(_ window: LimitWindow, now: Date, calendar: Calendar)
        -> String?
    {
        guard nearlyFull(window), let full = fullAround(window, now: now) else {
            return warning(window, now: now, calendar: calendar)
        }
        return "Full around \(UsageText.resetTime(full, now: now, calendar: calendar))"
    }

    /// The time to the reset, "2h 5m"; "Reset" past it, empty when it is not known.
    public static func timeLeft(_ window: LimitWindow, now: Date) -> String {
        if window.reset { return "Reset" }
        return window.resetsAt.map { UsageChip.duration($0.timeIntervalSince(now)) } ?? ""
    }

    /// The line under a window: "Resets in 2h 5m" within a day, else "Resets Mon 09:00"; a
    /// window the column does not name says which it is, "Opus weekly, resets Mon 09:00".
    public static func resetText(_ window: LimitWindow, now: Date, calendar: Calendar) -> String {
        let left = window.resetsAt?.timeIntervalSince(now)
        let soon = !window.reset && (left.map { $0 > 0 && $0 < day } ?? false)
        let line =
            soon
            ? "Resets in \(UsageChip.duration(left ?? 0))"
            : UsageText.reset(window, now: now, calendar: calendar)
        let named = window.scope != nil
        if !named, window.minutes == 300 || window.minutes == weekMinutes { return line }
        guard let label = window.label else { return line }
        return "\(label), \(line.prefix(1).lowercased())\(line.dropFirst())"
    }

    /// A time's place on the span, from 0 to 1.
    public static func place(of date: Date, on span: DateInterval) -> Double {
        min(max(date.timeIntervalSince(span.start) / span.duration, 0), 1)
    }

    /// The axis that holds every window that can be placed, with "now" on it; nil without one.
    /// Hours are named at the hour, days at their noon.
    public static func axis(
        _ windows: [LimitWindow], hours: Bool, now: Date, calendar: Calendar
    ) -> Axis? {
        let spans = windows.compactMap(span(of:))
        guard let first = spans.map(\.start).min(), let last = spans.map(\.end).max() else {
            return nil
        }
        let span = DateInterval(start: min(first, now), end: max(last, now))
        let nowPlace = place(of: now, on: span)
        // A longer axis names every second hour or day, or fewer, so the names keep apart.
        let step = max(1, Int((span.duration / (hours ? hour : day) / 10).rounded(.up)))
        let dated = !hours && span.duration > 15 * day
        var ticks: [Tick] = []
        if hours {
            let parts = calendar.dateComponents([.hour, .minute], from: now)
            let time = String(format: "%02d:%02d", parts.hour!, parts.minute!)
            ticks.append(Tick(place: nowPlace, label: time, current: true))
        }
        let unit: Calendar.Component = hours ? .hour : .day
        var begin =
            hours
            ? calendar.dateInterval(of: .hour, for: span.start)!.start
            : calendar.date(bySettingHour: 12, minute: 0, second: 0, of: now)!
        // Days are counted from today, so a longer axis never leaves today out.
        while !hours, begin > span.start {
            begin = calendar.date(byAdding: .day, value: -step, to: begin)!
        }
        var index = 0
        while let date = calendar.date(byAdding: unit, value: index * step, to: begin),
            date <= span.end
        {
            index += 1
            guard date >= span.start else { continue }
            let at = place(of: date, on: span)
            if hours, abs(at - nowPlace) < nowGap { continue }
            let label =
                hours
                ? "\(calendar.component(.hour, from: date))"
                : dated
                    ? "\(calendar.component(.day, from: date))"
                    : UsageText.weekdays[calendar.component(.weekday, from: date) - 1]
            ticks.append(
                Tick(
                    place: at, label: label,
                    current: !hours && calendar.isDate(date, inSameDayAs: now)))
        }
        return Axis(span: span, now: nowPlace, ticks: ticks)
    }

    /// Inside the fill when the percentage fits there, else after it, and never under the
    /// "now" line.
    public static func percentPlace(fill: ClosedRange<Double>, now: Double?) -> PercentPlace {
        func covered(_ start: Double) -> Bool {
            now.map { $0 > start - 0.02 && $0 < start + percentWidth } ?? false
        }
        let fits = fill.upperBound - fill.lowerBound >= percentWidth
        if fits, !covered(fill.lowerBound) {
            return PercentPlace(start: fill.lowerBound, inside: true)
        }
        let after = covered(fill.upperBound) ? now ?? fill.upperBound : fill.upperBound
        if after + percentWidth <= 1 {
            return PercentPlace(start: after, inside: after < fill.upperBound)
        }
        return PercentPlace(start: fill.upperBound - percentWidth, inside: true)
    }
}
