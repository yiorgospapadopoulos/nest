import NestKit
import SwiftUI

/// Every account's limits as windows on a clock (B177.8.9): the short windows on an axis of
/// hours and the long ones on an axis of days, each from its start to its reset, filled as
/// far as it is used, with one line through them all at "now".
struct LimitsTimelineView: View {
    let groups: [UsageLimitGroup]
    let now: Date
    /// No room for the names beside the windows: they stand above them.
    let narrow: Bool
    let reset: (UsageLimitGroup) -> Void

    private struct Column: Identifiable {
        let hours: Bool
        let axis: LimitTimeline.Axis?
        var id: Bool { hours }
    }

    var body: some View {
        let columns = columns
        VStack(alignment: .leading, spacing: 0) {
            if columns.contains(where: { $0.axis != nil }) {
                row(columns) {
                    if !narrow { Color.clear.frame(height: 1) }
                } cell: { column in
                    AxisNames(axis: column.axis)
                }
                .accessibilityHidden(true)
            }
            ForEach(groups) { group in
                if narrow { name(group) }
                if group.windows.isEmpty {
                    HStack(spacing: 22) {
                        if !narrow { name(group).frame(width: 158, alignment: .leading) }
                        Text("Not reported yet")
                            .font(.ui(TypeSize.meta))
                            .foregroundStyle(Palette.t3)
                    }
                } else {
                    row(columns) {
                        if !narrow { name(group) }
                    } cell: { column in
                        cell(group, column)
                    }
                }
            }
        }
    }

    private var columns: [Column] {
        let all = groups.flatMap(\.windows)
        return [true, false].compactMap { hours in
            let windows = all.filter { LimitTimeline.isShort($0) == hours }
            guard !windows.isEmpty else { return nil }
            return Column(
                hours: hours,
                axis: LimitTimeline.axis(windows, hours: hours, now: now, calendar: .current))
        }
    }

    private func row<Name: View, Cell: View>(
        _ columns: [Column], @ViewBuilder name: () -> Name,
        @ViewBuilder cell: @escaping (Column) -> Cell
    ) -> some View {
        TimelineRow(
            first: narrow ? nil : 158, weights: columns.map { $0.hours ? 296 : 338 }, spacing: 22
        ) {
            name()
            ForEach(columns) { cell($0) }
        }
    }

    private func name(_ group: UsageLimitGroup) -> some View {
        HStack(alignment: .top, spacing: 8) {
            EngineMark(provider: group.provider, size: 14).padding(.top, 1)
            VStack(alignment: .leading, spacing: 1) {
                Text(group.title)
                    .font(.ui(TypeSize.callout, .semibold))
                    .lineLimit(1)
                    .help(group.title)
                ForEach([group.plan, group.selected ? UsageMeter.selected : nil], id: \.self) {
                    if let line = $0 {
                        Text(line).font(.ui(TypeSize.meta)).foregroundStyle(Palette.t3)
                    }
                }
                if group.resettable, group.warned != nil {
                    Button(AccountText.limitResetAction) { reset(group) }
                        .buttonStyle(.nest(.soft))
                        .padding(.top, 4)
                        .accessibilityLabel("\(AccountText.limitResetAction) for \(group.title)")
                }
            }
        }
        .padding(.top, 8)
        .padding(.bottom, 6)
    }

    private func cell(_ group: UsageLimitGroup, _ column: Column) -> some View {
        let windows = group.windows.filter { LimitTimeline.isShort($0) == column.hours }
        return VStack(spacing: 6) {
            ForEach(Array(windows.enumerated()), id: \.offset) { _, window in
                WindowLane(
                    provider: group.provider, title: group.title, window: window,
                    axis: column.axis, now: now)
            }
        }
        .padding(.top, 7)
        .padding(.bottom, 5)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        // One line at "now" down every account: its pieces meet, as the rows have no gap.
        .background { NowLine(axis: column.axis) }
    }
}

private struct NowLine: View {
    let axis: LimitTimeline.Axis?

