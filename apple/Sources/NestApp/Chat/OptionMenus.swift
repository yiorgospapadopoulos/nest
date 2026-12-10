import NestKit
import SwiftUI

/// A selector that reads as plain text, highlights on hover and opens a list. Its title
/// truncates when the row is short of room; `tint` colours it instead of the greys, and
/// `chevron` adds a small one after it.
struct QuietMenu<Items: View>: View {
    let title: String
    let help: String
    var tint: Color?
    var chevron = false
    @ViewBuilder let items: () -> Items
    @State private var hovering = false

    var body: some View {
        Menu {
            items()
        } label: {
            HStack(spacing: 4) {
                Text(title)
                    .lineLimit(1)
                    .truncationMode(.tail)
                if chevron {
                    Image(systemName: Icon.chevron)
                        .font(.system(size: 8, weight: .semibold))
                }
            }
            .font(.ui(TypeSize.button))
            .foregroundStyle(tint ?? (hovering ? Palette.t1 : Palette.t2))
            .padding(.horizontal, 6)
            .frame(height: Metrics.buttonHeight)
            .background(hovering ? Palette.soft : .clear, in: .rounded(Radius.button))
            .contentShape(Rectangle())
        }
        .menuStyle(.button)
        .buttonStyle(.plain)
        .pointerStyle(.link)
        .menuIndicator(.hidden)
        .fixedSize(horizontal: false, vertical: true)
        .onHover { hovering = $0 }
        .help(help)
        .accessibilityLabel("\(help): \(title)")
    }
}

/// A checkmarked menu item with a one-line description; greyed while `disabled`, its
/// description in the wait colour while it `warns` (B106).
struct OptionItem: View {
    let title: String
    let detail: String
    let checked: Bool
    var disabled = false
    var warns = false
    let pick: () -> Void

    var body: some View {
        Toggle(isOn: Binding(get: { checked }, set: { _ in pick() })) {
            Text(title)
            if warns {
                Text(detail).foregroundStyle(StatusTone.waiting.color)
            } else if !detail.isEmpty {
                Text(detail)
            }
        }
        .disabled(disabled)
    }
}

/// "Change model" as a soft button that opens the chat's model list, for a local chat's
/// warning bar and its server-down card (B106).
struct ChangeModelMenu: View {
    let chat: String
    var kind = NestButtonStyle.Kind.soft
    @Environment(Shell.self) private var shell

    var body: some View {
        let options = ChatOptions(
            chat: chat, live: shell.isDraft(chat) ? nil : chat, pixie: false, shell: shell)
        ModelPicker(sections: options.sections, edge: .top) { section, entry in
            options.pick(entry, in: section)
        } label: { _ in
            Text("Change model")
        }
        .buttonStyle(.nest(kind))
        .fixedSize()
    }
}

/// The model's own thinking levels, no default entry (B94).
struct ThinkingItems: View {
    let model: String?
    let effort: Effort?
    /// The chat's engine's models; nil for Claude Code's.
    var catalog: ModelCatalog?
    let pick: (Effort) -> Void
    @Environment(Shell.self) private var shell

    var body: some View {
        let catalog = catalog ?? shell.agents.catalog
        let levels = catalog.thinkingLevels(for: model)
        Section("Thinking") {
            if levels.isEmpty {
                Button("Not available for this model") {}.disabled(true)
            } else {
                ForEach(levels, id: \.self) { level in
                    OptionItem(title: level.label, detail: "", checked: effort == level) {
                        pick(level)
                    }
                }
            }
        }
    }
}

/// The permission modes with their descriptions: Auto only for models that offer it, no
/// default entry (B94).
struct PermissionItems: View {
    let modes: [PermissionMode]
    let current: PermissionMode?
    let pick: (PermissionMode) -> Void

    var body: some View {
        Section("Permission mode") {
            ForEach(modes, id: \.self) { option in
                OptionItem(
                    title: option.label, detail: option.summary, checked: current == option
                ) { pick(option) }
            }
        }
    }
}
