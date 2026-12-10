import NestKit
import SwiftUI

/// The usage popover (B177.8.9): the limits of the accounts the top bar shows, then this
/// week's tokens as columns in the engines' colours. Settings > Usage has the rest.
struct UsagePopover: View {
    /// From the window's right edge to the usage button's: the search field and gaps.
    static let trailingInset = 190.0

    @Environment(Shell.self) private var shell
    @State private var resetting: EngineAccount?

    var body: some View {
        let accounts = shell.model.accounts.accounts
        let groups = UsageMeter.groups(accounts, choice: shell.settings.usageMeter)
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                Text("Usage").font(.ui(TypeSize.ui, .semibold))
                Spacer(minLength: 0)
                UsageRefresh(groups: groups)
            }
            .frame(height: Metrics.buttonHeight)
            .padding(.bottom, 12)
            TimelineView(.everyMinute) { _ in
                VStack(alignment: .leading, spacing: 14) {
                    ForEach(groups) { group in
                        LimitRows(group: group, now: shell.model.usage.now()) {
                            resetting = accounts.first { $0.id == group.id }
                        }
                    }
                }
            }
            .padding(.bottom, 14)
            Separator().padding(.horizontal, -14)
            WeekSummary().padding(.vertical, 10)
            Separator().padding(.horizontal, -14)
            Button {
                shell.close()
                shell.openSettings(.usage)
            } label: {
                HoverReader { hovering in
                    HStack {
                        Text("All usage").font(.ui(TypeSize.callout))
                        Spacer(minLength: 0)
                        Image(systemName: Icon.chevronRight)
                            .font(.system(size: 9, weight: .semibold))
                            .foregroundStyle(Palette.t3)
                    }
                    .padding(.horizontal, 14)
                    .frame(height: 36)
                    .background(hovering ? Palette.hover : .clear)
                    .contentShape(Rectangle())
                }
            }
            .buttonStyle(.plain)
            .pointerStyle(.link)
            .padding(.horizontal, -14)
        }
        .padding([.horizontal, .top], 14)
        .font(.ui(TypeSize.ui))
        .monospacedDigit()
        .foregroundStyle(Palette.t1)
        .frame(width: 340)
        .clipShape(.rounded(Radius.sheet))
        .sheetSurface()
        .limitResetConfirmation($resetting)
        .task { try? await shell.model.usage.loadWeek() }
    }
}

/// This week's small columns beside each engine's total.
private struct WeekSummary: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let usage = shell.model.usage
        let split = UsageSplit(usage.week?.engines ?? [])
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(usage.weekTitle)
                Spacer(minLength: 0)
                Text(usage.week.map { UsageText.tokens($0.tokens.total) } ?? "-")
            }
            .font(.ui(TypeSize.ui, .semibold))
            HStack(alignment: .bottom, spacing: 14) {
                UsageColumns(
                    unit: .week, bars: usage.week.map { usage.bars($0, split: split) } ?? [],
                    height: 106, small: true
                )
                .frame(width: 148)
                .zIndex(1)
                VStack(spacing: 5) {
                    ForEach(split.engines) { engine in
                        HStack(spacing: 6) {
                            Circle().fill(Color.engine(engine.provider)).frame(width: 8, height: 8)
                            Text(engine.title)
                            Spacer(minLength: 4)
                            Text(UsageText.tokens(engine.tokens))
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
                .font(.ui(TypeSize.meta))
                .lineLimit(1)
                .padding(.bottom, 2)
            }
        }
    }
}
