import AppKit
import NestKit
import SwiftUI

/// The window's content for each startup phase.
struct RootView: View {
    @Environment(AppController.self) private var controller

    var body: some View {
        Group {
            switch controller.phase {
            case .ready:
                if let shell = controller.shell {
                    // A new identity for each daemon's model, so the window's hooks
                    // (openWindow, the drag monitor) move to it.
                    ShellView().environment(shell).id(ObjectIdentifier(shell))
                }
            case .loading:
                // Only the background until the guide or the projects can show (B130).
                StartupView(title: nil, message: nil, retry: nil)
            case .failed(let message):
                StartupView(
                    title: "Nest could not start", message: message, retry: controller.start)
            }
        }
        .frame(minWidth: 1000, minHeight: 640)
        // Under the title bar too, so the top band matches the rest of the window.
        .background { SeeThroughWindow().ignoresSafeArea() }
    }
}

/// The window shell: one frosted slab over the desktop holding the project tabs and the
/// current project, its areas meeting edge to edge at 1 point separators.
struct ShellView: View {
    @Environment(Shell.self) private var shell
    @Environment(AppController.self) private var controller
    @Environment(\.accessibilityReduceMotion) private var systemReduceMotion
    @Environment(\.offscreen) private var snapshot
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.openWindow) private var openWindow
    @State private var fullScreen = false
    @State private var windowSize = CGSize.zero

    /// This Mac's daemon down: once the app's own start of it did not help, or at once on a
    /// Mac with no Nest yet, which gets Set up Nest rather than a banner, and keeps it through
    /// the retries until the service it sets up answers.
    private var daemonDown: Bool {
        shell.daemonDown.isDown
            || (controller.setup.isOffered && !shell.isRemote
                && shell.app.connection != .connected)
    }

    /// The guide or the projects, never the projects for a moment before the guide.
    private var content: WindowContent {
        let firstRun = shell.model.local.firstRun
        return WindowContent(
            daemonDown: daemonDown, guideOpen: shell.guide != nil,
            // A snapshot shows what it set up, read or not.
            firstRun: snapshot ? firstRun ?? false : firstRun)
    }

    var body: some View {
        let settings = shell.settings
        // Offscreen there is no desktop to show through: the window draws opaque.
        let backdrop = WindowBackdrop.of(
            reduceTransparency: reduceTransparency || snapshot, fullScreen: fullScreen)
        // Under Settings or a sheet, the window is out of VoiceOver's reach, as under a
        // real sheet.
        let covered = shell.settingsOpen || shell.overlay != nil
        ZStack(alignment: .top) {
            WindowBackground(backdrop: backdrop, image: shell.chatBackground?.image)
            Group {
                switch content {
                case .daemonDown:
                    DaemonDownView()
                case .guide:
                    if let guide = shell.guide {
                        SetupGuideView(flow: guide)
                    }
                case .blank:
                    EmptyView()
                case .projects:
                    VStack(spacing: 0) {
                        // No line under the tabs: the project bar it divided off is gone (B73).
                        TabStrip(fullScreen: fullScreen)
                            // A line in the chat background's colours where the top bar ends.
                            .overlay(alignment: .bottom) {
                                PhotoLineView(image: shell.chatBackground?.image)
                            }
                        ProjectBody()
                    }
                }
            }
            .accessibilityHidden(covered)
            VStack(spacing: 8) {
                if !daemonDown {
                    ConnectionBanner()
                }
                UsageWarningBanner()
                if let toast = shell.toast {
                    ToastView(toast: toast)
                        .transition(.dropIn(reduceMotion: systemReduceMotion))
                }
            }
            .padding(.top, Metrics.stripHeight + 12)
            .accessibilityHidden(covered)
            if shell.settingsOpen {
                SettingsPanel()
                    .transition(.opacity)
            }
            OverlayLayer()
        }
        // Measured and named inside the safe area's edge, so the window space starts at the
        // window's top, under the title bar, and the chat background lines up there too.
        .onGeometryChange(for: CGSize.self) {
            $0.size
        } action: {
            windowSize = $0
        }
        .windowSpace(size: windowSize)
        .ignoresSafeArea()
        .environment(\.accentColors, AccentColors(accent: settings.accent))
        // Continuous animations stop while nobody can see the window (IMP-11).
        .environment(
            \.reducedMotion,
            systemReduceMotion || snapshot || !shell.model.visibility.isVisible
        )
        .preferredColorScheme(colorScheme(settings.theme))
        .onReceive(
            NotificationCenter.default.publisher(for: NSWindow.didEnterFullScreenNotification)
        ) { _ in fullScreen = true }
        .onReceive(
            NotificationCenter.default.publisher(for: NSWindow.didExitFullScreenNotification)
        ) { _ in fullScreen = false }
        .onAppear {
            shell.openWindow = { openWindow(id: $0) }
            shell.startWatchingDrags()
            // A window restored in full screen sends no notification (I-N).
            fullScreen = NSApp.windows.contains {
                $0.canBecomeMain && $0.styleMask.contains(.fullScreen)
            }
        }
        .onDisappear { shell.stopWatchingDrags() }
        // A project removed from the daemon drops its state, ending its tool panes.
        .onChange(of: Set(shell.app.projects.keys)) { shell.syncTools() }
        .onChange(of: shell.app.connection, initial: true) { _, connection in
            controller.noteConnection(connection)
            if connection == .connected {
                controller.service.reset()
                controller.setup.reset()
            }
        }
        .onChange(of: shell.model.local.isFirstRun, initial: true) { shell.startGuideIfFirstRun() }
        .onChange(of: shell.releaseNoteDue && content == .projects, initial: true) { _, due in
            if due {
                shell.show(.releaseNote)
            }
        }
        // What needs the user, and the pixies' unread reports that need action (B42).
        .onChange(
            of: [shell.sessions.attention(), shell.reports.unreadActions()], initial: true
        ) { _, counts in
            if !snapshot {
                NSApp.dockTile.badgeLabel = NotificationPolicy.badge(
                    pending: counts[0], unreadActions: counts[1])
            }
        }
    }

    private func colorScheme(_ mode: ThemeMode) -> ColorScheme? {
        switch mode {
        case .auto: nil
        case .light: .light
        case .dark: .dark
        }
    }
}

