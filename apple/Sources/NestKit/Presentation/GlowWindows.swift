import Foundation

/// A window as the window server lists it, its frame in points from the main screen's top
/// left.
public struct ListedWindow: Sendable, Equatable {
    public var number: UInt32
    /// The app's bundle id; nil for a bare program, such as the Android emulator.
    public var bundle: String?
    public var owner: String
    /// Nil without Screen Recording.
    public var title: String?
    public var frame: ComputerTarget.WindowFrame
    /// On the desktop or full screen space its display shows now.
    public var visible: Bool

    public init(
        number: UInt32, bundle: String? = nil, owner: String = "", title: String? = nil,
        frame: ComputerTarget.WindowFrame, visible: Bool = true
    ) {
        self.number = number
        self.bundle = bundle
        self.owner = owner
        self.title = title
        self.frame = frame
        self.visible = visible
    }
}

/// Finds the window of each app a chat is using and follows it as it moves, for the glow
/// around its screen (B150). The daemon says where a window was only when the chat looks.
public struct GlowWindows {
    private struct Followed {
        var number: UInt32
        /// What the daemon said when this window was found: another look finds it again.
        var said: ComputerTarget.WindowFrame?
    }

    private var followed: [String: Followed] = [:]

    public init() {}

    /// Where the target's window is now; nil when it has none to be found, such as a phone.
    /// `all` lists every window, the front ones first, and is asked only to find a window;
    /// `current` gives a known window's frame, nil once it is gone.
    public mutating func frame(
        of target: ComputerTarget, all: () -> [ListedWindow],
        current: (UInt32) -> ComputerTarget.WindowFrame?
    ) -> ComputerTarget.WindowFrame? {
        if let known = followed[target.key], known.said == target.frame,
            let frame = current(known.number)
        {
            return frame
        }
        followed[target.key] = nil
        guard let window = Self.find(target, in: all) else { return target.frame }
        followed[target.key] = Followed(number: window.number, said: target.frame)
        return window.frame
    }

    /// Forgets the windows of targets no chat uses any more.
    public mutating func keep(_ targets: [ComputerTarget]) {
        let keys = Set(targets.map(\.key))
        followed = followed.filter { keys.contains($0.key) }
    }

    /// The window the chat looked at, by its frame; else the app's front one, or its largest
    /// when it shows none. The shared browser is told apart from the user's only by its
    /// frame.
    private static func find(
        _ target: ComputerTarget, in all: () -> [ListedWindow]
    ) -> ListedWindow? {
        guard let owns = owner(of: target.key) else { return nil }
        let isBrowser = target.key == browser
        if isBrowser, target.frame == nil { return nil }
        let windows = all().filter(owns)
        if let said = target.frame,
            let same = windows.first(where: { near($0.frame, said) })
        {
            return same
        }
        guard !isBrowser else { return nil }
        let real = windows.filter { min($0.frame.width, $0.frame.height) >= smallest }
        return real.first(where: \.visible) ?? real.max { area($0.frame) < area($1.frame) }
    }

    /// A shorter or narrower one is a bar, such as a full screen app's title bar, which is
    /// a window of its own off the screen.
    private static let smallest = 100.0

    private static let browser = "browser"
    private static let simulator = "com.apple.iphonesimulator"
    /// The browsers the daemon can share, as in `backends/browser.py`.
    private static let browsers: Set<String> = [
        "com.google.Chrome", "org.chromium.Chromium", "com.microsoft.edgemac",
        "com.brave.Browser",
    ]

    /// Which windows are the target's app's; nil when it has none on this Mac.
    private static func owner(of key: String) -> ((ListedWindow) -> Bool)? {
        if key == browser {
            return { $0.bundle.map(browsers.contains) ?? false }
        }
        guard let colon = key.firstIndex(of: ":") else { return nil }
        let name = String(key[key.index(after: colon)...])
        switch key[..<colon] {
        case "mac": return { $0.bundle == name }
        case "ios": return { $0.bundle == simulator }
        case "android": return emulator(name)
        default: return nil
        }
    }

    /// An emulator's window is titled "Android Emulator - Pixel_8:5554".
    private static func emulator(_ name: String) -> ((ListedWindow) -> Bool)? {
        let part: String
        if name.hasPrefix("emulator-") {
            part = ":" + name.dropFirst("emulator-".count)
        } else if name.hasPrefix("avd:") {
            part = " " + name.dropFirst("avd:".count) + ":"
        } else {
            return nil
        }
        return { $0.owner.hasPrefix("qemu-system") && $0.title?.contains(part) ?? true }
    }

    private static func near(
        _ one: ComputerTarget.WindowFrame, _ other: ComputerTarget.WindowFrame
    ) -> Bool {
        abs(one.x - other.x) < 1 && abs(one.y - other.y) < 1
            && abs(one.width - other.width) < 1 && abs(one.height - other.height) < 1
    }

    private static func area(_ frame: ComputerTarget.WindowFrame) -> Double {
        frame.width * frame.height
    }
}
