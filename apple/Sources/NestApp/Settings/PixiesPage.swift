import NestKit
import SwiftUI

/// Settings > Pixies (B81, B177.8.9): the habits' switch, what new pixies start with, and the
/// limits every pixie has. The pixies themselves are in the Pixies list.
struct PixiesPage: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.pixieSettings
        let settings = store.settings ?? PixieSettings()
        Group {
            SettingsSection(title: "Habits") {
                SettingsRow(label: "Pause all habits") {
                    Switch(isOn: settings.habitsPaused) { change { $0.habitsPaused.toggle() } }
                        .accessibilityLabel("Pause all habits")
                }
            }
            SettingsSection(title: "New pixies start with") {
                SettingsRow(label: "Model", help: PixieSettingsText.modelHelp) {
                    ClaudeModelMenu(model: settings.model) { model in
                        change { $0.model = model }
                    }
                }
                AutonomyRow(current: settings.autonomy) { autonomy in
                    change { $0.autonomy = autonomy }
                }
                SettingsRow(label: "Project files", help: PixieSettingsText.projectFilesHelp) {
                    DropdownMenu(title: settings.projectAccess.label) {
                        ForEach(ProjectAccess.choices, id: \.self) { access in
                            OptionItem(
                                title: access.label, detail: access.summary,
                                checked: access == settings.projectAccess
                            ) { change { $0.projectAccess = access } }
                        }
                    }
                    .accessibilityLabel("Project files")
                }
            }
            SettingsSection(title: "Limits") {
                HabitUsageRow(percent: settings.habitUsagePercent) { percent in
                    change { $0.habitUsagePercent = percent }
                }
                NumberRow(
                    label: "Chats running at once", help: PixieSettingsText.maxRunningHelp,
                    value: settings.maxRunning, choices: PixieSettingsText.maxRunningChoices
                ) { value in change { $0.maxRunning = value } }
                NumberRow(
                    label: "Chats started per day", help: PixieSettingsText.maxPerDayHelp,
                    value: settings.maxPerDay, choices: PixieSettingsText.maxPerDayChoices
                ) { value in change { $0.maxPerDay = value } }
            }
        }
        .disabled(store.settings == nil)
        .task { try? await store.load() }
    }

    private func change(_ apply: @escaping (inout PixieSettings) -> Void) {
        let store = shell.model.pixieSettings
        shell.settingsChange("Could not change the pixie settings") {
            try await store.update(apply)
        }
    }
}

private struct AutonomyRow: View {
    let current: Autonomy
    let pick: (Autonomy) -> Void

    var body: some View {
        SettingsRow(
            label: "Autonomy", help: PixieSettingsText.autonomyHelp
        ) {
            DropdownMenu(title: current.label) {
                ForEach(Autonomy.choices, id: \.self) { autonomy in
                    OptionItem(
                        title: autonomy.label, detail: autonomy.summary,
                        checked: autonomy == current
                    ) { pick(autonomy) }
                }
            }
            .accessibilityLabel("Autonomy")
        }
    }
}

/// Above how much of Claude's limits habits wait.
private struct HabitUsageRow: View {
    let percent: Int
    let pick: (Int) -> Void

    private static let label = "Skip habit runs when Claude usage is over"

    var body: some View {
        SettingsRow(
            label: Self.label, help: PixieSettingsText.habitUsageHelp
        ) {
            DropdownMenu(title: "\(percent)%") {
                let choices = PixieSettingsText.choices(
                    PixieSettingsText.habitUsageChoices, including: percent)
                ForEach(choices, id: \.self) { choice in
                    OptionItem(title: "\(choice)%", detail: "", checked: choice == percent) {
                        pick(choice)
                    }
                }
            }
            .accessibilityLabel(Self.label)
        }
    }
}

/// A number picked from a few choices, keeping one set elsewhere.
private struct NumberRow: View {
    let label: String
    let help: String
    let value: Int
    let choices: [Int]
    let pick: (Int) -> Void

    var body: some View {
        SettingsRow(label: label, help: help) {
            DropdownMenu(title: "\(value)") {
                ForEach(PixieSettingsText.choices(choices, including: value), id: \.self) {
                    choice in
                    OptionItem(title: "\(choice)", detail: "", checked: choice == value) {
                        pick(choice)
                    }
                }
            }
            .accessibilityLabel(label)
        }
    }
}

/// A menu of Claude's models only, for what always runs on Claude (B94: no default entry).
struct ClaudeModelMenu: View {
    let model: String?
    let pick: (String?) -> Void
    @Environment(Shell.self) private var shell

    var body: some View {
        let title = shell.agents.label(for: model)
        let claude = ModelSection(
            provider: ProviderInfo.claude,
            title: shell.providers.displayName(ProviderInfo.claude), detail: "",
            catalog: shell.agents.catalog)
        ModelPicker(sections: [ModelListSection(claude, provider: nil, model: model)]) { _, entry in
            pick(entry.id)
        } label: { _ in
            DropdownLabel(
                title: title, mark: ModelMark(provider: ProviderInfo.claude, local: false))
        }
        .buttonStyle(.plain)
        .pointerStyle(.link)
        .accessibilityLabel("Model: \(title)")
    }
}
