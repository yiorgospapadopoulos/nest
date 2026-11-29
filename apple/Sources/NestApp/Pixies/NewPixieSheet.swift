import NestKit
import SwiftUI

extension View {
    /// New pixie's sheet (B171). From Settings, a created pixie brings the main window
    /// forward.
    func newPixieSheet(isPresented: Binding<Bool>, fromSettings: Bool = false) -> some View {
        sheet(isPresented: isPresented) { NewPixieSheet(fromSettings: fromSettings) }
    }
}

/// New pixie (B171): describe one and draft it, start blank, or add a recommended one.
/// The draft shows in place of the list; nothing is created before Create pixie, Blank
/// or Add.
struct NewPixieSheet: View {
    static let width = 460.0
    /// What the daemon takes as a description.
    static let descriptionLimit = 2000

    let fromSettings: Bool
    @Environment(Shell.self) private var shell
    @Environment(\.dismiss) private var dismiss
    @State private var description = ""
    @State private var draft: PixieDraft?
    @State private var drafting = false
    /// A Create pixie or Add runs.
    @State private var creating = false
    @State private var failure: String?
    @State private var listFailure: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("New pixie")
                .font(.ui(TypeSize.body, .semibold))
                .foregroundStyle(Palette.t1)
            if let shown = draft {
                DraftPreview(
                    draft: Binding(get: { draft ?? shown }, set: { draft = $0 }),
                    creating: creating, failure: failure,
                    startOver: {
                        draft = nil
                        failure = nil
                    },
                    create: createDraft
                )
            } else {
                choices
            }
        }
        .padding(20)
        .frame(width: Self.width)
        .task {
            do {
                try await shell.pixies.loadRecommended()
            } catch {
                listFailure = "Could not load the recommended pixies: \(Shell.describe(error))"
            }
        }
    }

    private var choices: some View {
        VStack(alignment: .leading, spacing: 12) {
            DescribeBox(
                text: $description, drafting: drafting, failure: failure,
                canDraft: canDraft, draft: makeDraft)
            VStack(spacing: 0) {
                BlankRow(action: blank)
                if let listFailure {
                    SettingsFailure(text: listFailure)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                ForEach(shell.pixies.recommended ?? []) { pixie in
                    RecommendedRow(
                        pixie: pixie, added: shell.pixies.isAdded(pixie), busy: creating
                    ) {
                        make { try await shell.pixies.addRecommended(pixie.slug) }
                    }
                }
            }
            HStack {
                Spacer(minLength: 0)
                Button("Cancel") { dismiss() }
                    .keyboardShortcut(.cancelAction)
                    .buttonStyle(.nest())
            }
        }
    }

    private var trimmedDescription: String {
        description.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var canDraft: Bool {
        !drafting && !creating && !trimmedDescription.isEmpty
            && trimmedDescription.count <= Self.descriptionLimit
    }

    private func makeDraft() {
        let text = trimmedDescription
        drafting = true
        failure = nil
        Task {
            defer { drafting = false }
            do {
                draft = try await shell.pixies.draft(text)
            } catch {
                failure = Shell.describe(error)
            }
        }
    }

    private func createDraft() {
        guard let request = draft?.request else { return }
        make { try await shell.pixies.create(request) }
    }

    /// As New pixie did before: a pixie named New pixie, open with its details.
    private func blank() {
        dismiss()
        shell.createPixie(CreatePixieRequest(name: "New pixie"), details: true)
        if fromSettings {
            shell.showMainWindow()
        }
    }

    /// Creates the pixie, then closes the sheet and opens its pane; a failure stays in
    /// the sheet.
    private func make(_ creation: @escaping @MainActor () async throws -> Pixie) {
        creating = true
        failure = nil
        Task {
            defer { creating = false }
            do {
                let pixie = try await creation()
                dismiss()
                if fromSettings {
                    shell.showMainWindow()
                }
                shell.showCreatedPixie(pixie, details: false)
            } catch {
                failure = Shell.describe(error)
            }
        }
    }
}

/// What the pixie should do, with Draft under it and why the last draft failed.
private struct DescribeBox: View {
    @Binding var text: String
    let drafting: Bool
    let failure: String?
    let canDraft: Bool
    let draft: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            TextEditor(text: $text)
                .font(.ui(TypeSize.ui))
                .scrollContentBackground(.hidden)
                .frame(height: 58)
                .padding(4)
                .background(Palette.soft, in: .rounded(Radius.button))
                .overlay(alignment: .topLeading) {
                    Placeholder(text: "Describe what it should do", shown: text.isEmpty)
                        .font(.ui(TypeSize.ui))
                        .padding(.leading, 9)
                        .padding(.top, 4)
                }
                .accessibilityLabel("Describe what it should do")
            HStack(alignment: .top, spacing: 8) {
                if let failure {
                    SettingsFailure(text: failure)
                }
                Spacer(minLength: 0)
                Button(drafting ? "Drafting..." : "Draft", action: draft)
                    .buttonStyle(.nest())
                    .disabled(!canDraft)
            }
        }
    }
}

