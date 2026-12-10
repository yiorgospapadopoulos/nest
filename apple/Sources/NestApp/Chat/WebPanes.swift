import AppKit
import NestKit
import Observation
import SwiftUI
import WebKit

/// The chat transcripts as web pages (D151): each pane's transcript is the web chat in its
/// own web view, and everything around it stays native. The page comes from the daemon, so
/// it has the daemon's version and origin on this Mac and on a remote one, and it asks the
/// app for the token (`WebPaneBridge`), which stays out of its address and of any script.
/// A page lives as long as its pane: going to another view or moving the pane keeps it, its
/// scroll place and its open rows; closing the pane frees it. Only the pages shown last are
/// kept while hidden, and fewer when macOS is short of memory (`OffScreenPages`); a freed one
/// loads again when next shown, without its place. A page that cannot show says
/// so in its pane and comes back when the daemon does (`PageFailure`).
/// One spare page waits with the scripts loaded, so the next chat opened shows sooner.
@MainActor @Observable
final class WebPanes: NSObject {
    /// How long a page may take to say it is ready before it counts as not working.
    private static let startLimit = Duration.seconds(12)
    /// A page that ends sooner than this after the last end stops reloading by itself.
    private static let crashWindow = Duration.seconds(30)

    @ObservationIgnored private let model: AppModel
    @ObservationIgnored weak var shell: Shell?
    @ObservationIgnored private var pages: [WebPaneBridge.Target: WebPane] = [:]
    /// The views showing each page, newest last. SwiftUI may build a second one before it
    /// drops either, and a sheet can show a chat a pane shows too; the page goes to the
    /// newest, and back when that one leaves.
    @ObservationIgnored private var holders: [WebPaneBridge.Target: [PaneContentView]] = [:]
    /// Which pages stay while no view shows them, such as another project's.
    @ObservationIgnored private var offScreen = OffScreenPages(
        physicalMemory: ProcessInfo.processInfo.physicalMemory)
    /// The page that waits for the next chat, and the work of making it.
    @ObservationIgnored private var spare: WebPane?
    @ObservationIgnored private var warming: Task<Void, Never>?
    @ObservationIgnored private var configuration: WKWebViewConfiguration?
    /// Whether the list of blocked addresses is in place for the shared configuration.
    @ObservationIgnored private var rules: Task<Bool, Never>?
    /// Pages that could not show, which their panes say.
    private var failed: Set<WebPaneBridge.Target> = []
    /// Tells when macOS is short of memory.
    @ObservationIgnored private let memoryPressure = DispatchSource.makeMemoryPressureSource(
        eventMask: [.normal, .warning, .critical], queue: .main)

    init(model: AppModel) {
        self.model = model
        super.init()
        memoryPressure.setEventHandler { [weak self] in
            MainActor.assumeIsolated { self?.followMemoryPressure() }
        }
        memoryPressure.activate()
    }

    /// Gets the blocked addresses in place and a spare page ready before the first chat
    /// opens. Nothing to do while one waits or macOS is short of memory.
    func prewarm() {
        guard spare == nil, warming == nil, offScreen.pressure == .normal,
            let base = model.pageConnection?.baseURL
        else { return }
        let configuration = shared()
        warming = Task { [rules] in
            let ready = await rules?.value == true
            guard !Task.isCancelled else { return }
            warming = nil
            guard ready, self.configuration === configuration else { return }
            let page = WebPane(configuration: configuration)
            page.load(URLRequest(url: WebPaneBridge.spareAddress(base: base)))
            spare = page
        }
    }

    private func dropSpare() {
        warming?.cancel()
        warming = nil
        spare?.stopLoading()
        spare = nil
    }

    private func followMemoryPressure() {
        let event = memoryPressure.data
        offScreen.pressure =
            event.contains(.critical) ? .critical : event.contains(.warning) ? .warning : .normal
        if offScreen.pressure != .normal {
            dropSpare()
        }
        trimOffScreen()
    }

    /// Whether this page can show: it did not fail, and there is a daemon to ask.
    func shows(_ target: WebPaneBridge.Target) -> Bool {
        model.pageConnection != nil && !failed.contains(target)
    }

    /// Tries the page again.
    func retry(_ target: WebPaneBridge.Target) {
        failed.remove(target)
    }

    /// The daemon is back: every page that could not show tries again.
    func retryAll() {
        failed = []
    }

