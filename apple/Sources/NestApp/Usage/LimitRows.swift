import NestKit
import SwiftUI

/// One account's limits as short rows (B177.8.9): each window's name, its bar with a tick at
/// "now", the share used and the time to its reset. A window nearly full says when it runs
/// out at its pace so far, with the limit reset beside it where there is one.
struct LimitRows: View {
    let group: UsageLimitGroup
    let now: Date
    let reset: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                EngineMark(provider: group.provider, size: 12)
                Text(group.title).font(.ui(TypeSize.callout, .semibold)).lineLimit(1)
                if group.selected {
                    Text(UsageMeter.selected)
                        .font(.ui(TypeSize.meta))
                        .foregroundStyle(Palette.t3)
                        .fixedSize()
                }
            }
            .padding(.bottom, 2)
            if group.windows.isEmpty {
                Text("Not reported yet").font(.ui(TypeSize.meta)).foregroundStyle(Palette.t3)
            }
            ForEach(Array(group.windows.enumerated()), id: \.offset) { _, window in
                row(window)
            }
            if let warned = group.warned,
                let text = LimitTimeline.shortWarning(warned, now: now, calendar: .current)
            {
                HStack(spacing: 8) {
                    LimitWarning(text: text)
                    Spacer(minLength: 0)
                    if group.resettable {
                        Button(AccountText.limitResetAction, action: reset)
                            .buttonStyle(.nest(.soft))
                            .accessibilityLabel(
                                "\(AccountText.limitResetAction) for \(group.title)")
                    }
                }
            }
        }
    }

    private func row(_ window: LimitWindow) -> some View {
        let full = LimitTimeline.nearlyFull(window)
        let percent = "\(LimitTimeline.used(window))%"
        return HStack(spacing: 6) {
            Text(window.label ?? "Usage").frame(width: 74, alignment: .leading)
            LimitTrack(provider: group.provider, window: window, radius: 3)
                .frame(height: 12)
                .overlay {
                    if let span = LimitTimeline.span(of: window) {
                        GeometryReader { geometry in
                            Rectangle()
                                .fill(Palette.t1)
                                .frame(width: 1.5, height: 16)
                                .offset(
                                    x: geometry.size.width * LimitTimeline.place(of: now, on: span)
                                        - 0.75, y: -2)
                        }
                    }
                }
            Text(percent)
                .fontWeight(.semibold)
                .foregroundStyle(full ? Color.nearlyFull : Palette.t1)
                .frame(width: 34, alignment: .trailing)
            Text(LimitTimeline.timeLeft(window, now: now)).frame(width: 44, alignment: .trailing)
        }
        .font(.ui(TypeSize.meta))
        .monospacedDigit()
        .foregroundStyle(Palette.t2)
        .lineLimit(1)
        .help(LimitTimeline.resetText(window, now: now, calendar: .current))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            "\(window.label ?? "Usage"): \(percent) used. "
                + LimitTimeline.resetText(window, now: now, calendar: .current))
    }
}