/// A row's sprite or icon, on its tile.
private struct RowTile<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        content
            .frame(width: 26, height: 26)
            .background(Palette.soft, in: .rounded(6))
    }
}

/// A row's bold name, with what follows it, and its line under them.
private struct RowText<Trailing: View>: View {
    let name: String
    let line: String
    @ViewBuilder let trailing: Trailing

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 6) {
                Text(name)
                    .font(.ui(TypeSize.ui, .semibold))
                    .foregroundStyle(Palette.t1)
                trailing
            }
            Text(line)
                .font(.ui(TypeSize.meta))
                .foregroundStyle(Palette.t2)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// Blank: the whole row is the button.
private struct BlankRow: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HoverReader { hovering in
                HStack(spacing: 10) {
                    RowTile {
                        Image(systemName: Icon.plus)
                            .font(.system(size: 12, weight: .medium))
                            .foregroundStyle(Palette.t2)
                    }
                    RowText(name: "Blank", line: "Name it and write its soul yourself") {
                        EmptyView()
                    }
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 7)
                .background(hovering ? Palette.hover : .clear, in: .rounded(6))
                .contentShape(.rect)
            }
        }
        .buttonStyle(.plain)
    }
}

/// A recommended pixie with Add, or Added once the user has one with its handle.
private struct RecommendedRow: View {
    let pixie: RecommendedPixie
    let added: Bool
    let busy: Bool
    let add: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            RowTile { SpriteView(mascot: pixie.mascot, color: pixie.color, size: 20) }
            RowText(name: pixie.name, line: pixie.job) {
                Text("@\(pixie.slug)")
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(Palette.t3)
            }
            Spacer(minLength: 8)
            if added {
                Text("Added")
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(Palette.t3)
            } else {
                Button("Add", action: add)
                    .buttonStyle(.nest())
                    .disabled(busy)
                    .accessibilityLabel("Add \(pixie.name)")
            }
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 7)
    }
}

/// The draft to check and change before Create pixie: name, handle, soul, and what it
/// may do read out.
private struct DraftPreview: View {
    @Binding var draft: PixieDraft
    let creating: Bool
    let failure: String?
    let startOver: () -> Void
    let create: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                SpriteView(mascot: draft.mascot, color: PixieColor.standard, size: 32)
                    .frame(width: 44, height: 44)
                    .background(Palette.soft, in: .rounded(8))
                VStack(alignment: .leading, spacing: 4) {
                    CardField(placeholder: "Name", text: $draft.name)
                    Text("@\(draft.slug)")
                        .font(.ui(TypeSize.meta))
                        .foregroundStyle(Palette.t3)
                }
            }
            VStack(alignment: .leading, spacing: 4) {
                Text("Soul")
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(Palette.t3)
                TextEditor(text: $draft.soul)
                    .font(.ui(TypeSize.ui))
                    .lineSpacing(2)
                    .scrollContentBackground(.hidden)
                    .frame(height: 180)
                    .padding(4)
                    .background(Palette.soft, in: .rounded(Radius.button))
                    .accessibilityLabel("Soul")
            }
            HStack(spacing: 6) {
                ReadOut(text: "Project files: \(draft.projectAccess.label)")
                ReadOut(text: "Thinking: \(draft.effort.label)")
            }
            if let failure {
                SettingsFailure(text: failure)
            }
            HStack(spacing: 6) {
                Button("Start over", action: startOver)
                    .keyboardShortcut(.cancelAction)
                    .buttonStyle(.nest())
                Spacer(minLength: 0)
                Button("Create pixie", action: create)
                    .keyboardShortcut(.defaultAction)
                    .buttonStyle(.nest(.primary))
                    .disabled(creating || draft.request.name.isEmpty)
            }
            .padding(.top, 4)
        }
    }
}

/// A setting of the draft, read out in a small chip.
private struct ReadOut: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.ui(TypeSize.meta))
            .foregroundStyle(Palette.t2)
            .padding(.horizontal, 8)
            .frame(height: 20)
            .background(Palette.soft, in: Capsule())
    }
}