/// The Pixies tab, or the current project's sidebar, workspace, board or artifacts and
/// activity panel; both over the bottom bar.
private struct ProjectBody: View {
    @Environment(Shell.self) private var shell
    @Environment(\.reducedMotion) private var reduceMotion

    var body: some View {
        Group {
            if shell.pixiesOpen {
                VStack(spacing: 0) {
                    PixiesView()
                    StatusBar()
                }
            } else if shell.project == nil {
                NoProjectView()
            } else {
                VStack(spacing: 0) {
                    HStack(spacing: 0) {
                        Sidebar()
                        Separator(axis: .vertical)
                        // The board sits on the pane surface; the workspace's panels float
                        // on the bare window, which shows in the gaps between them.
                        Group {
                            switch shell.projectState.view {
                            case .board:
                                BoardView()
                                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                                    .paneSurface()
                            case .artifacts:
                                ArtifactsView()
                                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                                    .paneSurface()
                            case .workspace:
                                WorkspaceView()
                                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                                    .chatBackdrop()
                            }
                        }
                        Separator(axis: .vertical)
                        RightPanel()
                    }
                    // Squeezing or opening a side bar, however it is toggled, slides the
                    // workspace's edge and cross-fades the bar's two forms (B83).
                    .animation(
                        reduceMotion ? nil : Sidebar.squeeze,
                        value: [
                            shell.projectState.leftCollapsed, shell.projectState.rightCollapsed,
                        ]
                    )
                    StatusBar()
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

private struct NoProjectView: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        VStack(spacing: 10) {
            Image(systemName: Icon.folder).font(.system(size: 26)).foregroundStyle(Palette.t2)
            Text(shell.app.connection == .connected ? "No projects yet" : "Connecting to Nest")
                .font(.ui(TypeSize.reading, .semibold))
            Text("Open a git repository with the + next to the tabs.")
                .font(.ui(TypeSize.ui))
                .foregroundStyle(Palette.t3)
        }
    }
}

/// Shown while the daemon cannot be reached or refuses this Mac, with a Retry. While it
/// cannot be reached it also offers to start the Nest service, and shows how to
/// install the service when it is missing.
/// A usage limit reached the warning level set in Settings > Agents (B81), until dismissed.
private struct UsageWarningBanner: View {
    @Environment(Shell.self) private var shell
    @Environment(\.reducedMotion) private var reduceMotion

    var body: some View {
        let usage = shell.model.usage
        if let warning = usage.warning {
            HStack(spacing: 10) {
                Image(systemName: Icon.warning)
                    .foregroundStyle(StatusTone.waiting.color)
                    .accessibilityHidden(true)
                Text(usage.warningText(warning)).foregroundStyle(Palette.t1)
                Button {
                    withAnimation(reduceMotion ? nil : .smooth(duration: 0.2)) {
                        usage.dismissWarning()
                    }
                } label: {
                    Image(systemName: Icon.close).font(.system(size: 9, weight: .bold))
                }
                .buttonStyle(.nest(.plain, height: 22, iconOnly: true))
                .accessibilityLabel("Dismiss the usage warning")
            }
            .font(.ui(TypeSize.ui, .medium))
            .padding(.leading, 16)
            .padding(.trailing, 6)
            .frame(height: 36)
            .sheetSurface(radius: Radius.card)
            .transition(.dropIn(reduceMotion: reduceMotion))
            .onAppear { VoiceOver.announce(usage.warningText(warning)) }
        }
    }
}

private struct ConnectionBanner: View {
    @Environment(Shell.self) private var shell
    @Environment(AppController.self) private var controller
    @Environment(\.reducedMotion) private var reduceMotion

    var body: some View {
        if let message {
            let service = controller.service
            let starting = service.state == .starting && !shell.isRemote
            let actions = DaemonText.actions(
                shell.app.connection, remote: shell.isRemote, starting: starting,
                offersStart: service.offersStart(when: shell.app.connection))
            VStack(spacing: 8) {
                HStack(spacing: 10) {
                    if starting {
                        Fireflies()
                    } else {
                        Image(systemName: Icon.warning)
                            .foregroundStyle(StatusTone.waiting.color)
                    }
                    Text(starting ? "Starting the Nest service" : message)
                        .foregroundStyle(Palette.t1)
                        .onChange(of: message, initial: true) { _, now in
                            VoiceOver.announce(now, urgent: true)
                        }
                    ForEach(actions, id: \.self) { action in
                        switch action {
                        case .retry:
                            Button("Retry") { retry() }
                                .buttonStyle(.nest(height: 24))
                        case .startService:
                            Button("Start Nest service") { controller.startService() }
                                .buttonStyle(.nest(.primary, height: 24))
                                .help("Start or restart the Nest daemon's background service")
                        case .pairAgain:
                            Button("Pair again") { controller.pairAgain() }
                                .buttonStyle(.nest(height: 24))
                        case .useThisMac:
                            Button("Use This Mac") { controller.use(nil) }
                                .buttonStyle(.nest(.primary, height: 24))
                        }
                    }
                }
                .font(.ui(TypeSize.ui, .medium))
                .padding(.leading, 16)
                .padding(.trailing, 6)
                .frame(height: 36)
                .sheetSurface(radius: Radius.card)
                if shell.app.connection.isUnreachable {
                    if shell.isRemote {
                        RemoteNote()
                    } else {
                        ServiceNote(state: service.state)
                    }
                }
            }
            .transition(.dropIn(reduceMotion: reduceMotion))
        }
    }

    private var message: String? {
        if shell.app.connection == .connected {
            return shell.app.syncError.map { "Could not load from Nest: \(Shell.describe($0))" }
        }
        return DaemonText.banner(
            shell.app.connection, machine: shell.isRemote ? shell.machineName : nil)
    }

    private func retry() {
        if shell.app.connection == .connected {
            Task { await shell.model.live.refresh() }
        } else {
            controller.connect()
        }
    }
}

/// Under the banner while a remote daemon cannot be reached: what to check on its machine,
/// its address and when this Mac last reached it.
private struct RemoteNote: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let link = shell.model.link
        VStack(alignment: .leading, spacing: 6) {
            Text(LocalizedStringKey(DaemonText.unreachableNote(link.machineName)))
                .font(.ui(TypeSize.ui, .medium))
                .foregroundStyle(Palette.t1)
            if let url = link.baseURL {
                Text(
                    DaemonText.addressLine(
                        url, lastConnected: link.lastConnected, calendar: .current)
                )
                .font(.mono(TypeSize.meta))
                .foregroundStyle(Palette.t3)
                .textSelection(.enabled)
            }
        }
        .padding(14)
        .frame(width: 560, alignment: .leading)
        .sheetSurface(radius: Radius.card)
        .transition(.opacity)
    }
}

/// Under the banner: the install command when the service is missing, or why starting it
/// failed.
private struct ServiceNote: View {
    let state: ServiceStartState
    @Environment(Shell.self) private var shell