    /// The target's page, loading it the first time.
    func page(for target: WebPaneBridge.Target, transient: Bool = false) -> WebPane {
        if let page = pages[target] {
            return page
        }
        let page = spare ?? WebPane(configuration: shared())
        spare = nil
        page.show(target, transient: transient)
        page.navigationDelegate = self
        page.uiDelegate = self
        pages[target] = page
        Task { await load(page) }
        return page
    }

    /// Sends a command to the pane's page, whenever it gets there.
    func send(_ command: WebPaneBridge.Command, to target: WebPaneBridge.Target) {
        if shows(target) {
            page(for: target).send(command)
        }
    }

    /// Sends a command to the target's page only if it is loaded; it loads none.
    func sendIfLoaded(_ command: WebPaneBridge.Command, to target: WebPaneBridge.Target) {
        pages[target]?.send(command)
    }

    /// Shows the page in `container`.
    func hold(
        _ target: WebPaneBridge.Target, in container: PaneContentView, transient: Bool
    ) -> WebPane {
        let page = page(for: target, transient: transient)
        holders[target, default: []].removeAll { $0 === container }
        holders[target, default: []].append(container)
        container.show(page)
        return page
    }

    /// `container` stopped showing the page: another view takes it, else it waits.
    func release(_ target: WebPaneBridge.Target, from container: PaneContentView) {
        holders[target]?.removeAll { $0 === container }
        if holders[target]?.isEmpty == true {
            holders[target] = nil
        }
        guard let page = pages[target] else { return }
        if let next = holders[target]?.last {
            next.show(page)
        } else {
            page.removeFromSuperview()
            left(page, target)
        }
    }

    /// Frees the pages of panes no project shows any more. A page a view still holds goes
    /// when the view does.
    func keep(_ panes: Set<String>) {
        for (target, page) in pages
        where !page.isTransient && holders[target] == nil && !panes.contains(target.chat) {
            close(target)
        }
        failed = failed.filter { panes.contains($0.chat) }
    }

    func close(_ target: WebPaneBridge.Target) {
        guard let page = pages.removeValue(forKey: target) else { return }
        page.stopLoading()
        page.removeFromSuperview()
        page.navigationDelegate = nil
        page.uiDelegate = nil
    }

    /// Frees the hidden pages beyond those kept now; each loads again when next shown.
    private func trimOffScreen() {
        let hidden = pages.filter { holders[$0.key] == nil }
            .sorted { $0.value.leftAt > $1.value.leftAt }
        offScreen.evicted(hidden.map(\.key)).forEach(close)
    }

    func closeAll() {
        dropSpare()
        Array(pages.keys).forEach(close)
        holders = [:]
    }

    /// No view shows `page`: a sheet's page and a closed pane's go, the others stay a while.
    private func left(_ page: WebPane, _ target: WebPaneBridge.Target) {
        if page.isTransient || shell?.openChats.contains(target.chat) != true {
            close(target)
            return
        }
        page.leftAt = .now
        trimOffScreen()
    }

    /// Everything the pages share: the rule list and the message handler. WebKit gives each
    /// page its own process all the same; the GPU and network processes are shared.
    private func shared() -> WKWebViewConfiguration {
        if let configuration {
            return configuration
        }
        let configuration = WKWebViewConfiguration()
        let base = model.pageConnection?.baseURL
        let stored = base.flatMap {
            WebPaneBridge.dataStoreIdentifier(bundleID: Bundle.main.bundleIdentifier, base: $0)
        }
        configuration.websiteDataStore =
            stored.map { WKWebsiteDataStore(forIdentifier: $0) } ?? .nonPersistent()
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        configuration.mediaTypesRequiringUserActionForPlayback = .all
        configuration.userContentController.addScriptMessageHandler(
            self, contentWorld: .page, name: WebPaneBridge.handlerName)
        self.configuration = configuration
        if let base {
            rules = Task {
                async let forgotten: Void = Self.forgetPageData(in: configuration.websiteDataStore)
                let installed = await install(rulesFor: base, in: configuration)
                await forgotten
                return installed
            }
        }
        return configuration
    }

    /// Only the files the daemon serves stay between launches: cookies, local storage and
    /// everything else a page can write goes before the first one loads.
    private static func forgetPageData(in store: WKWebsiteDataStore) async {
        guard store.isPersistent else { return }
        let files: Set = [WKWebsiteDataTypeDiskCache, WKWebsiteDataTypeMemoryCache]
        await store.removeData(
            ofTypes: WKWebsiteDataStore.allWebsiteDataTypes().subtracting(files),
            modifiedSince: .distantPast)
    }

