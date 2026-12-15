import NestKit
import SwiftUI

/// Settings > Appearance (B177.8.9): the mode and accent, the image behind the chats, the pixie
/// pill, and how many panes the workspace builds up to.
struct AppearancePage: View {
    var body: some View {
        SettingsSection(title: "Theme") {
            ModeRow()
            AccentRow()
        }
        ChatBackgroundSection()
        PillSection()
        PanesSection()
    }
}

/// The three modes as small windows; a click on one chooses it.
private struct ModeRow: View {
    private static let modes: [(mode: ThemeMode, title: String)] = [
        (.auto, "Auto"), (.light, "Light"), (.dark, "Dark"),
    ]
    @Environment(Shell.self) private var shell

    var body: some View {
        let settings = shell.settings
        SettingsRow(label: "Mode") {
            HStack(spacing: 16) {
                ForEach(Self.modes, id: \.mode) { mode, title in
                    LookChoice(title: title, selected: mode == settings.theme) {
                        settings.theme = mode
                    } drawing: { selected in
                        ModeWindow(mode: mode)
                            .overlay {
                                if selected {
                                    RoundedRectangle.rounded(8)
                                        .strokeBorder(Palette.t1, lineWidth: 1.5)
                                        .padding(-3.5)
                                }
                            }
                    }
                }
            }
            .padding(.vertical, 8)
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Mode")
        }
    }
}

/// A drawing over its name that is its own button.
private struct LookChoice<Drawing: View>: View {
    let title: String
    let selected: Bool
    let pick: () -> Void
    @ViewBuilder let drawing: (Bool) -> Drawing

    var body: some View {
        Button(action: pick) {
            HoverReader { hovering in
                VStack(spacing: 8) {
                    drawing(selected)
                    Text(title)
                        .font(.ui(TypeSize.button))
                        .foregroundStyle(selected || hovering ? Palette.t1 : Palette.t2)
                        .fixedSize()
                }
                .contentShape(Rectangle())
            }
        }
        .buttonStyle(.plain)
        .pointerStyle(.link)
        .accessibilityLabel(title)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// A small window in the mode's own colours; Auto is half of each.
private struct ModeWindow: View {
    let mode: ThemeMode

    private static let size = CGSize(width: 84, height: 54)

    var body: some View {
        let light = window.environment(\.colorScheme, .light)
        let dark = window.environment(\.colorScheme, .dark)
        Group {
            switch mode {
            case .light: light
            case .dark: dark
            case .auto:
                light.overlay {
                    dark.mask(alignment: .trailing) { Rectangle().frame(width: 42) }
                }
            }
        }
        .clipShape(.rounded(5))
        .overlay { RoundedRectangle.rounded(5).strokeBorder(Palette.divider) }
    }

    private var window: some View {
        ZStack(alignment: .topLeading) {
            Palette.windowOpaque
            Palette.side.frame(width: 22)
            lines([12, 12, 12], x: 5, y: 10)
            lines([38, 26, 32], x: 32, y: 13)
        }
        .frame(width: Self.size.width, height: Self.size.height)
    }

    private func lines(_ widths: [Double], x: Double, y: Double) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(Array(widths.enumerated()), id: \.offset) { _, width in
                Palette.t3.frame(width: width, height: 2)
            }
        }
        .offset(x: x, y: y)
    }
}

private struct AccentRow: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let settings = shell.settings
        SettingsRow(label: "Accent colour") {
            HStack(spacing: 18) {
                ForEach(AccentName.allCases, id: \.self) { name in
                    LookChoice(
                        title: name.rawValue.capitalized, selected: settings.accent == name
                    ) {
                        settings.accent = name
                    } drawing: { selected in
                        Circle()
                            .fill(Color(Theme.accent(name).fill))
                            .frame(width: 20, height: 20)
                            .overlay {
                                if selected {
                                    Circle().strokeBorder(Palette.t1, lineWidth: 1.5)
                                        .padding(-3.5)
                                }
                            }
                    }
                }
            }
            .padding(.vertical, 8)
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Accent colour")
        }
    }
}

/// The global chat background: an image behind the chat panes with its visibility while
/// no chat is open and once chats are open, and its grain. A project's own image is on its
/// page.
private struct ChatBackgroundSection: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let background = shell.settings.chatBackground
        let global = background.image.map {
            background.background(for: nil) ?? ChatBackground(image: $0)
        }
        SettingsSection(title: "Chat background") {
            SettingsRow(label: "Image") {
                if let global {
                    BackgroundPreview(background: global).padding(.trailing, 8)
                }
                ImageButtons(hasImage: global != nil) {
                    shell.chooseChatBackground()
                } remove: {
                    shell.removeChatBackground()
                }
            }
            if let global {
                BackgroundRows(background: global) { changed in
                    shell.settings.chatBackground.emptyVisibility = changed.emptyVisibility
                    shell.settings.chatBackground.chatsVisibility = changed.chatsVisibility
                    shell.settings.chatBackground.grain = changed.grain
                }
            }
        }
    }
}

/// The pixies around the notch (B114): shown or not and their order, and while
/// Accessibility is not granted, the ask for it so the wings can use the free menu bar.
private struct PillSection: View {
    @Environment(Shell.self) private var shell
    @Environment(AppController.self) private var controller

    private static let orders: [(order: IslandOrder, title: String)] = [
        (.newestFirst, "Newest first"), (.oldestFirst, "Oldest first"),
    ]

    var body: some View {
        let island = shell.model.island
        SettingsSection(title: "Pixie pill") {
            SettingsRow(label: "Show the pixie pill") {
                Switch(isOn: island.shown) { island.shown.toggle() }
                    .accessibilityLabel("Show the pixie pill")
            }
            SettingsRow(label: "Order in the pill") {
                DropdownMenu(title: Self.orders.first { $0.order == island.order }?.title ?? "-") {
                    ForEach(Self.orders, id: \.order) { order, title in
                        OptionItem(title: title, detail: "", checked: order == island.order) {
                            island.order = order
                        }
                    }
                }
                .accessibilityLabel("Order in the pill")
            }
            if controller.island?.trusted != true {
                SettingsRow(label: "Use the free menu bar space") {
                    Button("Allow") { controller.island?.allowAccessibility() }
                        .buttonStyle(.nest(.soft))
                }
            }
        }
    }
}

/// How many panes opening chats builds up to.
private struct PanesSection: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let settings = shell.settings
        SettingsSection(title: "Panes") {
            SettingsRow(label: "Most panes at once") {
                DropdownMenu(title: settings.paneGrid.label) {
                    ForEach(PaneGrid.allCases, id: \.self) { grid in
                        OptionItem(
                            title: grid.label, detail: "", checked: grid == settings.paneGrid
                        ) {
                            settings.paneGrid = grid
                        }
                    }
                }
                .accessibilityLabel("Most panes at once")
            }
        }
    }
}
