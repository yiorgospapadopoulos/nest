import NestKit
import SwiftUI

/// The columns every row of Accounts shares (B177.8.9): who, its tokens this week, the closest
/// limit, and at the far end the row's state and control, which may take the room of an empty
/// limit.
struct AccountColumns<Name: View, Week: View, Limit: View, Trailing: View>: View {
    @ViewBuilder let name: () -> Name
    @ViewBuilder let week: () -> Week
    @ViewBuilder let limit: () -> Limit
    @ViewBuilder let trailing: () -> Trailing

    var body: some View {
        AccountColumnsLayout {
            // Each in a stack, as a column without content must keep its place.
            HStack(spacing: 8) { name() }
            HStack(spacing: 0) { week() }
            HStack(spacing: 0) { limit() }
            HStack(spacing: 8) { trailing() }.fixedSize()
        }
        .font(.ui(TypeSize.button))
        .foregroundStyle(Palette.t2)
        .monospacedDigit()
    }
}

extension AccountColumns where Limit == EmptyView {
    init(
        @ViewBuilder name: @escaping () -> Name, @ViewBuilder week: @escaping () -> Week,
        @ViewBuilder trailing: @escaping () -> Trailing
    ) {
        self.init(name: name, week: week, limit: { EmptyView() }, trailing: trailing)
    }
}

extension AccountColumns where Week == EmptyView, Limit == EmptyView {
    init(
        @ViewBuilder name: @escaping () -> Name,
        @ViewBuilder trailing: @escaping () -> Trailing
    ) {
        self.init(name: name, week: { EmptyView() }, trailing: trailing)
    }
}

private struct AccountColumnsLayout: Layout {
    /// The columns before the far end; in a narrow window they give way together.
    private static let widths = [250.0, 110, 330]
    private static let gap = 20.0
    /// The least the far end gets: a menu.
    private static let trailing = 103.0

    private func columns(_ width: Double) -> [Double] {
        let gaps = Self.gap * Double(Self.widths.count)
        let full = Self.widths.reduce(0, +)
        let scale = min(max((width - gaps - Self.trailing) / full, 0.5), 1)
        return Self.widths.map { $0 * scale }
    }

    private func proposals(_ width: Double, _ subviews: Subviews) -> [ProposedViewSize] {
        var columns = columns(width)
        let trailing = subviews[3].sizeThatFits(.unspecified).width
        let start = columns.prefix(2).reduce(0) { $0 + $1 + Self.gap }
        columns[2] = min(columns[2], max(width - start - Self.gap - trailing, 0))
        return (columns + [trailing]).map { ProposedViewSize(width: $0, height: nil) }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.replacingUnspecifiedDimensions(by: CGSize(width: 815, height: 29))
            .width
        let heights = zip(subviews, proposals(width, subviews)).map { $0.sizeThatFits($1).height }
        return CGSize(width: width, height: heights.max() ?? 0)
    }

    func placeSubviews(
        in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
    ) {
        let proposals = proposals(bounds.width, subviews)
        var x = bounds.minX
        for (index, column) in columns(bounds.width).enumerated() {
            subviews[index].place(
                at: CGPoint(x: x, y: bounds.midY), anchor: .leading, proposal: proposals[index])
            x += column + Self.gap
        }
        subviews[3].place(
            at: CGPoint(x: bounds.maxX, y: bounds.midY), anchor: .trailing,
            proposal: proposals[3])
    }
}

/// A row without a radio mark: its mark under the accounts' marks, its name and a quiet word
/// after it, such as a version.
struct EngineName<Mark: View>: View {
    let title: String
    var detail: String?
    @ViewBuilder let mark: () -> Mark

    var body: some View {
        HStack(spacing: 8) {
            mark().frame(width: 16, height: 16)
            Text(title)
                .font(.ui(TypeSize.body))
                .foregroundStyle(Palette.t1)
                .lineLimit(1)
                .truncationMode(.middle)
            if let detail {
                Text(detail).lineLimit(1).truncationMode(.middle)
            }
        }
        .padding(.leading, 21)
    }
}

extension EngineName where Mark == Color {
    init(title: String, detail: String? = nil) {
        self.init(title: title, detail: detail) { Color.clear }
    }
}

/// A quiet plus and its words, at a heading's far end.
struct AddLink: View {
    let title: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HoverReader { hovering in
                HStack(spacing: 5) {
                    Image(systemName: Icon.plus).font(.system(size: 9, weight: .medium))
                    Text(title)
                }
                .font(.ui(TypeSize.button))
                .foregroundStyle(hovering ? Palette.t1 : Palette.t2)
                .contentShape(Rectangle())
            }
        }
        .buttonStyle(.plain)
        .pointerStyle(.link)
    }
}

/// The week's tokens in a word; nothing until the week is read.
struct WeekTokens: View {
    let tokens: Int?

    var body: some View {
        if let tokens {
            Text("\(UsageText.tokens(tokens)) tokens")
                .lineLimit(1)
                .accessibilityLabel("\(UsageText.tokens(tokens)) tokens this week")
        }
    }
}

/// The account's 5 hour and weekly windows side by side: how much is used, which one it is and
/// its bar, red when it is nearly full. Every window with its reset is in the hover text.
struct AccountLimits: View {
    let account: EngineAccount

    var body: some View {
        let shown = AccountText.mainLimits(account.limits)
        if !shown.isEmpty {
            TimelineView(.everyMinute) { context in
                HStack(alignment: .top, spacing: 20) {
                    ForEach(shown, id: \.label) { limit($0) }
                }
                .contentShape(Rectangle())
                .help(
                    account.limits.map {
                        AccountText.limitLine($0, now: context.date, calendar: .current)
                    }.joined(separator: "\n"))
            }
        }
    }

    private func limit(_ limit: AccountLimit) -> some View {
        let window = limit.window
        let full = LimitTimeline.nearlyFull(window)
        let color = Color.engine(account.provider)
        return VStack(alignment: .leading, spacing: 5) {
            HStack(spacing: 6) {
                Text("\(LimitTimeline.used(window))%")
                    .font(.ui(TypeSize.body))
                    .foregroundStyle(full ? Color.nearlyFull : Palette.t1)
                Text(limit.label).lineLimit(1)
            }
            .fixedSize()
            ValueBar(
                value: Double(LimitTimeline.used(window)) / 100,
                color: full ? .nearlyFull : color, track: color.opacity(0.22))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

/// A thin rounded bar filled up to its value.
struct ValueBar: View {
    let value: Double
    let color: Color
    var track = Palette.soft

    var body: some View {
        GeometryReader { geometry in
            color.frame(width: geometry.size.width * min(max(value, 0), 1))
        }
        .frame(height: 5)
        .background(track)
        .clipShape(.rounded(2.5))
        .accessibilityHidden(true)
    }
}
