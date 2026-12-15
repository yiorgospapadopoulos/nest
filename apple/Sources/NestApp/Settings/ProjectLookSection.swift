import NestKit
import SwiftUI

/// The project's icon on its tab, its initials or a sprite in a colour, and its chat
/// background.
struct ProjectLookSection: View {
    let repo: Repo
    @Environment(Shell.self) private var shell

    var body: some View {
        let color = repo.iconColor ?? PixieColor.standard
        let initials = repo.icon == nil
        SettingsSection(title: "Look") {
            SettingsRow(label: "Tab icon") {
                DropdownMenu(title: initials ? "Initials" : "Pixie sprite") {
                    OptionItem(title: "Initials", detail: "", checked: initials) {
                        save { $0.mascot = nil }
                    }
                    OptionItem(title: "Pixie sprite", detail: "", checked: !initials) {
                        save { $0.mascot = $0.mascot ?? Mascot.choices.first }
                    }
                }
                .accessibilityLabel("Tab icon")
            }
            if !initials {
                SettingsRow(label: "Sprite") {
                    HStack(spacing: 2) {
                        ForEach(Mascot.choices, id: \.self) { mascot in
                            SpriteChoice(mascot: mascot, color: color, on: repo.icon == mascot) {
                                save { $0.mascot = mascot }
                            }
                        }
                    }
                }
            }
            SettingsRow(label: "Colour") {
                HStack(spacing: 6) {
                    ForEach(PixieColors.presets, id: \.self) { preset in
                        ColorSwatch(color: preset, on: !initials && color.uppercased() == preset) {
                            // The default colour is saved as no colour, so it follows the
                            // default.
                            let chosen = preset == PixieColor.standard ? nil : preset
                            save { $0.color = chosen }
                        }
                    }
                }
                .disabled(initials)
                .opacity(initials ? 0.4 : 1)
            }
            ProjectBackgroundRows(project: repo.name)
        }
    }

    private func save(_ change: @escaping @Sendable (inout NestKit.ProjectIcon) -> Void) {
        let name = repo.name
        shell.settingsChange("Could not save the project icon") {
            try await shell.app.changeIcon(of: name, change)
        }
    }
}

/// The project's own chat background image, in place of the one set in Appearance.
private struct ProjectBackgroundRows: View {
    let project: String
    @Environment(Shell.self) private var shell

    var body: some View {
        let settings = shell.settings.chatBackground
        let own = settings.projects[project]
        SettingsRow(label: "Chat background") {
            if let shown = settings.background(for: project) {
                BackgroundPreview(background: shown).padding(.trailing, 8)
            }
            DropdownMenu(title: own == nil ? "Same as Settings" : "Own image") {
                OptionItem(title: "Same as Settings", detail: "", checked: own == nil) {
                    if own != nil { shell.removeChatBackground(for: project) }
                }
                OptionItem(title: "Own image…", detail: "", checked: own != nil) {
                    shell.chooseChatBackground(for: project)
                }
            }
            .accessibilityLabel("Chat background")
        }
        if let own {
            BackgroundRows(background: own) { changed in
                shell.settings.chatBackground.projects[project] = changed
            }
        }
    }
}

private struct SpriteChoice: View {
    let mascot: Mascot
    let color: String
    let on: Bool
    let pick: () -> Void
    @Environment(\.accentColors) private var accent

    var body: some View {
        Button(action: pick) {
            HoverReader { hovering in
                SpriteView(mascot: mascot, color: color, size: 16)
                    .frame(width: 28, height: 26)
                    .background(
                        on ? accent.selection : hovering ? Palette.soft : .clear,
                        in: .rounded(Radius.row)
                    )
                    .contentShape(Rectangle())
            }
        }
        .buttonStyle(.plain)
        .pointerStyle(.link)
        .help(mascot.rawValue.capitalized)
        .accessibilityLabel("Sprite \(mascot.rawValue)")
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

private struct ColorSwatch: View {
    let color: String
    let on: Bool
    let pick: () -> Void

    var body: some View {
        Button(action: pick) {
            RoundedRectangle.rounded(5)
                .fill(Color(hex: color))
                .frame(width: 18, height: 18)
                .padding(4)
                .overlay {
                    if on {
                        RoundedRectangle.rounded(8).strokeBorder(Palette.t1, lineWidth: 1.5)
                    }
                }
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .pointerStyle(.link)
        .help(color)
        .accessibilityLabel("Colour \(PixieColor.name(of: color))")
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}
