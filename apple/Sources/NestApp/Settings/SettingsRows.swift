import NestKit
import SwiftUI

extension EnvironmentValues {
    /// Inside Settings (B177.8.9): small switches without colour, and buttons and menus on a
    /// stronger fill.
    @Entry var settingsLook = false
}

/// A heading over its rows; each row has a thin line over it.
struct SettingsSection<Content: View>: View {
    let title: String
    /// What the title means, shown while the pointer rests on it (B173).
    var help: String?
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if !title.isEmpty {
                SettingsHeading(title: title, help: help) {}
            }
            content()
        }
    }
}

/// A section's heading, with a secondary word after it and what belongs at its far end.
struct SettingsHeading<Trailing: View>: View {
    let title: String
    var detail: String?
    var help: String?
    @ViewBuilder let trailing: () -> Trailing

    var body: some View {
        HStack(spacing: 8) {
            SettingsTitle(title: title).settingsHelp(help)
            if let detail {
                Text(detail).settingsHelp(help)
            }
            Spacer(minLength: 8)
            HStack(spacing: 4) { trailing() }
        }
        .font(.ui(TypeSize.button))
        .foregroundStyle(Palette.t2)
        .settingsHeadingSpace()
    }
}

/// A section's name: the only bold words on a page, so the sections stand out from their rows.
struct SettingsTitle: View {
    let title: String

    var body: some View {
        Text(title)
            .font(.ui(15, .bold))
            .foregroundStyle(Palette.t1)
            .accessibilityAddTraits(.isHeader)
    }
}

extension View {
    /// The room around a section's name: far from the section above, close to its own rows.
    func settingsHeadingSpace() -> some View {
        padding(.top, 36).padding(.bottom, 10)
    }
}

/// Two columns of sections side by side, such as the notifications that need the user beside
/// the others.
struct SettingsHalves<Half, Content: View>: View {
    private let halves: [Half]
    private let content: (Half) -> Content

    init(_ halves: [Half], @ViewBuilder content: @escaping (Half) -> Content) {
        self.halves = halves
        self.content = content
    }

    var body: some View {
        HStack(alignment: .top, spacing: 42) {
            ForEach(Array(halves.enumerated()), id: \.offset) { _, half in
                VStack(alignment: .leading, spacing: 0) { content(half) }
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }
}

/// The columns Settings' rows share; the middle one gives way in a narrow window.
enum SettingsColumns {
    static let label = 210.0
    static let caption = 84.0
    static let plot = 366.0
    static let middle = caption + plot
    static let gap = 16.0
    /// The least height of a row.
    static let row = 46.0
}

/// A label on the left, after an optional leading view such as a grip, what its setting is
/// about in the middle, and its control on the right, under a thin line.
struct SettingsRow<Leading: View, Middle: View, Control: View>: View {
    let label: String
    /// What the label means, shown while the pointer rests on it (B173).
    var help: String?
    /// Its label and control at the top, beside a middle of several lines.
    var tall = false
    /// A page's first row without a heading over it has no line either.
    var first = false
    @ViewBuilder let leading: () -> Leading
    @ViewBuilder let middle: () -> Middle
    @ViewBuilder let control: () -> Control

    var body: some View {
        let middle = middle()
        let plain = Middle.self == EmptyView.self || (middle as? any OptionalView)?.isNil == true
        HStack(alignment: tall ? .top : .center, spacing: 0) {
            HStack(spacing: 8) {
                leading()
                if plain {
                    words
                } else {
                    // On one line while it fits; a longer label wraps well clear of the middle.
                    ViewThatFits(in: .horizontal) {
                        words.lineLimit(1).padding(.trailing, 5)
                        words.padding(.trailing, 14)
                    }
                }
            }
            .frame(width: plain ? nil : SettingsColumns.label, alignment: .leading)
            if !plain {
                middle
                    .font(.ui(TypeSize.button))
                    .foregroundStyle(Palette.t2)
                    .frame(maxWidth: SettingsColumns.middle, alignment: .leading)
            }
            Spacer(minLength: SettingsColumns.gap)
            HStack(spacing: 8) { control() }
                .layoutPriority(1)
        }
        .padding(.vertical, tall ? 13 : 8)
        .frame(minHeight: SettingsColumns.row)
        .overlay(alignment: .top) {
            if !first { Separator() }
        }
    }

    private var words: some View {
        Text(label)
            .font(.ui(TypeSize.body))
            .fixedSize(horizontal: false, vertical: true)
            .settingsHelp(help)
    }
}

/// An `if` without its view, so a row with nothing to draw gives its label the room.
private protocol OptionalView {
    var isNil: Bool { get }
}

extension Optional: OptionalView where Wrapped: View {
    fileprivate var isNil: Bool {
        guard let wrapped = self else { return true }
        return (wrapped as? any OptionalView)?.isNil == true
    }
}

extension SettingsRow where Leading == EmptyView, Middle == EmptyView {
    init(
        label: String, help: String? = nil, tall: Bool = false, first: Bool = false,
        @ViewBuilder control: @escaping () -> Control
    ) {
        self.init(
            label: label, help: help, tall: tall, first: first,
            leading: { EmptyView() }, middle: { EmptyView() }, control: control)
    }
}

extension SettingsRow where Leading == EmptyView {
    init(
        label: String, help: String? = nil, tall: Bool = false, first: Bool = false,
        @ViewBuilder middle: @escaping () -> Middle,
        @ViewBuilder control: @escaping () -> Control
    ) {
        self.init(
            label: label, help: help, tall: tall, first: first,
            leading: { EmptyView() }, middle: middle, control: control)
    }
}

extension SettingsRow where Middle == EmptyView {
    init(
        label: String, help: String? = nil, @ViewBuilder leading: @escaping () -> Leading,
        @ViewBuilder control: @escaping () -> Control
    ) {
        self.init(
            label: label, help: help, leading: leading, middle: { EmptyView() },
            control: control)
    }
}

/// A risk, the one thing Settings says without being asked: a red sign and a few words.
struct SettingsRisk: View {
    let text: String
    /// The whole sentence, shown while the pointer rests on it.
    var help: String?

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: Icon.warning)
                .font(.system(size: 10.5))
                .foregroundStyle(Color.nearlyFull)
            Text(text)
                .font(.ui(TypeSize.button))
                .foregroundStyle(Palette.t2)
                .lineLimit(1)
        }
        .fixedSize()
        .contentShape(Rectangle())
        .settingsHelp(help)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(help ?? text)
    }
}

