import NestKit
import SwiftUI

/// The tokens of a day, week, month or year (B177.8.9): columns in the engines' colours beside
/// the engines and their models, then the projects, pixies and chats that used them.
struct UsagePeriodView: View {
    /// No room for two columns: the lists stand under the chart.
    let narrow: Bool
    @Environment(Shell.self) private var shell

    var body: some View {
        let usage = shell.model.usage
        let split = UsageSplit(usage.period?.engines ?? [])
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                Segmented(
                    options: UsageUnit.allCases.map { ($0, $0.title) }, selection: usage.unit
                ) { unit in Task { try? await usage.choose(unit) } }
                Spacer(minLength: 8)
                step(Icon.chevronLeft, "Previous") { try await usage.showPrevious() }
                Text(usage.periodTitle)
                    .font(.ui(TypeSize.callout, .semibold))
                    .frame(minWidth: 84)
                step(Icon.chevronRight, "Next") { try await usage.showNext() }
                    .disabled(!usage.canShowNext)
            }
            .padding(.bottom, 22)
            sides(spacing: 40, width: 266) {
                UsageColumns(
                    unit: usage.unit,
                    bars: usage.period.map { usage.bars($0, split: split) } ?? [], height: 318
                )
                // A new period starts without a picked column.
                .id(usage.shownStart)
            } second: {
                if let period = usage.period {
                    EngineList(split: split, total: period.tokens.total, chats: period.sessions)
                } else {
                    Text("Loading").foregroundStyle(Palette.t3)
                }
            }
            if let period = usage.period, period.tokens.total > 0 {
                whatUsedIt(UsageBreakdown(period))
            }
        }
        .font(.ui(TypeSize.callout))
        .monospacedDigit()
    }

    @ViewBuilder private func whatUsedIt(_ breakdown: UsageBreakdown) -> some View {
        sides(spacing: 44, width: 260) {
            VStack(alignment: .leading, spacing: 10) {
                heading("Projects")
                ForEach(breakdown.projects) { project in
                    HStack(spacing: 12) {
                        Text(project.name)
                            .lineLimit(1)
                            .frame(width: 84, alignment: .leading)
                            .help(project.name)
                        SplitBar(fraction: project.fraction, engines: project.engines)
                        Text(project.value).frame(width: 62, alignment: .trailing)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        } second: {
            VStack(alignment: .leading, spacing: 18) {
                if !breakdown.pixies.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        heading("Pixies")
                        ForEach(breakdown.pixies) { used in
                            line(used.name, used.value) {
                                face(used.pixie).frame(width: 16, height: 16)
                            }
                        }
                    }
                }
                VStack(alignment: .leading, spacing: 8) {
                    heading("Chats")
                    ForEach(breakdown.chats) { line($0.label, $0.value) { EmptyView() } }
                }
            }
        }
        .padding(.top, 34)
        Separator().padding(.top, 22).padding(.bottom, 10)
        FlowLayout(spacing: 24) {
            ForEach(breakdown.kinds) { kind in
                Text("\(kind.label) \(Text(kind.value).foregroundStyle(Palette.t2))")
            }
            if let probes = breakdown.probes { Text(probes) }
        }
        .font(.ui(TypeSize.meta))
        .foregroundStyle(Palette.t3)
        .padding(.bottom, 8)
    }

    /// The second view beside the first at its own width, or under it when narrow.
    @ViewBuilder private func sides(
        spacing: Double, width: Double, @ViewBuilder first: () -> some View,
        @ViewBuilder second: () -> some View
    ) -> some View {
        if narrow {
            VStack(alignment: .leading, spacing: 24) {
                first()
                second()
            }
        } else {
            HStack(alignment: .top, spacing: spacing) {
                // The columns' tip may reach over the list beside them.
                first().frame(maxWidth: .infinity, alignment: .leading).zIndex(1)
                second().frame(width: width, alignment: .leading)
            }
        }
    }

    private func heading(_ text: String) -> some View {
        Text(text)
            .font(.ui(TypeSize.callout, .semibold))
            .padding(.bottom, 2)
            .accessibilityAddTraits(.isHeader)
    }

    private func line(_ label: String, _ value: String, @ViewBuilder mark: () -> some View)
        -> some View
    {
        HStack(spacing: 8) {
            mark()
            Text(label).lineLimit(1)
            Spacer(minLength: 8)
            Text(value)
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private func face(_ id: String?) -> some View {
        if let pixie = shell.model.pixies.pixies.first(where: { $0.id == id }) {
            SpriteView(mascot: pixie.mascot, color: pixie.color, size: 16)
        } else {
            Color.clear
        }
    }

    private func step(
        _ icon: String, _ label: String, _ action: @escaping @MainActor () async throws -> Void
    ) -> some View {
        Button {
            Task { try? await action() }
        } label: {
            Image(systemName: icon).font(.system(size: 10, weight: .semibold))
        }
        .buttonStyle(.nest(.plain, iconOnly: true))
        .accessibilityLabel(label)
    }
}

/// A project's tokens as a bar split by engine, the longest for the busiest project.
private struct SplitBar: View {
    let fraction: Double
    let engines: [EngineShare]

    var body: some View {
        Canvas { context, size in
            let width = max(size.width * fraction, 2)
            context.clip(
                to: RoundedRectangle(cornerRadius: 3)
                    .path(in: CGRect(x: 0, y: 0, width: width, height: size.height)))
            // An older daemon does not say whose a project's tokens are.
            let parts =
                engines.isEmpty
                ? [(Palette.t3, 1.0)]
                : engines.map { (Color.engine($0.provider), Double($0.tokens)) }
            let total = max(parts.reduce(0) { $0 + $1.1 }, 1)
            let room = max(width - 2 * Double(parts.count - 1), 1)
            var x = 0.0
            for (color, tokens) in parts {
                let part = max(room * tokens / total, 1)
                context.fill(
                    Path(CGRect(x: x, y: 0, width: part, height: size.height)), with: .color(color))
                x += part + 2
            }
        }
        .frame(height: 12)
        .accessibilityHidden(true)
    }
}