    /// The list WebKit built at an earlier launch, or a new one when there is none for these
    /// rules. False when WebKit could not build it.
    private func install(
        rulesFor base: URL, in configuration: WKWebViewConfiguration
    ) async -> Bool {
        guard let store = WKContentRuleListStore.default() else { return false }
        let identifier = WebPaneBridge.rulesIdentifier(base: base)
        if let list = try? await store.contentRuleList(forIdentifier: identifier) {
            configuration.userContentController.add(list)
            return true
        }
        let list = try? await store.compileContentRuleList(
            forIdentifier: identifier,
            encodedContentRuleList: WebPaneBridge.contentRules(base: base))
        guard let list else { return false }
        configuration.userContentController.add(list)
        for old in await store.availableIdentifiers() ?? []
        where WebPaneBridge.isOutdatedRules(old, base: base) {
            try? await store.removeContentRuleList(forIdentifier: old)
        }
        return true
    }

    /// Nothing loads before the rule list is in place. Without one the page fails instead
    /// of loading with nothing blocked, and the next page builds the list again.
    private func load(_ page: WebPane) async {
        let building = rules
        guard await building?.value == true else {
            if rules == building {
                dropSpare()
                configuration = nil
                rules = nil
            }
            fail(page)
            return
        }
        guard let target = shownTarget(of: page), let base = model.pageConnection?.baseURL,
            let address = WebPaneBridge.address(base: base, target: target)
        else { return }
        page.load(URLRequest(url: address))
        await watchStart(of: page)
    }

    /// A page that never says it is ready counts as failed, so no pane stays blank.
    private func watchStart(of page: WebPane) async {
        try? await Task.sleep(for: Self.startLimit)
        if shownTarget(of: page) != nil, !page.isReady {
            fail(page)
        }
    }

    /// What the page shows; nil for the spare and for one closed since.
    private func shownTarget(of page: WebPane) -> WebPaneBridge.Target? {
        page.target.flatMap { pages[$0] === page ? $0 : nil }
    }

    private func fail(_ page: WebPane) {
        guard let target = shownTarget(of: page) else { return }
        failed.insert(target)
        close(target)
    }

    private func run(
        _ message: WebPaneBridge.Message, from page: WebPane, _ target: WebPaneBridge.Target
    ) {
        guard let shell else { return }
        let chat = target.chat
        // What leaves a work sheet leaves it for the chat behind.
        let leave = {
            if case .work = target {
                shell.close()
            }
        }
        switch message {
        case .daemon: break
        case .ready:
            page.becameReady()
            prewarm()
        case .closeSideChat: shell.closeSideChat(chat)
        case .openLink(let url): NSWorkspace.shared.open(url)
        case .openFile(let path):
            let root =
                shell.sessions.session(chat)?.folder ?? shell.claudeChat(inPane: chat)?.cwd
            if let root {
                shell.openFile(path, root: root)
            }
        case .openPath(let path, let reveal): shell.openPath(path, reveal: reveal)
        case .openChat(let id):
            leave()
            shell.openChat(id)
        case .openPixie(let id):
            leave()
            shell.revealPixie(id)
        case .copy(let text): shell.copyText(text)
        case .toast(let text, let failed): shell.show(text, kind: failed ? .failed : .info)
        case .teamWork(let team):
            let entry = shell.chatPixies.group(session: chat).first {
                $0.kind == .team && $0.teamID == team
            }
            let members =
                entry?.members.map(\.pixieID)
                ?? shell.pixies.pixies.filter { $0.teamID == team }.map(\.id)
            shell.openWork(.team(session: chat, teamID: team, members: members))
        case .pixieWork(let pixie): shell.openWork(.pixie(session: chat, pixieID: pixie))
        case .message(.edit, let event): shell.startEdit(chat, message: event)
        case .message(.rewind, let event): shell.startRewind(chat, message: event)
        case .message(.fork, let event): shell.fork(chat, message: event)
        case .artifact(let id, let version): shell.openArtifact(id, version: version, from: chat)
        case .terminal(let command): shell.runInTerminal(command: command, from: chat)
        case .image(let id): shell.show(.image(id))
        case .saveFile(let name, let data):
            let panel = NSSavePanel()
            panel.nameFieldStringValue = name
            guard panel.runModal() == .OK, let url = panel.url else { return }
            do {
                try data.write(to: url)
            } catch {
                shell.show(error, doing: "Could not save the file")
            }
        }
    }
}

