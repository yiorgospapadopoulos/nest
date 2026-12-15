import AppKit
import NestKit
import SwiftUI

/// Settings > About Nest (B177.8.9): the version and its updates, what is new, a bug report,
/// what helps when Nest misbehaves, and uninstalling it.
struct AboutPage: View {
    var body: some View {
        VersionRow()
        UndoUpdateRow()
        WhatsNewRow()
        ReportRow()
        SettingsSection(title: "When something is wrong") {
            RestartRow()
            SearchIndexRow()
            SetupRow()
            PerformanceRow()
        }
        UninstallRow()
    }
}

/// The version, large, with the strip's update and button whether or not the strip was hidden
/// (B121).
private struct VersionRow: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        HStack(spacing: 8) {
            Text(Self.version).font(.ui(22, .bold)).textSelection(.enabled)
            Spacer(minLength: SettingsColumns.gap)
            if let ready = shell.updates.ready {
                VStack(alignment: .trailing, spacing: 2) {
                    if let app = ready.app {
                        Text("\(app.version) is ready")
                    }
                    ForEach(ready.engines) { Text($0.change) }
                }
                .font(.ui(TypeSize.button))
                .foregroundStyle(Palette.t2)
                Button(ready.relaunching ? "Relaunching..." : "Relaunch to update") {
                    shell.startRestart(.relaunch)
                }
                .buttonStyle(.nest(.primary))
                .disabled(ready.relaunching)
                .updateRestartAlert(.relaunch, inSettings: true)
            }
        }
        .padding(.top, 34)
        .padding(.bottom, 16)
    }

    /// The bundle's version, or a build run from the checkout.
    private static var version: String {
        guard Bundle.main.bundleURL.pathExtension == "app",
            let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String
        else { return "Nest, development build" }
        return "Nest \(version)"
    }
}

/// Back to the version before the last update, while there is one to go back to (B121).
private struct UndoUpdateRow: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let updates = shell.updates
        if updates.offersUndo {
            SettingsRow(label: "Undo update") {
                if updates.restarting == .undo {
                    Fireflies()
                }
                Button(updates.status?.undoVersion.map { "Go back to \($0)" } ?? "Undo") {
                    shell.startRestart(.undo)
                }
                .buttonStyle(.nest(.soft))
                .disabled(updates.restarting != nil)
            }
            .updateRestartAlert(.undo, inSettings: true)
        }
    }
}

/// The newest version's changes; every version's are in a sheet (B175).
private struct WhatsNewRow: View {
    /// How many changes the row lists; All versions has every one.
    private static let shown = 4
    @Environment(Shell.self) private var shell

    var body: some View {
        if let release = shell.model.releaseNotes.notes?.releases.first {
            let more = release.changes.count - Self.shown
            SettingsRow(
                label: "What's new", tall: true,
                middle: {
                    CaptionedPlot(
                        caption: ReleaseDay.text(release.date, now: .now, month: .short),
                        alignment: .top
                    ) {
                        VStack(alignment: .leading, spacing: 5) {
                            ForEach(
                                Array(release.changes.prefix(Self.shown).enumerated()), id: \.offset
                            ) { _, change in
                                Text(change)
                                    .font(.ui(TypeSize.body))
                                    .foregroundStyle(Palette.t1)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                            if more > 0 {
                                Text("and \(more) more")
                            }
                        }
                    }
                }
            ) {
                Button("All versions") { shell.setupSheet = .releases }
                    .buttonStyle(.nest(.soft))
            }
        }
    }
}

/// Restart Nest (B60): after a confirmation, restarts the Nest service (through the
/// daemon's own restart while it answers), then quits and reopens the app. When the service cannot restart, the app stays open and says why.
/// On a remote daemon (B105) it asks the daemon to restart, as the PWA does, and the app
/// stays open and reconnects.
private struct RestartRow: View {
    @Environment(AppController.self) private var controller
    @Environment(Shell.self) private var shell
    @State private var confirming = false
    @State private var restarting = false
    @State private var failure: String?

