import AppKit
import NestKit
import SwiftUI
import UniformTypeIdentifiers

/// A file's ways to open on this Mac, as menu items.
struct OpenActions: View {
    let path: String
    @Environment(Shell.self) private var shell

    var body: some View {
        Group {
            Button("Open in VS Code") { LocalOpen.vscode(path) }
            Button("Open in the default app") { LocalOpen.defaultApp(path) }
            Button("Reveal in Finder") { LocalOpen.reveal(path) }
        }
        .localOnly(shell, DaemonText.appsOff)
    }
}

/// Opens configuration files on this Mac, where the daemon is too; off while connected
/// to a daemon on another machine (`localOnly`).
enum LocalOpen {
    static let vscodeID = "com.microsoft.VSCode"

    @MainActor
    static func vscode(_ path: String) {
        let url = URL(fileURLWithPath: path)
        guard let app = NSWorkspace.shared.urlForApplication(withBundleIdentifier: vscodeID)
        else {
            NSWorkspace.shared.open(url)
            return
        }
        NSWorkspace.shared.open(
            [url], withApplicationAt: app, configuration: NSWorkspace.OpenConfiguration())
    }

    /// A file a message names, in the app that opens plain text whatever its kind, since the
    /// file's own default could run it: a `.command` opens in Terminal. Shown in its folder
    /// with no such app.
    @MainActor
    static func textFile(_ path: String) {
        let url = URL(fileURLWithPath: path)
        guard let app = NSWorkspace.shared.urlForApplication(toOpen: .plainText) else {
            reveal(path)
            return
        }
        NSWorkspace.shared.open(
            [url], withApplicationAt: app, configuration: NSWorkspace.OpenConfiguration())
    }

    @MainActor
    static func defaultApp(_ path: String) {
        NSWorkspace.shared.open(URL(fileURLWithPath: path))
    }

    @MainActor
    static func reveal(_ path: String) {
        NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: path)])
    }

    /// Finder's window on a folder a message names. It never opens the folder as an app.
    @MainActor
    static func finder(at folder: String) -> Bool {
        NSWorkspace.shared.selectFile(nil, inFileViewerRootedAtPath: folder)
    }

    @MainActor
    static func folder(_ path: String) {
        NSWorkspace.shared.open(URL(fileURLWithPath: path, isDirectory: true))
    }
}

extension Shell {
    /// Opens a configuration file in the editor sheet.
    func editConfiguration(_ path: String, title: String, note: String? = nil) {
        let store = model.configuration
        settingsChange("Could not read \(title)") {
            try await store.edit(path: path, title: title, note: note)
        }
    }
}
