import NestKit
import SwiftUI

/// The pixies with Open, Show hidden pixies and New pixie, then what new pixies start
/// with and the habits' switches (B81). Where reports go is in Notifications (B85).
struct PixiesPage: View {
    var body: some View {
        PixieListSection()
        PixieDefaultsSections()
    }
}

private struct PixieListSection: View {
    @Environment(Shell.self) private var shell
    @State private var newPixieOpen = false

    var body: some View {
        let pixies = shell.listedPixies
        SettingsSection(title: "Your pixies", bare: true) {
            VStack(alignment: .leading, spacing: 0) {
                if pixies.isEmpty {
                    Text("No pixies yet")
                        .font(.ui(TypeSize.ui))
                        .foregroundStyle(Palette.t3)
                        .padding(.vertical, 8)
                        .overlay(alignment: .bottom) { Separator() }
                }
                ForEach(pixies) { pixie in
                    SettingsListRow(
                        title: pixie.name, detail: pixie.hidden ? "Hidden" : pixie.autonomy.label
                    ) {
                        SpriteView(mascot: pixie.mascot, color: pixie.color, size: 20)
                            .frame(width: 26, height: 26)
                            .background(Palette.soft, in: .rounded(6))
                            .opacity(pixie.hidden ? 0.5 : 1)
                    } trailing: {
                        Button("Open") {
                            shell.openPixie(pixie.id)
                            shell.showMainWindow()
                        }
                        .buttonStyle(.nest(.soft))
                        .accessibilityLabel("Open \(pixie.name)")
                    }
                }
            }
            .overlay(alignment: .top) { Separator() }
            SettingsRow(label: "Show hidden pixies") {
                Switch(isOn: shell.showsHiddenPixies) { shell.showsHiddenPixies.toggle() }
                    .accessibilityLabel("Show hidden pixies")
            }
            CanPushRow()
            Button {
                newPixieOpen = true
            } label: {
                Label("New pixie", systemImage: Icon.plus)
            }
            .buttonStyle(.nest(.soft))
            .padding(.top, 10)
            .newPixieSheet(isPresented: $newPixieOpen, fromSettings: true)
        }
    }
}

/// One global choice, not per pixie (D160).
private struct CanPushRow: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.limitSettings
        SettingsRow(label: "Pixies and subagents can push") {
            Switch(isOn: store.settings?.canPush ?? false) {
                shell.settingsChange("Could not change the pixie settings") {
                    try await store.update { $0.canPush.toggle() }
                }
            }
            .accessibilityLabel("Pixies and subagents can push")
        }
        .disabled(store.settings == nil)
        .task { try? await store.load() }
    }
}

private struct PixieDefaultsSections: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.pixieSettings
        let settings = store.settings ?? PixieSettings()
        let loaded = store.settings != nil
        Group {
            SettingsSection(title: "New pixies start with") {
                SettingsRow(label: "Model", help: PixieSettingsText.modelHelp) {
                    // Claude's models: new pixies run on Claude (B94: no default entry).
                    let title = shell.agents.label(for: settings.model)
                    let claude = ModelSection(
                        provider: ProviderInfo.claude,
                        title: shell.providers.displayName(ProviderInfo.claude), detail: "",
                        catalog: shell.agents.catalog)
                    ModelPicker(
                        sections: [ModelListSection(claude, provider: nil, model: settings.model)]
                    ) { _, entry in
                        change { $0.model = entry.id }
                    } label: { _ in
                        DropdownLabel(
                            title: title,
                            mark: ModelMark(provider: ProviderInfo.claude, local: false))
                    }
                    .buttonStyle(.plain)
                    .pointerStyle(.link)
                    .accessibilityLabel("Model: \(title)")
                }
                SettingsRow(label: "Autonomy", help: PixieSettingsText.autonomyHelp) {
                    DropdownMenu(title: settings.autonomy.label, width: 130) {
                        ForEach(Autonomy.choices, id: \.self) { autonomy in
                            Button(autonomy.label) { change { $0.autonomy = autonomy } }
                        }
                    }
                }
                SettingsRow(label: "Project files", help: PixieSettingsText.projectFilesHelp) {
                    Segmented(
                        options: ProjectAccess.choices.map { ($0, $0.label) },
                        selection: settings.projectAccess
                    ) { access in change { $0.projectAccess = access } }
                }
                NumberRow(
                    label: "Chats running at once", help: PixieSettingsText.maxRunningHelp,
                    value: settings.maxRunning,
                    choices: PixieSettingsText.maxRunningChoices
                ) { value in change { $0.maxRunning = value } }
                NumberRow(
                    label: "Chats started per day", help: PixieSettingsText.maxPerDayHelp,
                    value: settings.maxPerDay,
                    choices: PixieSettingsText.maxPerDayChoices
                ) { value in change { $0.maxPerDay = value } }
            }
            SettingsSection(title: "Habits") {
                SettingsRow(label: "Pause all habits") {
                    Switch(isOn: settings.habitsPaused) {
                        change { $0.habitsPaused.toggle() }
                    }
                    .accessibilityLabel("Pause all habits")
                }
                SettingsRow(
                    label: "Skip habit runs when Claude usage is over",
                    help: PixieSettingsText.habitUsageHelp
                ) {
                    DropdownMenu(title: "\(settings.habitUsagePercent)%", width: 100) {
                        ForEach(
                            PixieSettingsText.choices(
                                PixieSettingsText.habitUsageChoices,
                                including: settings.habitUsagePercent), id: \.self
                        ) { percent in
                            Button("\(percent)%") { change { $0.habitUsagePercent = percent } }
                        }
                    }
                }
            }
        }
        .disabled(!loaded)
        .task { try? await store.load() }
    }

    private func change(_ apply: @escaping (inout PixieSettings) -> Void) {
        let store = shell.model.pixieSettings
        shell.settingsChange("Could not change the pixie settings") {
            try await store.update(apply)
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
            DropdownMenu(title: "\(value)", width: 70) {
                ForEach(PixieSettingsText.choices(choices, including: value), id: \.self) {
                    choice in
                    Button("\(choice)") { pick(choice) }
                }
            }
        }
    }
}