extension WebPanes: WKScriptMessageHandlerWithReply {
    /// Only the daemon's own page in a pane is answered.
    func userContentController(
        _ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
        replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void
    ) {
        let origin = message.frameInfo.securityOrigin
        guard let connection = model.pageConnection, message.frameInfo.isMainFrame,
            WebPaneBridge.isDaemon(
                scheme: origin.protocol, host: origin.host, port: origin.port,
                base: connection.baseURL),
            let page = message.webView as? WebPane, let target = shownTarget(of: page),
            let parsed = WebPaneBridge.parse(message.body)
        else {
            replyHandler(nil, "refused")
            return
        }
        if parsed == .daemon {
            let base = connection.baseURL.absoluteString
            replyHandler(["base": base, "token": connection.token], nil)
        } else {
            replyHandler(nil, nil)
            run(parsed, from: page, target)
        }
    }
}

extension WebPanes: WKNavigationDelegate, WKUIDelegate {
    func webView(
        _ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void
    ) {
        guard let base = model.pageConnection?.baseURL else {
            decisionHandler(.cancel)
            return
        }
        let clicked = navigationAction.navigationType == .linkActivated
        switch WebPaneBridge.navigation(
            to: navigationAction.request.url, base: base, linkClick: clicked)
        {
        case .stay: decisionHandler(.allow)
        case .openOutside(let url):
            if clicked {
                NSWorkspace.shared.open(url)
            }
            decisionHandler(.cancel)
        case .cancel: decisionHandler(.cancel)
        }
    }

