import NestKit
import SwiftUI

/// A period's tokens over time (B177.8.9): a column per hour, day or month, its engines
/// stacked in their colours and each engine split into its models' shades. Resting on a
/// column lists its numbers. One canvas draws them all, as a month has hundreds of parts.
struct UsageColumns: View {
    let unit: UsageUnit
    let bars: [UsageBarCell]
    let height: Double
    /// The popover's small columns: one letter under each, and no totals.
    var small = false
    @State private var picked: Int?

    private static let tipWidth = 190.0

    var body: some View {
        VStack(spacing: 0) {
            plot
            names
        }
        .overlay(alignment: .topLeading) { tip }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Tokens over the period")
        .accessibilityChildren {
            ForEach(bars) { bar in
                if let tip = bar.tip {
                    Text(
                        ([tip]
                            + bar.blocks.filter { $0.provider != nil }
                            .map { "\($0.title) \(UsageText.tokens($0.tokens))" })
                            .joined(separator: ", "))
                }
            }
        }
    }

    private var plot: some View {
        Canvas { context, size in
            let step = size.width / Double(max(bars.count, 1))
            let wide = !small && (unit == .week || unit == .year)
            let width = min(step * (wide ? 0.66 : 0.78), 50)
            let gap = small ? 1.0 : 2.0
            for bar in bars where !bar.blocks.isEmpty {
                var column = context
                column.opacity = picked == nil || picked == bar.id ? 1 : 0.5
                let x = step * (Double(bar.id) + 0.5) - width / 2
                let total = Double(bar.blocks.reduce(0) { $0 + $1.tokens })
                let room = max(
                    size.height * bar.fraction - gap * Double(bar.blocks.count - 1), 1)
                var y = size.height
                for block in bar.blocks {
                    let color = Color.engine(block.provider)
                    for shade in block.shades {
                        let part = max(room * Double(shade.tokens) / total, 0.5)
                        y -= part
                        column.fill(
                            Path(CGRect(x: x, y: y, width: width, height: part)),
                            with: .color(color.opacity(shade.opacity)))
                    }
                    y -= gap
                }
            }
        }
        .frame(height: height)
        .overlay(alignment: .bottom) { Separator() }
        .contentShape(Rectangle())
        .overlay {
            GeometryReader { geometry in
                // The whole column answers the pointer, not only its bar.
                Color.clear.contentShape(Rectangle()).onContinuousHover { phase in
                    var over: Int?
                    if case .active(let point) = phase, !bars.isEmpty {
                        let at = Int(point.x / geometry.size.width * Double(bars.count))
                        over = bars[min(max(at, 0), bars.count - 1)].tip == nil ? nil : at
                    }
                    if over != picked { picked = over }
                }
            }
        }
    }

    private var names: some View {
        HStack(alignment: .top, spacing: 0) {
            ForEach(bars) { bar in
                VStack(spacing: 1) {
                    Text(small ? String(bar.label.prefix(1)) : bar.label)
                        .foregroundStyle(small ? Palette.t3 : Palette.t1)
                    if !small, unit == .week || unit == .year {
                        Text(bar.total ?? " ").foregroundStyle(Palette.t3)
                    }
                }
                .fixedSize()
                .frame(minWidth: 0, maxWidth: .infinity)
            }
        }
        .font(.ui(small ? TypeSize.micro : TypeSize.meta))
        .monospacedDigit()
        .padding(.top, small ? 3 : 6)
        .accessibilityHidden(true)
    }

    /// Beside the picked column, on the side with more room.
    @ViewBuilder private var tip: some View {
        if let picked, bars.indices.contains(picked), let text = bars[picked].tip {
            GeometryReader { geometry in
                let width = geometry.size.width
                let step = width / Double(bars.count)
                let right = small || picked < bars.count / 2
                let x =
                    right
                    ? step * Double(picked + 1) + 4 : step * Double(picked) - 4 - Self.tipWidth
                VStack(alignment: .leading, spacing: 3) {
                    Text(text).fontWeight(.semibold)
                    ForEach(bars[picked].blocks.filter { $0.provider != nil }) { block in
                        HStack(spacing: 6) {
                            Circle().fill(Color.engine(block.provider)).frame(width: 8, height: 8)
                            Text(block.title)
                            Spacer(minLength: 12)
                            Text(UsageText.tokens(block.tokens))
                        }
                    }
                }
                .font(.ui(TypeSize.meta))
                .monospacedDigit()
                .foregroundStyle(Palette.t1)
                .lineLimit(1)
                .padding(.horizontal, 9)
                .padding(.vertical, 7)
                .frame(minWidth: Self.tipWidth, alignment: .leading)
                .fixedSize()
                .sheetSurface(radius: Radius.card)
                .offset(x: small ? min(x, 118) : min(max(x, 0), width - Self.tipWidth))
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
    }
}