extension View {
    /// Plain text shown while the pointer rests here, with no mark of its own (B173).
    @ViewBuilder func settingsHelp(_ text: String?) -> some View {
        if let text {
            help(text)
        } else {
            self
        }
    }
}

/// A list row: an icon, a title with an optional line under it, and its controls.
struct SettingsListRow<Leading: View, Trailing: View>: View {
    let title: String
    /// The title in its own fonts, such as a server's app and address (B174); `title` stays
    /// its plain words.
    var styledTitle: Text?
    var detail: String?
    var mono = false
    /// A line under the detail in the wait colour, with the warning sign (B106).
    var warning: String?
    /// Greys all but the controls, such as a model whose server is not running (B174).
    var dimmed = false
    /// While set, the title is a field that edits it in place, starting from `initial`;
    /// `done` gets the text, or nil when cancelled.
    var rename: (initial: String, done: (String?) -> Void)?
    @ViewBuilder let leading: () -> Leading
    @ViewBuilder let trailing: () -> Trailing

    var body: some View {
        HStack(spacing: 10) {
            leading().opacity(dimmed ? 0.45 : 1)
            VStack(alignment: .leading, spacing: 1) {
                if let rename {
                    InlineField(
                        label: "Name", initial: rename.initial, font: .ui(TypeSize.ui, .medium),
                        center: false, done: rename.done
                    )
                    .frame(maxWidth: 220)
                } else if let styledTitle {
                    styledTitle.lineLimit(1).accessibilityLabel(title)
                } else {
                    Text(title).font(.ui(TypeSize.ui, .medium)).lineLimit(1)
                }
                if let detail {
                    Text(detail)
                        .font(mono ? .mono(TypeSize.meta) : .ui(TypeSize.meta))
                        .foregroundStyle(Palette.t3)
                        .lineLimit(2)
                        .truncationMode(.middle)
                }
                if let warning {
                    WarningLine(text: warning)
                }
            }
            .opacity(dimmed ? 0.45 : 1)
            Spacer(minLength: 8)
            HStack(spacing: 6) { trailing() }
        }
        .padding(.vertical, 8)
        .overlay(alignment: .top) { Separator() }
    }
}

/// A boxed checkmark, filled while on: several of many, such as what the top bar shows.
struct SettingsCheckBox: View {
    let on: Bool

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 4)
                .fill(on ? Palette.t1 : Color.clear)
            RoundedRectangle(cornerRadius: 4)
                .strokeBorder(on ? Palette.t1 : Palette.t3, lineWidth: 1.5)
            Image(systemName: Icon.check)
                .font(.system(size: 10, weight: .bold))
                .foregroundStyle(Palette.windowOpaque)
                .opacity(on ? 1 : 0)
        }
        .frame(width: 16, height: 16)
    }
}

/// A ring, thick while on, so its centre reads as a dot: one of many, such as the account
/// chats run on (B173).
struct SettingsRadio: View {
    let on: Bool

    var body: some View {
        Circle()
            .strokeBorder(on ? Palette.t1 : Palette.t3, lineWidth: on ? 4.5 : 1.5)
            .frame(width: 14, height: 14)
    }
}

/// A list's square badge: a letter or two, or a symbol.
struct SettingsBadge: View {
    var text: String?
    var symbol: String?

    var body: some View {
        Group {
            if let symbol {
                Image(systemName: symbol).font(.system(size: 11))
            } else {
                Text(text ?? "").font(.ui(10.5, .semibold))
            }
        }
        .foregroundStyle(Palette.t2)
        .frame(width: 26, height: 26)
        .background(Palette.soft, in: .rounded(6))
    }
}

/// Text in the secondary colour beside a control, in mono for paths and addresses.
struct SettingsValue: View {
    let text: String
    var mono = false

    var body: some View {
        Text(text)
            .font(mono ? .mono(TypeSize.meta) : .ui(TypeSize.ui))
            .foregroundStyle(Palette.t2)
            .lineLimit(1)
            .truncationMode(.middle)
            .textSelection(.enabled)
    }
}

/// A short failure line under a control.
struct SettingsFailure: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.ui(TypeSize.meta))
            .foregroundStyle(StatusTone.failed.color)
            .textSelection(.enabled)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.vertical, 6)
    }
}

extension Shell {
    /// Runs a settings change, saying in a toast when it fails.
    func settingsChange(_ failure: String, _ action: @escaping @MainActor () async throws -> Void) {
        Task {
            do {
                try await action()
            } catch {
                show(error, doing: failure)
            }
        }
    }
}