    var body: some View {
        if let axis {
            GeometryReader { geometry in
                Rectangle().fill(Palette.t1).frame(width: 1.5)
                    .offset(x: geometry.size.width * axis.now - 0.75)
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
    }
}

private struct AxisNames: View {
    let axis: LimitTimeline.Axis?

    var body: some View {
        ZStack(alignment: .topLeading) {
            ForEach(Array((axis?.ticks ?? []).enumerated()), id: \.offset) { _, tick in
                Along(place: tick.place, centred: true) {
                    Text(tick.label)
                        .fontWeight(tick.current ? .semibold : .regular)
                        .foregroundStyle(tick.current ? Palette.t1 : Palette.t3)
                }
            }
        }
        .font(.ui(TypeSize.meta))
        .monospacedDigit()
        .frame(maxWidth: .infinity, minHeight: 20, alignment: .topLeading)
    }
}

/// One window: its track from start to reset, the used part, its percentage and its reset.
private struct WindowLane: View {
    let provider: String
    let title: String
    let window: LimitWindow
    let axis: LimitTimeline.Axis?
    let now: Date

    var body: some View {
        let used = LimitTimeline.used(window)
        // A window without a known start spans the column: it has no place on the clock.
        let span = axis == nil ? nil : LimitTimeline.span(of: window)
        let start = span.map { place($0.start) } ?? 0
        let end = span.map { place($0.end) } ?? 1
        let fill = start...(start + (end - start) * Double(used) / 100)
        let label = LimitTimeline.percentPlace(fill: fill, now: axis?.now)
        let warning = LimitTimeline.warning(window, now: now, calendar: .current)
        let reset = LimitTimeline.resetText(window, now: now, calendar: .current)
        VStack(alignment: .leading, spacing: 2) {
            ZStack(alignment: .topLeading) {
                GeometryReader { geometry in
                    LimitTrack(provider: provider, window: window, radius: 5)
                        .frame(width: max(geometry.size.width * (end - start), 2))
                        .offset(x: geometry.size.width * start)
                }
                NowLine(axis: axis)
                Along(place: label.start) {
                    Text("\(used)%")
                        .font(.ui(TypeSize.meta, .semibold))
                        .monospacedDigit()
                        .foregroundStyle(
                            label.inside ? Color(EngineColors.ink(provider)) : Palette.t1
                        )
                        .padding(.leading, 7)
                        .frame(height: 20)
                }
            }
            .frame(height: 20)
            // The captions meet, so the line at "now" does not show between them.
            VStack(spacing: 0) {
                if let warning {
                    Along(place: start) { LimitWarning(text: warning).modifier(UnderLane()) }
                }
                Along(place: start) {
                    Text(reset)
                        .font(.ui(TypeSize.meta))
                        .monospacedDigit()
                        .foregroundStyle(Palette.t3)
                        .lineLimit(1)
                        .modifier(UnderLane())
                }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            ["\(title), \(window.label ?? "Usage"): \(used)% used", warning, reset]
                .compactMap { $0 }.joined(separator: ". "))
    }

    private func place(_ date: Date) -> Double {
        axis.map { LimitTimeline.place(of: date, on: $0.span) } ?? 0
    }
}

/// Words under a window break the "now" line rather than sit on it.
private struct UnderLane: ViewModifier {
    func body(content: Content) -> some View {
        content.padding(.trailing, 4).frame(height: 14).background(Palette.windowOpaque)
    }
}

/// Places its one view along the width: starting at `place`, moved left when it would not
/// fit, or centred on it.
private struct Along: Layout {
    let place: Double
    var centred = false

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let size = subviews.first?.sizeThatFits(.unspecified) ?? .zero
        return CGSize(width: proposal.width ?? size.width, height: size.height)
    }

    func placeSubviews(
        in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
    ) {
        guard let view = subviews.first else { return }
        let width = view.sizeThatFits(.unspecified).width
        let x =
            centred
            ? bounds.width * place - width / 2
            : max(min(bounds.width * place, bounds.width - width), 0)
        view.place(
            at: CGPoint(x: bounds.minX + x, y: bounds.minY),
            proposal: ProposedViewSize(width: min(width, bounds.width), height: nil))
    }
}

/// A row of the timeline: a first column of fixed width, if any, then columns that share the
/// rest by weight, all as tall as the tallest.
private struct TimelineRow: Layout {
    let first: Double?
    let weights: [Double]
    let spacing: Double

    private func widths(_ total: Double) -> [Double] {
        let columns = weights.count + (first == nil ? 0 : 1)
        let room = max(total - (first ?? 0) - spacing * Double(columns - 1), 0)
        let sum = weights.reduce(0, +)
        return (first.map { [$0] } ?? []) + weights.map { room * $0 / sum }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let total = proposal.width ?? 664
        let heights = zip(subviews, widths(total)).map { view, width in
            view.sizeThatFits(ProposedViewSize(width: width, height: nil)).height
        }
        return CGSize(width: total, height: heights.max() ?? 0)
    }

    func placeSubviews(
        in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
    ) {
        var x = bounds.minX
        for (view, width) in zip(subviews, widths(bounds.width)) {
            view.place(
                at: CGPoint(x: x, y: bounds.minY),
                proposal: ProposedViewSize(width: width, height: bounds.height))
            x += width + spacing
        }
    }
}
