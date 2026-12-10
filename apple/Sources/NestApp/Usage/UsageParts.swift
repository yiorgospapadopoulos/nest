import NestKit
import SwiftUI

extension Color {
    /// The one colour an engine has wherever usage shows (B177.8.9).
    static func engine(_ provider: String?) -> Color {
        provider.map { Color(EngineColors.fill($0)) } ?? Palette.t3
    }

    static let nearlyFull = Color(DesignTokens.Colors.Engine.nearlyFull)
}

/// The stripes over what is left of a nearly full limit, so it never rests on colour alone.
struct Stripes: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        let (line, step) = (2.8, 7.0)
        for x in stride(from: rect.minX - rect.height, to: rect.maxX, by: step) {
            path.move(to: CGPoint(x: x, y: rect.maxY))
            path.addLine(to: CGPoint(x: x + line, y: rect.maxY))
            path.addLine(to: CGPoint(x: x + line + rect.height, y: rect.minY))
            path.addLine(to: CGPoint(x: x + rect.height, y: rect.minY))
            path.closeSubpath()
        }
        return path
    }
}

/// A limit's track with its used part filled; what is left is striped when it is nearly full.
struct LimitTrack: View {
    let provider: String
    let window: LimitWindow
    let radius: Double

    var body: some View {
        let used = Double(LimitTimeline.used(window)) / 100
        GeometryReader { geometry in
            let fill = geometry.size.width * used
            HStack(spacing: 0) {
                Rectangle().fill(Color.engine(provider)).frame(width: fill)
                if LimitTimeline.nearlyFull(window) {
                    Stripes().fill(Color.nearlyFull).clipped()
                } else {
                    Rectangle().fill(Color.engine(provider).opacity(0.2))
                }
            }
        }
        .clipShape(.rounded(radius))
    }
}

/// A filled warning sign and its words, for a limit that is nearly full.
struct LimitWarning: View {
    let text: String

    var body: some View {
        HStack(spacing: 5) {
            Image(systemName: "exclamationmark.triangle.fill").font(.system(size: 10))
            Text(text).font(.ui(TypeSize.meta, .semibold)).lineLimit(1)
        }
        .foregroundStyle(Color.nearlyFull)
    }
}

/// Refresh asks every signed-in account at once and says when the shown limits were last
/// reported; too soon after the last ask, it says when to try again.
struct UsageRefresh: View {
    let groups: [UsageLimitGroup]
    @Environment(Shell.self) private var shell

    var body: some View {
        let usage = shell.model.accounts
        HStack(spacing: 6) {
            // Ticks each second only while counting down to the next allowed refresh.
            if usage.retryAt.map({ $0 > .now }) ?? false {
                TimelineView(.periodic(from: .now, by: 1)) { context in
                    note(usage.refreshNote(at: context.date))
                }
            } else {
                note(usage.refreshNote(at: .now))
            }
            TimelineView(.everyMinute) { context in
                Button {
                    Task { await usage.refresh() }
                } label: {
                    Label {
                        Text(usage.refreshTitle(groups))
                            .opacity(usage.limitsAreStale(groups, at: context.date) ? 0.6 : 1)
                    } icon: {
                        if usage.isRefreshing {
                            Fireflies(height: 9)
                        } else {
                            Image(systemName: Icon.refresh)
                        }
                    }
                    .labelStyle(TightLabelStyle())
                }
                .buttonStyle(.nest(.plain))
                .disabled(usage.isRefreshing)
                .help(
                    usage.limitsAreStale(groups, at: context.date)
                        ? "More than 10 minutes old. Ask for the limits now"
                        : "Ask for the limits now")
            }
        }
    }

    @ViewBuilder private func note(_ text: String?) -> some View {
        if let text {
            Text(text)
                .font(.ui(TypeSize.meta))
                .foregroundStyle(Palette.t3)
                .lineLimit(1)
        }
    }
}
