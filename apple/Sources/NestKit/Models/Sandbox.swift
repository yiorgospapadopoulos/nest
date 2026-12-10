import Foundation

/// Which new chats run in their engine's own sandbox (B177.2), the agent defaults'
/// `sandbox`: the chats working alone (pixies, habits, Autopilot and chats an agent
/// started), every chat, or none.
public enum SandboxDefault: String, Codable, Sendable, Hashable, CaseIterable {
    case alone
    case every
    case off

    public var label: String {
        switch self {
        case .alone: "Chats working alone"
        case .every: "Every chat"
        case .off: "Off"
        }
    }

    public var detail: String {
        switch self {
        case .alone: "Pixies, habits, Autopilot and chats an agent started"
        case .every: ""
        case .off: "Each engine's own settings decide"
        }
    }

    /// Whether a new chat runs in it; `alone` on Autopilot.
    public func covers(alone: Bool) -> Bool {
        self == .every || (self == .alone && alone)
    }

    /// What the sandbox changes and what it stops, from B177.2's checks of each engine.
    public static let help =
        "Shell commands run in the engine's own sandbox and write only in the chat's folder; "
        + "Claude's own file edits are not limited by it. Making or removing a worktree, or "
        + "merging into another folder, asks to run outside it, except in Bypass. Claude also "
        + "asks before reaching a new site. On Codex, chats working alone run without it so "
        + "they can still commit. ACP engines have no sandbox."
}

/// A pixie's sandbox switch (B177.2). Default follows `SandboxDefault`, for which a pixie
/// always works alone; a pixie stores it as `sandbox`, nil for Default, and updates send
/// `"default"` or the switch.
public enum PixieSandbox: Hashable, Sendable, Encodable {
    case standard
    case on
    case off

    public static let choices: [PixieSandbox] = [.standard, .on, .off]

    public init(_ stored: Bool?) {
        switch stored {
        case .some(true): self = .on
        case .some(false): self = .off
        case .none: self = .standard
        }
    }

    /// "Default (On)" names what Default means under the setting.
    public func label(under setting: SandboxDefault) -> String {
        switch self {
        case .standard: "Default (\(setting == .off ? "Off" : "On"))"
        case .on: "On"
        case .off: "Off"
        }
    }

    /// What the pixie stores: nil for Default.
    public var stored: Bool? {
        switch self {
        case .standard: nil
        case .on: true
        case .off: false
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        if let stored { try container.encode(stored) } else { try container.encode("default") }
    }
}