    /// A daemon without the page answers with an error, which is no page to show.
    func webView(
        _ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse,
        decisionHandler: @escaping @MainActor (WKNavigationResponsePolicy) -> Void
    ) {
        let status = (navigationResponse.response as? HTTPURLResponse)?.statusCode ?? 200
        if status >= 400, let page = webView as? WebPane {
            fail(page)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    /// `target=_blank` links ask for a new window; they go to the browser instead.
    func webView(
        _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url.flatMap({ SafeLink.url($0.absoluteString) }) {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    func webView(
        _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
        withError error: any Error
    ) {
        if let page = webView as? WebPane {
            fail(page)
        }
    }

    func webView(
        _ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error
    ) {
        if let page = webView as? WebPane {
            fail(page)
        }
    }

    /// WebKit ended the page's process, as it does under memory pressure: it loads again,
    /// and a page that keeps ending says so instead.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard let page = webView as? WebPane else { return }
        let now = ContinuousClock.now
        defer { page.lastEnd = now }
        if let last = page.lastEnd, last.duration(to: now) < Self.crashWindow {
            fail(page)
        } else {
            page.restarted()
            Task { await watchStart(of: page) }
        }
    }
}

/// One page.
final class WebPane: WKWebView {
    /// What it shows; nil while it waits as the spare.
    private(set) var target: WebPaneBridge.Target?
    /// A sheet's page, which goes when the sheet does.
    private(set) var isTransient = false
    var leftAt = Date.distantPast
    /// When its process last ended.
    var lastEnd: ContinuousClock.Instant?
    private(set) var isReady = false
    /// The latest command of each kind, compared before its script is built.
    private var commands: [String: WebPaneBridge.Command] = [:]
    /// Their scripts, resent to a page that starts again.
    private var latest: [String: String] = [:]
    /// Those already delivered.
    private var delivered: [String: String] = [:]

    init(configuration: WKWebViewConfiguration) {
        super.init(frame: .zero, configuration: configuration)
        setValue(false, forKey: "drawsBackground")
        allowsMagnification = false
    }

    /// Takes its chat, once.
    func show(_ target: WebPaneBridge.Target, transient: Bool) {
        self.target = target
        isTransient = transient
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    // Sidebar drags pass through to the pane's drop targets, as in a browser pane.
    override func registerForDraggedTypes(_ newTypes: [NSPasteboard.PasteboardType]) {}

    /// Reloading would throw the place away, and going back has nowhere to go.
    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) {
        super.willOpenMenu(menu, with: event)
        let gone = [
            "WKMenuItemIdentifierReload", "WKMenuItemIdentifierGoBack",
            "WKMenuItemIdentifierGoForward",
        ]
        for item in menu.items where gone.contains(item.identifier?.rawValue ?? "") {
            menu.removeItem(item)
        }
        if menu.items.allSatisfy(\.isSeparatorItem) {
            menu.removeAllItems()
        }
    }

    func send(_ command: WebPaneBridge.Command) {
        guard commands[command.kind] != command, let script = WebPaneBridge.script(command)
        else { return }
        commands[command.kind] = command
        latest[command.kind] = script
        if isReady {
            deliver()
        }
        if case .focus = command {
            // Asked again later, the same message scrolls and glows again.
            commands[command.kind] = nil
            latest[command.kind] = nil
        }
    }

    /// Whether the page's messages have drawn, for timing it.
    func showsMessages() async -> Bool {
        guard isReady else { return false }
        return await withCheckedContinuation { continuation in
            evaluateJavaScript("document.querySelector('.dc-item') !== null") { value, _ in
                continuation.resume(returning: value as? Bool ?? false)
            }
        }
    }

    func becameReady() {
        isReady = true
        deliver()
    }

    func restarted() {
        isReady = false
        delivered = [:]
        reload()
    }

    private func deliver() {
        for (kind, script) in latest where delivered[kind] != script {
            delivered[kind] = script
            evaluateJavaScript(script)
        }
    }
}

/// A chat's transcript: its web page, or the line saying it could not be loaded.
struct ChatTranscript: View {
    let chat: String
    /// In a sheet, whose page goes with it; a pane's page outlives the view.
    var transient = false
    @Environment(Shell.self) private var shell

    var body: some View {
        let title = shell.sessions.session(chat)?.title ?? shell.claudeChat(inPane: chat)?.title
        WebPage(
            target: .pane(chat), transient: transient, label: "this chat",
            name: title.map { "Transcript of \($0)" } ?? "Transcript"
        )
        .task(id: chat) {
            if !shell.isClaudeChatPane(chat) {
                try? await shell.activity.loadIfMissing(session: chat)
            }
        }
    }
}

/// A web page, or what stands in for one that cannot show.
struct WebPage: View {
    let target: WebPaneBridge.Target
    var transient = false
    /// What the failure line calls it.
    let label: String
    /// What VoiceOver calls the page; every page's own title is "Nest".
    let name: String
    @Environment(Shell.self) private var shell

    var body: some View {
        if shell.webPanes.shows(target) {
            WebPaneView(
                target: target, transient: transient, accent: shell.settings.accent.rawValue,
                bash: shell.bash.rows(chat: target.chat), name: name)
        } else {
            PageFailure(target: target, label: label)
        }
    }
}

/// A page that could not load: a plain line and Retry. It also tries again when the daemon
/// comes back.
private struct PageFailure: View {
    let target: WebPaneBridge.Target
    let label: String
    @Environment(Shell.self) private var shell

    var body: some View {
        VStack(spacing: 8) {
            Text("Could not load \(label)")
                .font(.ui(TypeSize.ui))
                .foregroundStyle(Palette.t2)
            Button("Retry") { shell.webPanes.retry(target) }
                .buttonStyle(.nest(.soft))
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .onChange(of: shell.app.connection == .connected) { _, connected in
            if connected {
                shell.webPanes.retryAll()
            }
        }
    }
}

private struct WebPaneView: NSViewRepresentable {
    let target: WebPaneBridge.Target
    let transient: Bool
    let accent: String
    let bash: [BashStore.Row]
    let name: String
    @Environment(Shell.self) private var shell

    final class Coordinator {
        var target: WebPaneBridge.Target?
        var panes: WebPanes?
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeNSView(context: Context) -> PaneContentView {
        PaneContentView()
    }

    func updateNSView(_ container: PaneContentView, context: Context) {
        let coordinator = context.coordinator
        let panes = shell.webPanes
        if coordinator.target != target, let old = coordinator.target {
            panes.release(old, from: container)
            coordinator.target = nil
        }
        let page: WebPane
        if coordinator.target == nil {
            page = panes.hold(target, in: container, transient: transient)
            coordinator.target = target
            coordinator.panes = panes
        } else {
            page = panes.page(for: target, transient: transient)
        }
        container.isHidden = context.environment.paneHidden
        if page.accessibilityLabel() != name {
            page.setAccessibilityLabel(name)
        }
        let dark = context.environment.colorScheme == .dark
        let appearance: NSAppearance.Name = dark ? .darkAqua : .aqua
        if page.appearance?.name != appearance {
            page.appearance = NSAppearance(named: appearance)
        }
        page.send(.dimmed(context.environment.paneDimmed))
        page.send(.appearance(dark: dark, accent: accent))
        page.send(.bash(bash))
    }

    static func dismantleNSView(_ container: PaneContentView, coordinator: Coordinator) {
        if let target = coordinator.target {
            coordinator.panes?.release(target, from: container)
        }
    }

    func sizeThatFits(
        _ proposal: ProposedViewSize, nsView: PaneContentView, context: Context
    ) -> CGSize? {
        PaneContentView.fill(proposal)
    }
}
