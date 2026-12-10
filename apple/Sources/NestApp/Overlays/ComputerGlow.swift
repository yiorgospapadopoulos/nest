import AppKit
import NestKit
import SwiftUI

/// While a chat is using an app (B150), from its Allow until it lets go, a soft glow around
/// the edge of the screen its window is on, so it is plain to see even in the background and
/// over a full screen app; the main screen while its window is not known. Clicks pass
/// through it.
@MainActor
final class ComputerGlow {
    private let store: ComputerStore
    /// The glow on each screen, by its display number.
    private var panels: [CGDirectDisplayID: GlowPanel] = [:]
    private var windows = GlowWindows()
    /// Runs only while an app is in use, to follow windows that move between screens.
    private var timer: Timer?
    private var screens: (any NSObjectProtocol)?
    private var stopped = false

    init(store: ComputerStore) {
        self.store = store
    }

    func start() {
        screens = NotificationCenter.default.addObserver(
            forName: NSApplication.didChangeScreenParametersNotification, object: nil,
            queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated { self?.place() }
        }
        refresh()
    }

    func stop() {
        stopped = true
        if let screens {
            NotificationCenter.default.removeObserver(screens)
        }
        screens = nil
        timer?.invalidate()
        timer = nil
        show(on: [])
    }

    private func refresh() {
        guard !stopped else { return }
        let targets = withObservationTracking {
            store.inUse
        } onChange: { [weak self] in
            Task { @MainActor in self?.refresh() }
        }
        windows.keep(targets)
        if targets.isEmpty {
            timer?.invalidate()
            timer = nil
        } else if timer == nil {
            timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
                MainActor.assumeIsolated { self?.place() }
            }
            timer?.tolerance = 0.2
        }
        place()
    }

    private func place() {
        guard !stopped else { return }
        let frames = store.inUse.map {
            windows.frame(of: $0, all: WindowList.all, current: WindowList.frame(of:))
        }
        show(on: Set(frames.compactMap(Self.screen(at:)).map(\.number)))
    }

    private func show(on numbers: Set<CGDirectDisplayID>) {
        let screens = NSScreen.screens.filter { numbers.contains($0.number) }
        let shown = Set(screens.map(\.number))
        for (number, panel) in panels where !shown.contains(number) {
            panel.orderOut(nil)
            panels[number] = nil
        }
        for screen in screens {
            if let panel = panels[screen.number] {
                if panel.frame != screen.frame {
                    panel.setFrame(screen.frame, display: true)
                }
            } else {
                let panel = GlowPanel(on: screen)
                panel.orderFrontRegardless()
                panels[screen.number] = panel
            }
        }
    }

    /// The screen a window is on, by its middle; the main screen while it is unknown.
    private static func screen(at frame: ComputerTarget.WindowFrame?) -> NSScreen? {
        let main = NSScreen.screens.first
        guard let frame, let main else { return main }
        // The window server measures from the main screen's top, AppKit from its bottom.
        let middle = NSPoint(
            x: frame.x + frame.width / 2, y: main.frame.maxY - (frame.y + frame.height / 2))
        return NSScreen.screens.first { $0.frame.contains(middle) } ?? main
    }
}

/// A panel that never activates Nest: macOS keeps a plain window of an app with a Dock icon
/// off other apps' full screen spaces, whatever its collection behaviour says.
private final class GlowPanel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }

    /// Created by the screen's global frame: made with `screen:` it stays off screen (B150
    /// live check).
    init(on screen: NSScreen) {
        super.init(
            contentRect: screen.frame, styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered, defer: false)
        isReleasedWhenClosed = false
        hidesOnDeactivate = false
        isOpaque = false
        backgroundColor = .clear
        hasShadow = false
        ignoresMouseEvents = true
        animationBehavior = .none
        level = .screenSaver
        collectionBehavior = [
            .canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle,
        ]
        contentView = NSHostingView(rootView: GlowEdge())
        setFrame(screen.frame, display: false)
    }

    /// It covers the menu bar, where a window is otherwise pushed down.
    override func constrainFrameRect(_ frameRect: NSRect, to screen: NSScreen?) -> NSRect {
        frameRect
    }
}

/// The window server's list, which needs no permission except for titles.
private enum WindowList {
    static func all() -> [ListedWindow] {
        let list =
            CGWindowListCopyWindowInfo([.optionAll, .excludeDesktopElements], kCGNullWindowID)
            as? [[String: Any]] ?? []
        var bundles: [pid_t: String] = [:]
        for app in NSWorkspace.shared.runningApplications {
            bundles[app.processIdentifier] = app.bundleIdentifier
        }
        return list.compactMap { info -> ListedWindow? in
            guard info[kCGWindowLayer as String] as? Int == 0, let frame = frame(in: info),
                let number = info[kCGWindowNumber as String] as? UInt32
            else { return nil }
            return ListedWindow(
                number: number,
                bundle: (info[kCGWindowOwnerPID as String] as? pid_t).flatMap { bundles[$0] },
                owner: info[kCGWindowOwnerName as String] as? String ?? "",
                title: info[kCGWindowName as String] as? String, frame: frame,
                visible: info[kCGWindowIsOnscreen as String] as? Bool ?? false)
        }
    }

    static func frame(of number: UInt32) -> ComputerTarget.WindowFrame? {
        let list =
            CGWindowListCopyWindowInfo([.optionIncludingWindow], number) as? [[String: Any]]
        return list?.first.flatMap(frame(in:))
    }

    private static func frame(in info: [String: Any]) -> ComputerTarget.WindowFrame? {
        guard let bounds = info[kCGWindowBounds as String] as? NSDictionary,
            let rect = CGRect(dictionaryRepresentation: bounds)
        else { return nil }
        return ComputerTarget.WindowFrame(
            x: rect.minX, y: rect.minY, width: rect.width, height: rect.height)
    }
}

extension NSScreen {
    /// The display's number, which stays the same while it is connected.
    fileprivate var number: CGDirectDisplayID {
        (deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value
            ?? 0
    }
}

/// The glowing edge: purple, breathing slowly unless motion is reduced.
private struct GlowEdge: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var bright = false

    var body: some View {
        let edge = RoundedRectangle(cornerRadius: 10)
        edge.strokeBorder(Palette.inUse, lineWidth: 4)
            .blur(radius: 8)
            .overlay(edge.strokeBorder(Palette.inUse.opacity(0.7), lineWidth: 1.5))
            .opacity(bright ? 1 : 0.5)
            .ignoresSafeArea()
            .accessibilityHidden(true)
            .onAppear {
                guard !reduceMotion else {
                    bright = true
                    return
                }
                withAnimation(.easeInOut(duration: 1.4).repeatForever()) { bright = true }
            }
    }
}
