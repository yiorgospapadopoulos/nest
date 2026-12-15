import AppKit
import NestKit
import SwiftUI

/// A folder to add as a project, chosen or typed. On a remote daemon (B105) it is typed
/// only, as the daemon's machine knows it: a picker would browse this Mac.
struct AddProjectPage: View {
    @Environment(Shell.self) private var shell
    @State private var remotePath = ""

    var body: some View {
        if shell.isRemote {
            remoteFolder
        } else {
            localFolder
        }
    }

    private var remoteFolder: some View {
        SettingsSection(title: "Folder to add") {
            SettingsRow(label: DaemonText.folder(shell.machineName)) {
                CardField(
                    placeholder: "Folder", text: $remotePath,
                    submit: { shell.addRemoteProject(path: remotePath) }
                )
                .font(.mono(TypeSize.meta))
                .frame(width: 260)
                Button("Add") { shell.addRemoteProject(path: remotePath) }
                    .buttonStyle(.nest(.primary))
                    .disabled(remotePath.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }
    }

    private var localFolder: some View {
        SettingsSection(title: "Folder to add") {
            SettingsRow(label: "Folder") {
                AddProjectForm { url in
                    shell.addProject(at: url)
                    shell.openSettings(.project(url.standardizedFileURL.lastPathComponent))
                }
            }
        }
    }
}

/// A folder typed or pasted, or filled in by Choose…, then Add.
private struct AddProjectForm: View {
    let add: (URL) -> Void
    // Empty, so one press of Add cannot make the home folder a project (B170).
    @State private var path = ""

    var body: some View {
        HStack(spacing: 6) {
            CardField(placeholder: "Folder", text: $path, submit: submit)
                .font(.mono(TypeSize.meta))
                .frame(width: 260)
            Button("Choose…", action: choose).buttonStyle(.nest(.soft))
            Button("Add", action: submit)
                .buttonStyle(.nest(.primary))
                .disabled(path.trimmingCharacters(in: .whitespaces).isEmpty)
        }
    }

    private func choose() {
        let panel = FolderPicker.panel(prompt: "Choose")
        if panel.runModal() == .OK, let url = panel.url {
            path = url.path
        }
    }

    private func submit() {
        let text = path.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        add(URL(fileURLWithPath: (text as NSString).expandingTildeInPath))
    }
}

/// The folder panel of Add project.
@MainActor
enum FolderPicker {
    /// The tabs' + panel, made once and kept: making one holds up the app for 130 to 250 ms,
    /// and for up to half a second the first time, when macOS starts its file window service.
    private static var kept: NSOpenPanel?

    /// Makes the + panel ahead of the click that opens it.
    static func prepare() {
        if kept == nil { kept = panel(prompt: "Add") }
    }

    static func panel(prompt: String) -> NSOpenPanel {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.allowsMultipleSelection = false
        panel.prompt = prompt
        return panel
    }

    /// As a sheet on the window, adding the folder picked; a window of its own only when
    /// there is none.
    static func present(then add: @escaping @MainActor (URL) -> Void) {
        prepare()
        guard let panel = kept, !panel.isVisible else { return }
        guard let window = NSApp.mainWindow ?? NSApp.keyWindow else {
            if panel.runModal() == .OK, let url = panel.url {
                add(url)
            }
            return
        }
        panel.beginSheetModal(for: window) { response in
            if response == .OK, let url = panel.url {
                add(url)
            }
        }
    }
}