    var body: some View {
        let working = shell.model.sessions.sessions.values.count { $0.state.isWorking }
        SettingsRow(
            label: "Restart Nest",
            middle: {
                if working > 0 {
                    SettingsRisk(
                        text: working == 1
                            ? "Stops the chat working now"
                            : "Stops the \(working) chats working now")
                }
            }
        ) {
            if restarting {
                Fireflies()
            }
            Button("Restart") { confirming = true }
                .buttonStyle(.nest(.soft))
                .disabled(restarting)
        }
        .alert("Restart Nest?", isPresented: $confirming) {
            Button("Restart") { restart() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Running turns stop and carry on by themselves after the restart.")
        }
        if let failure {
            SettingsFailure(text: failure)
        }
    }

    private func restart() {
        restarting = true
        failure = nil
        if shell.isRemote {
            restartRemote()
            return
        }
        let model = shell.model
        let daemon = DaemonRestart(
            daemon: controller.daemons.local.baseURL,
            environment: ProcessInfo.processInfo.environment,
            request: { try await model.restartDaemon() })
        Task {
            let result = await AppRestarter.local(service: controller.service, daemon: daemon)
                .restart()
            switch result {
            case .relaunching:
                NSApp.terminate(nil)
            case .failed(let reason):
                failure = reason
                restarting = false
            }
        }
    }

    private func restartRemote() {
        let shell = self.shell
        Task {
            do {
                try await shell.model.restartDaemon()
                shell.show("Restarting Nest on \(shell.machineName)", kind: .done)
            } catch {
                failure = "Could not restart Nest on \(shell.machineName): \(Shell.describe(error))"
            }
            restarting = false
        }
    }
}

private struct SearchIndexRow: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let storage = shell.model.storage
        SettingsRow(label: "Rebuild the search index") {
            if storage.isRebuilding {
                Fireflies()
            }
            Button("Rebuild") {
                shell.settingsChange("Could not rebuild the search index") {
                    try await storage.rebuildSearch()
                    shell.show("Rebuilding the search index", kind: .done)
                }
            }
            .buttonStyle(.nest(.soft))
            .disabled(storage.isRebuilding)
        }
    }
}

/// Every check, what is done and what is missing; the guide shows only at first start.
private struct SetupRow: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let checks = (shell.setupChecks ?? []).filter { $0.state != .notApplicable }
        let done = checks.count { $0.state == .ok }
        SettingsRow(
            label: "Check setup",
            middle: {
                if !checks.isEmpty {
                    Text("\(done) of \(checks.count) done").monospacedDigit()
                }
            }
        ) {
            Button("Open") { shell.setupSheet = .checks }
                .buttonStyle(.nest(.soft))
                .accessibilityLabel("Open Check setup")
        }
        .task {
            if shell.model.setup.checks == nil { shell.recheckSetup() }
        }
    }
}

private struct PerformanceRow: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        SettingsRow(label: SettingsPage.performance.title) {
            Button("Open") { shell.openSettings(.performance) }
                .buttonStyle(.nest(.soft))
                .accessibilityLabel("Open Performance")
        }
    }
}

/// A bug report, read in full before anything else.
private struct ReportRow: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.setup
        SettingsRow(label: "Report a bug") {
            if store.reporting {
                Fireflies()
            }
            Button("Write a report") {
                shell.settingsChange("Could not make the report") {
                    shell.setupSheet = .report(try await shell.makeReport())
                }
            }
            .buttonStyle(.nest(.soft))
            .disabled(store.reporting)
        }
    }
}

/// Uninstall Nest, on a released install of This Mac only (B130); the confirmation is a
/// sheet over Settings.
private struct UninstallRow: View {
    @Environment(AppController.self) private var controller
    @Environment(Shell.self) private var shell

    var body: some View {
        if AppBuild.checkout == nil, !shell.isRemote, controller.install.nestCommand != nil {
            SettingsRow(label: "Uninstall Nest") {
                Button("Uninstall") { shell.setupSheet = .uninstall }
                    .buttonStyle(.nest(.danger))
            }
            .padding(.top, 36)
        }
    }
}
