import Foundation

/// A release's day (B175), day before month: "29 November" in the note after an update,
/// "29 Nov" in Settings, with the year when it is not this one ("31 Dec 2025"). It is read
/// as a plain calendar day, so no time zone moves it.
public enum ReleaseDay {
    public enum Month: Sendable {
        case long, short
    }

    /// `day` is `YYYY-MM-DD`; anything else shows as it is.
    public static func text(
        _ day: String, now: Date, month: Month, calendar: Calendar = .current
    ) -> String {
        let parts = day.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3, (1...12).contains(parts[1]) else { return day }
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_GB")
        let names: [String] = month == .long ? format.monthSymbols : format.shortMonthSymbols
        let text = "\(parts[2]) \(names[parts[1] - 1])"
        return parts[0] == calendar.component(.year, from: now) ? text : "\(text) \(parts[0])"
    }
}
