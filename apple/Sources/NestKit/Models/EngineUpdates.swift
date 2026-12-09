import Foundation

/// Where the engine updates stand, as `GET /api/updates` and `updates.changed` say (B121).
public struct EngineUpdates: Codable, Sendable, Hashable {
    public enum Phase: String, Codable, Sendable {
        case idle = "none"
        case checking, preparing, ready
    }

    public var state: Phase
    /// What Relaunch changes; only while `state` is ready.
    public var engines: [EngineUpdate]
    /// The chats a relaunch would interrupt right now.
    public var busyChats: Int
    public var canUndo: Bool
    /// The Nest version Undo goes back to; nil when it goes back to the engines from before.
    public var undoVersion: String?
    /// A plain sentence for the user, until dismissed.
    public var notice: String?
    /// A new Nest that Relaunch installs (B130).
    public var app: AppUpdate?
    /// The app that belongs to the running daemon; an app of another version swaps to it.
    public var appFile: AppFile?

    public init(
        state: Phase = .idle, engines: [EngineUpdate] = [], busyChats: Int = 0,
        canUndo: Bool = false, undoVersion: String? = nil, notice: String? = nil,
        app: AppUpdate? = nil, appFile: AppFile? = nil
    ) {
        self.state = state
        self.engines = engines
        self.busyChats = busyChats
        self.canUndo = canUndo
        self.undoVersion = undoVersion
        self.notice = notice
        self.app = app
        self.appFile = appFile
    }

    enum CodingKeys: String, CodingKey {
        case state, engines, notice, app
        case busyChats = "busy_chats"
        case canUndo = "can_undo"
        case undoVersion = "undo_version"
        case appFile = "app_file"
    }
}

/// What Relaunch would install of Nest itself.
public struct AppUpdate: Codable, Sendable, Hashable {
    public var version: String
    public var notes: String

    public init(version: String, notes: String) {
        self.version = version
        self.notes = notes
    }

    /// Such as "Nest 1.2.0".
    public var change: String { "Nest \(version)" }

    /// What the offer's panel lists of the notes, one change a line; the rest is on the
    /// release page.
    private static let shownNotes = 4

    private var changes: [String] {
        notes.split(whereSeparator: \.isNewline)
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
    }

    public var firstNotes: [String] { Array(changes.prefix(Self.shownNotes)) }

    public var hasMoreNotes: Bool { changes.count > Self.shownNotes }

    public var releasePage: URL? {
        URL(string: "https://github.com/yiorgospapadopoulos/nest/releases/tag/v\(version)")
    }
}

/// A release's app on this machine: the zip the release made with `ditto`.
public struct AppFile: Codable, Sendable, Hashable {
    public var version: String
    public var path: String

    public init(version: String, path: String) {
        self.version = version
        self.path = path
    }
}

public struct EngineUpdate: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var current: String
    public var new: String

    public init(id: String, name: String, current: String, new: String) {
        self.id = id
        self.name = name
        self.current = current
        self.new = new
    }

    /// Such as "Claude Code 2.1.317 → 2.1.318".
    public var change: String { "\(name) \(current) → \(new)" }
}