    var body: some View {
        switch state {
        case .notInstalled(let command):
            note {
                Text("The Nest service is not installed. Install it once in Terminal:")
                    .font(.ui(TypeSize.ui, .medium))
                    .foregroundStyle(Palette.t1)
                HStack(spacing: 8) {
                    Text(command)
                        .font(.mono(TypeSize.meta))
                        .foregroundStyle(Palette.t1)
                        .textSelection(.enabled)
                        .lineLimit(3)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 7)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(
                            Palette.soft, in: .rounded(Radius.card))
                    Button {
                        shell.copyText(command)
                    } label: {
                        Label("Copy", systemImage: Icon.copy).labelStyle(TightLabelStyle())
                    }
                    .buttonStyle(.nest(height: 28))
                    .help("Copy the command")
                }
                Text("Then choose Start Nest service again.")
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(Palette.t3)
            }
        case .failed(let reason):
            note {
                Label {
                    Text(reason).textSelection(.enabled)
                } icon: {
                    Image(systemName: Icon.warning)
                }
                .labelStyle(TightLabelStyle())
                .font(.ui(TypeSize.ui))
                .foregroundStyle(StatusTone.failed.color)
            }
        case .idle, .starting, .started:
            EmptyView()
        }
    }

    private func note(@ViewBuilder _ content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 8, content: content)
            .padding(14)
            .frame(width: 560, alignment: .leading)
            .sheetSurface(radius: Radius.card)
            .transition(.opacity)
    }
}

