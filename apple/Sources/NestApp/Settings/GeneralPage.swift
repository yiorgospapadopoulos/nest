import NestKit
import SwiftUI

/// Settings > General (B177.8.9).
struct GeneralPage: View {
    var body: some View {
        KeepAwakeRow()
        EditorRow()
        // Dictation uses Apple's recogniser, so there is nothing to choose; the row says so,
        // as the other apps have a menu here (B173).
        SettingsRow(
            label: "Voice input",
            help:
                "The mic uses Apple's speech recognition on this Mac, so there is nothing to choose or download."
        ) { SettingsValue(text: "Built into macOS") }
    }
}

/// Whether the computer stays awake while any chat works (B177.1).
private struct KeepAwakeRow: View {
    @Environment(Shell.self) private var shell

    private static let label = "Keep the computer awake while chats work"

    var body: some View {
        let store = shell.model.limitSettings
        SettingsRow(label: Self.label, first: true) {
            Switch(isOn: store.settings?.keepAwake ?? true) {
                shell.settingsChange("Could not change the setting") {
                    try await store.update { $0.keepAwake.toggle() }
                }
            }
            .accessibilityLabel(Self.label)
        }
        .padding(.top, 24)
        .disabled(store.settings == nil)
        .task { try? await store.load() }
    }
}

/// The editor Open in's shortcut opens (B152), while this Mac has any.
private struct EditorRow: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let editors = shell.app.editors
        if !shell.isRemote, let current = editors.defaultEditor {
            SettingsRow(label: "Default editor") {
                DropdownMenu(title: current.name) {
                    ForEach(editors.installed) { editor in
                        Button(editor.name) {
                            shell.settingsChange("Could not change the default editor") {
                                try await shell.app.setDefaultEditor(editor.id)
                            }
                        }
                    }
                }
                .accessibilityLabel("Default editor")
            }
        }
    }
}
