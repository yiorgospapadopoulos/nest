import CoreGraphics
import Foundation

/// The geometry of Settings > Performance's drawings (B177.8.9).
public enum PerfPlots {
    /// Where each value is on a line across the box: the largest at its top, zero at its
    /// bottom.
    public static func line(_ values: [Double], in box: CGRect) -> [CGPoint] {
        let peak = max(values.max() ?? 0, 0)
        let step = box.width / Double(max(values.count - 1, 1))
        return values.enumerated().map { index, value in
            CGPoint(
                x: box.minX + Double(index) * step,
                y: box.maxY - (peak > 0 ? value / peak : 0) * box.height)
        }
    }

    /// Where this run is on a track from 0 to 1 with the previous run in the middle, kept
    /// inside the track; nil without both values.
    public static func runPlace(_ metric: PerfMetric) -> Double? {
        guard let value = metric.value, let previous = metric.previous else { return nil }
        if previous == 0 { return value == 0 ? 0.5 : 0.94 }
        return min(max(0.5 + 1.1 * (value - previous) / previous, 0.06), 0.94)
    }

    /// "Fr" for "2026-10-17"; empty for anything else.
    public static func weekday(_ day: String) -> String {
        let parts = day.split(separator: "-").compactMap { Int($0) }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        guard parts.count == 3,
            let date = calendar.date(
                from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
        else { return "" }
        return weekdays[calendar.component(.weekday, from: date) - 1]
    }

    private static let weekdays = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]
}

/// A new chat's context as bands from one block that spread out to a line of words each.
public struct ContextFlow: Sendable, Equatable {
    public struct Band: Sendable, Equatable, Identifiable {
        public let metric: PerfMetric
        /// Its top at the block, and at the words.
        public let start: Double
        public let end: Double
        public let thickness: Double

        public var id: String { metric.id }
        public var middle: Double { end + thickness / 2 }
    }

    /// The parts, in the order they are drawn.
    public static let parts = [
        "system_prompt", "tools", "mcp_tools", "memory", "skills", "nest_prompt", "nest_tools",
    ]
    /// The bands together, the least a line of words needs, and the room between two.
    private static let thickness = 118.0
    private static let slot = 16.0
    private static let gap = 11.0

    public let total: PerfMetric
    public let bands: [Band]
    public let height: Double

    public init?(_ section: PerfSection) {
        guard let total = section.metrics.first(where: { $0.id == "total" }), total.value != nil
        else { return nil }
        let metrics = Self.parts.compactMap { id in
            section.metrics.first { $0.id == id && ($0.value ?? 0) > 0 }
        }
        let sum = metrics.reduce(0) { $0 + ($1.value ?? 0) }
        guard sum > 0 else { return nil }
        let sizes = metrics.map { ($0.value ?? 0) / sum * Self.thickness }
        let rooms = sizes.map { max($0, Self.slot) }
        let height = rooms.reduce(-Self.gap) { $0 + $1 + Self.gap }
        var start = (height - Self.thickness) / 2
        var top = 0.0
        self.bands = zip(metrics, zip(sizes, rooms)).map { metric, size in
            defer {
                start += size.0
                top += size.1 + Self.gap
            }
            return Band(
                metric: metric, start: start, end: top + (size.1 - size.0) / 2,
                thickness: size.0)
        }
        self.total = total
        self.height = height
    }

    /// Whether the section's list leaves the metric out, as the flow shows it.
    public func shows(_ metric: PerfMetric) -> Bool {
        metric.id == total.id || bands.contains { $0.id == metric.id }
    }
}

/// A number's row in a section: each engine's own number is in the hover, not a row.
public struct PerfRow: Sendable, Equatable, Identifiable {
    public let metric: PerfMetric
    /// What the row leaves out: its quiet words, its parts, the previous run's value, and
    /// the number of each engine that has one.
    public let help: String?

    public var id: String { metric.id }

    public init(_ metric: PerfMetric, engines: [PerfMetric] = []) {
        self.metric = metric
        let words: [String?] =
            [metric.label.hasSuffix(Self.estimate) ? "An estimate" : nil, metric.sub]
            + (metric.parts ?? []).map { "\($0.label) \($0.text)" }
            + [metric.previousText.map { "Previous run \($0)" }]
            + engines.filter { $0.value != nil }.map {
                "\($0.label.dropFirst(metric.label.count + 2)) \($0.text)"
            }
        let help = words.compactMap { $0 }.joined(separator: ", ")
        self.help = help.isEmpty ? nil : help
    }

    /// The label without the word its hover has.
    public var label: String {
        metric.label.hasSuffix(Self.estimate)
            ? String(metric.label.dropLast(Self.estimate.count)) : metric.label
    }

    private static let estimate = " (estimate)"

    /// A row a number: "First reply, Codex" belongs to "First reply".
    public static func rows(_ metrics: [PerfMetric]) -> [PerfRow] {
        func isEngine(_ metric: PerfMetric, of all: PerfMetric) -> Bool {
            metric.label.hasPrefix("\(all.label), ")
        }
        return metrics.filter { metric in !metrics.contains { isEngine(metric, of: $0) } }
            .map { all in PerfRow(all, engines: metrics.filter { isEngine($0, of: all) }) }
    }
}
