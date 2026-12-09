import NestKit
import SwiftUI

extension View {
    /// Floats the update offer over the bottom of a left bar's list: rows scroll behind it,
    /// and its height becomes the list's bottom inset. The offer reads the updates itself, so
    /// the list does not observe them. `gap` is the bar's padding under the list, which the
    /// offer reaches across to keep one margin to the status bar.
    func updateStrip(gap: Double) -> some View {
        safeAreaInset(edge: .bottom, spacing: 0) { UpdateStripView(gap: gap) }
    }

    /// The confirmation of a Relaunch or Undo update. The offer stays underneath an open
    /// Settings, so `inSettings` says which of the two asks.
    func updateRestartAlert(_ kind: UpdateRestart, inSettings: Bool = false) -> some View {
        modifier(UpdateRestartAlert(kind: kind, inSettings: inSettings))
    }
}

private struct UpdateStripView: View {
    /// Around the button or the notice.
    static let margin = 8.0

    let gap: Double
    @Environment(Shell.self) private var shell

    var body: some View {
        if let strip = shell.updates.strip {
            Group {
                switch strip {
                case .notice(let text):
                    NoticeCard(text: text)
                case .ready(let app, _, let relaunching):
                    OfferButton(version: app?.version, relaunching: relaunching)
                }
            }
            .padding(Self.margin)
            .padding(.bottom, -gap)
        }
    }
}

extension View {
    /// The shadow that lifts the offer and the notice off the rows behind them.
    fileprivate func offerShadow(dark: Bool) -> some View {
        shadow(color: .black.opacity(dark ? 0.5 : 0.18), radius: 1, y: 1)
            .shadow(color: .black.opacity(dark ? 0.5 : 0.2), radius: 4, y: 3)
    }
}

private struct NoticeCard: View {
    let text: String
    @Environment(Shell.self) private var shell
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let shape = RoundedRectangle.rounded(Radius.card)
        HStack(alignment: .top, spacing: 4) {
            Text(text)
                .font(.ui(TypeSize.meta))
                .foregroundStyle(Palette.t1)
                .lineSpacing(1.5)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.top, 2)
            Button {
                shell.dismissUpdateNotice()
            } label: {
                Image(systemName: Icon.close).font(.system(size: 9, weight: .medium))
            }
            .buttonStyle(.nest(.plain, height: 20, iconOnly: true))
            .help("Dismiss")
            .accessibilityLabel("Dismiss")
        }
        .padding(EdgeInsets(top: 8, leading: 12, bottom: 9, trailing: 4))
        .background {
            shape.fill(Palette.windowOpaque).offerShadow(dark: scheme == .dark)
            shape.fill(Palette.sheet)
        }
        .overlay { shape.strokeBorder(Palette.divider, lineWidth: 1).allowsHitTesting(false) }
        .contentShape(shape)
    }
}

/// One button in the accent: Relaunch to update, and at its end the new Nest's version with
/// the arrow that opens `UpdatePanel`.
private struct OfferButton: View {
    /// Nil when only engines update.
    let version: String?
    let relaunching: Bool
    @Environment(Shell.self) private var shell
    @Environment(\.accentColors) private var accent
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let shape = RoundedRectangle.rounded(Radius.card)
        // The narrowest bars have no room for the version.
        ViewThatFits(in: .horizontal) {
            halves(version: version)
            halves(version: nil)
        }
        .frame(height: 28)
        .foregroundStyle(accent.onFill)
        .clipShape(shape)
        .background { shape.fill(fill).offerShadow(dark: scheme == .dark) }
        .onGeometryChange(for: CGRect.self) {
            $0.frame(in: .named(WindowSpace.name))
        } action: {
            shell.updateOfferFrame = $0
        }
        .updateRestartAlert(.relaunch)
        // Hidden, replaced by a notice, or its bar squeezed or left.
        .onDisappear {
            if shell.overlay == .update {
                shell.close()
            }
        }
    }

    /// Opaque while relaunching too, so the rows behind never show through.
    private var fill: Color {
        relaunching ? Palette.windowOpaque.mix(with: accent.fill, by: 0.4) : accent.fill
    }

    private func halves(version: String?) -> some View {
        let open = shell.overlay == .update
        return HStack(spacing: 0) {
            Button {
                if open {
                    shell.close()
                }
                shell.startRestart(.relaunch)
            } label: {
                Text(relaunching ? "Relaunching..." : "Relaunch to update")
                    .font(.ui(TypeSize.callout, .semibold))
                    .lineLimit(1)
                    .padding(.horizontal, 12)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            }
            .buttonStyle(OfferHalfStyle())
            .disabled(relaunching)
            line.frame(width: 1)
            Button {
                shell.toggle(.update)
            } label: {
                HStack(spacing: 2) {
                    if let version {
                        Text(version)
                            .font(.ui(TypeSize.small))
                            .monospacedDigit()
                            .lineLimit(1)
                            .opacity(0.78)
                    }
                    Image(systemName: Icon.chevronRight)
                        .font(.system(size: 9, weight: .semibold))
                        .frame(width: 16)
                }
                .padding(.leading, version == nil ? 0 : 10)
                .padding(.trailing, version == nil ? 0 : 5)
                .frame(minWidth: 32, maxHeight: .infinity)
            }
            .buttonStyle(OfferHalfStyle())
            .background(open ? line : nil)
            .help("What's updating")
            .accessibilityLabel("What's updating")
            .accessibilityValue(open ? "Expanded" : "Collapsed")
        }
    }

    private var line: Color { accent.onFill.opacity(0.22) }
}

/// A half of the offer's button, a little lighter under the pointer.
private struct OfferHalfStyle: ButtonStyle {
    @Environment(\.accentColors) private var accent
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        HoverReader { hovering in
            configuration.label
                .background(accent.onFill.opacity(hovering && isEnabled ? 0.1 : 0))
                .contentShape(Rectangle())
                .opacity(configuration.isPressed ? 0.75 : 1)
                .pointerStyle(isEnabled ? .link : nil)
        }
    }
}

private struct UpdateRestartAlert: ViewModifier {
    let kind: UpdateRestart
    let inSettings: Bool
    @Environment(Shell.self) private var shell

    func body(content: Content) -> some View {
        let asks = shell.settingsOpen == inSettings
        let question = shell.updates.asking.flatMap { asks && $0.kind == kind ? $0 : nil }
        content.alert(
            question?.title ?? "",
            isPresented: Binding(
                get: { question != nil },
                set: { if !$0 { shell.updates.cancel() } }),
            presenting: question
        ) { question in
            Button(question.action) { shell.confirmRestart(question.kind) }
            Button("Cancel", role: .cancel) {}
        } message: { question in
            Text(question.about)
        }
    }
}

/// The squeezed bar's sign of the offer; a click on the rail opens the bar.
struct UpdateRailDot: View {
    @Environment(Shell.self) private var shell
    @Environment(\.accentColors) private var accent

    var body: some View {
        if let strip = shell.updates.strip {
            Circle().fill(accent.fill).frame(width: 8, height: 8)
                // Clear of a chat's dot scrolled behind it.
                .background { Circle().fill(Palette.windowOpaque).padding(-2) }
                .padding(.vertical, 8)
                .frame(maxWidth: .infinity)
                .help(Self.help(strip))
                .accessibilityLabel(Self.help(strip))
        }
    }

    private static func help(_ strip: UpdateStrip) -> String {
        if case .notice(let text) = strip {
            return text
        }
        return "Update available"
    }
}