struct ToastView: View {
    let toast: Toast

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: icon).foregroundStyle(color).accessibilityHidden(true)
            Text(toast.text).lineLimit(2)
        }
        .font(.ui(TypeSize.ui, .medium))
        .foregroundStyle(Palette.t1)
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .sheetSurface(radius: Radius.card)
        .allowsHitTesting(false)
    }

    private var icon: String {
        switch toast.kind {
        case .done: Icon.check
        case .failed: Icon.close
        case .info: Icon.bell
        }
    }

    private var color: Color {
        switch toast.kind {
        case .done: StatusTone.review.color
        case .failed: StatusTone.failed.color
        case .info: StatusTone.waiting.color
        }
    }
}

private struct StartupView: View {
    /// Nil draws the background only.
    let title: String?
    let message: String?
    let retry: (() -> Void)?
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.offscreen) private var offscreen

    var body: some View {
        ZStack {
            WindowBackground(backdrop: .of(reduceTransparency: reduceTransparency || offscreen))
            if let title {
                VStack(spacing: 10) {
                    Text(title).font(.ui(TypeSize.headline, .semibold))
                    if let message {
                        Text(message)
                            .font(.ui(TypeSize.ui))
                            .foregroundStyle(Palette.t2)
                            .multilineTextAlignment(.center)
                            .frame(maxWidth: 360)
                    }
                    if let retry {
                        Button("Try again", action: retry).buttonStyle(.nest(.primary))
                    }
                }
                .padding(28)
                .sheetSurface()
            }
        }
    }
}
