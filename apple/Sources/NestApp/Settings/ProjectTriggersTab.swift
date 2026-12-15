import NestKit
import SwiftUI

/// A project's GitHub triggers (B148): each starts a chat here when its events happen. One is
/// added or edited under the list.
struct ProjectTriggersTab: View {
    let repo: Repo
    @State var editing: Editing?
    @Environment(Shell.self) private var shell
    @State private var activity: [String: TriggerActivity] = [:]

    /// The trigger in the form; a nil id is a new one.
    struct Editing: Identifiable {
        var trigger: ChatTrigger?
        var draft: TriggerDraft { trigger.map(TriggerDraft.init) ?? TriggerDraft() }
        var id: String { trigger?.id ?? "new" }
    }

    init(repo: Repo, editing: Editing? = nil) {
        self.repo = repo
        _editing = State(initialValue: editing)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            SettingsHeading(title: "Triggers", help: TriggerText.triggerNote) {
                if repo.remoteURL != nil {
                    AddLink(title: "Add trigger") { editing = Editing() }
                }
            }
            if repo.remoteURL == nil {
                note(TriggerText.noRemote)
            } else if repo.triggers.isEmpty {
                note(TriggerText.empty)
            } else {
                ForEach(repo.triggers) { row($0) }
            }
            if let editing {
                TriggerEditor(repo: repo.name, trigger: editing.trigger, draft: editing.draft) {
                    self.editing = nil
                }
                // Another trigger starts from its own values.
                .id(editing.id)
            }
        }
        .task(id: repo.triggers) {
            activity = (try? await shell.app.triggerActivity(of: repo.name)) ?? activity
        }
    }

    private func row(_ trigger: ChatTrigger) -> some View {
        SettingsRow(
            label: trigger.name,
            middle: {
                HStack(spacing: 12) {
                    let summary = TriggerText.summary(trigger)
                    Text(summary).lineLimit(1).help(summary)
                    Spacer(minLength: 0)
                    if let last = TriggerText.activity(activity[trigger.id], now: .now) {
                        Text(last).lineLimit(1).fixedSize()
                    }
                }
            }
        ) {
            Button("Edit") { editing = Editing(trigger: trigger) }
                .buttonStyle(.nest(.soft))
                .accessibilityLabel("Edit \(trigger.name)")
            Switch(isOn: trigger.enabled) {
                let name = repo.name
                shell.settingsChange("Could not change \(trigger.name)") {
                    try await shell.app.switchTrigger(name, id: trigger.id, on: !trigger.enabled)
                }
            }
            .accessibilityLabel("\(trigger.name) on")
        }
    }

    private func note(_ text: String) -> some View {
        Text(text)
            .font(.ui(TypeSize.button))
            .foregroundStyle(Palette.t2)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .overlay(alignment: .top) { Separator() }
    }
}

/// A trigger's name, the events, the filters, and what the chat is told.
private struct TriggerEditor: View {
    let repo: String
    let trigger: ChatTrigger?
    @State var draft: TriggerDraft
    let close: () -> Void
    @Environment(Shell.self) private var shell
    @State private var saving = false
    @State private var removing = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            heading
            SettingsRow(
                label: "Name",
                middle: { CardField(placeholder: "Fix failing CI on main", text: $draft.name) }
            ) {
            }
            SettingsRow(label: "When", tall: true, middle: { events }) {}
            SettingsRow(
                label: "Labels", help: "Commas between them, such as bug, urgent. Empty is any.",
                middle: { CardField(placeholder: "Any", text: $draft.labels, label: "Labels") }
            ) {
            }
            SettingsRow(
                label: "Branches",
                help: "Commas between them, such as main, release/*. Empty is any.",
                middle: { CardField(placeholder: "Any", text: $draft.branches, label: "Branches") }
            ) {
            }
            SettingsRow(
                label: "From",
                middle: {
                    if draft.authors != .members {
                        SettingsRisk(
                            text: TriggerText.outsidersRisk, help: TriggerText.outsidersWarning)
                    }
                }
            ) {
                DropdownMenu(title: draft.authors.label) {
                    ForEach(TriggerAuthors.choices, id: \.self) { authors in
                        OptionItem(
                            title: authors.label, detail: "", checked: authors == draft.authors
                        ) { draft.authors = authors }
                    }
                }
                .accessibilityLabel("From")
            }
            SettingsRow(label: "Runs with") {
                DropdownMenu(title: draft.permissionMode.label) {
                    ForEach(TriggerText.modes, id: \.self) { mode in
                        OptionItem(
                            title: mode.label, detail: "", checked: mode == draft.permissionMode
                        ) { draft.permissionMode = mode }
                    }
                }
                .accessibilityLabel("Runs with")
            }
            SettingsRow(label: "Start a chat with", tall: true, middle: { prompt }) {}
            if let problem = draft.problem, !draft.name.isEmpty {
                Text(problem)
                    .font(.ui(TypeSize.button))
                    .foregroundStyle(Palette.t2)
                    .padding(.vertical, 6)
            }
        }
        .confirmationDialog(
            "Delete \(trigger?.name ?? "this trigger")?", isPresented: $removing,
            titleVisibility: .visible
        ) {
            Button("Delete", role: .destructive, action: remove)
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Chats it started stay.")
        }
    }

    private var heading: some View {
        SettingsHeading(title: trigger == nil ? "New trigger" : "Edit trigger") {
            HStack(spacing: 8) {
                if trigger != nil {
                    Button("Delete") { removing = true }.buttonStyle(.nest(.danger))
                }
                Button("Cancel", action: close).buttonStyle(.nest(.soft))
                Button(trigger == nil ? "Add trigger" : "Save", action: save)
                    .buttonStyle(.nest(.primary))
                    .disabled(!draft.canSave || saving)
                    .help(draft.problem ?? "Save the trigger")
            }
        }
    }

    private var events: some View {
        FlowLayout(spacing: 6) {
            ForEach(GitHubEventKind.choices, id: \.self) { event in
                let on = draft.events.contains(event)
                Button(event.label) {
                    if on {
                        draft.events.remove(event)
                    } else {
                        draft.events.insert(event)
                    }
                }
                .buttonStyle(.nest(on ? .primary : .soft))
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("When")
    }

    private var prompt: some View {
        TextEditor(text: $draft.prompt)
            .font(.ui(TypeSize.ui))
            .foregroundStyle(Palette.t1)
            .scrollContentBackground(.hidden)
            .frame(height: 72)
            .padding(4)
            .overlay(alignment: .topLeading) {
                Placeholder(
                    text: "Find why the checks failed and fix it.", shown: draft.prompt.isEmpty
                )
                .font(.ui(TypeSize.ui))
                .padding(.leading, 9)
                .padding(.top, 4)
            }
            .background(Palette.soft, in: .rounded(Radius.button))
            .accessibilityLabel("What the chat should do")
    }

    private func save() {
        let (repo, id, body) = (repo, trigger?.id, draft.body)
        saving = true
        shell.settingsChange("Could not save the trigger") {
            defer { saving = false }
            try await shell.app.saveTrigger(repo, id: id, body)
            close()
        }
    }

    private func remove() {
        guard let id = trigger?.id else { return }
        let repo = repo
        shell.settingsChange("Could not delete the trigger") {
            try await shell.app.deleteTrigger(repo, id: id)
            close()
        }
    }
}
