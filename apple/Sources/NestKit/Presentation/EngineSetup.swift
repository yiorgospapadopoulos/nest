import Foundation

/// One row of Other engines in Settings > Accounts (B107): an engine past Claude and Codex,
/// its state in a word and its one action.
public struct EngineSetup: Sendable, Equatable {
    /// What the row's button does.
    public enum Action: Sendable, Equatable {
        case none
        /// Nest fetches the engine; `again` after a failed install.
        case install(again: Bool)
        /// The engine's login command, run in Terminal.
        case signIn(command: String)
        /// A key field the button reveals.
        case addKey(placeholder: String)
        case removeKey
    }

    /// An engine the user installs themselves that Nest did not find.
    public static let notOnPath = "Not on PATH: install it yourself"

    /// An engine Nest installs itself that it has not yet (B173): a copy the user installed
    /// is not used, which the state's hover text says.
    public static let notInstalled = "Nest's copy not installed"
    public static let notInstalledHelp =
        "Nest runs its own copy of this engine, kept in its data folder. One you installed yourself is not used."

    public static let gitWarningText =
        "Nest cannot block this engine's git commands, so it may commit or push on its own."

    /// The same beside the row, in a few words.
    public static let gitWarningShort = "Nest cannot stop its git"

    public let name: String
    public let title: String
    public let version: String?
    /// "Ready", "Signed out", "Not checked", "No key", "Nest's copy not installed",
    /// "Installing" or "Install failed".
    public let state: String
    /// What the state means, shown while the pointer rests on it.
    public var stateHelp: String? { state == Self.notInstalled ? Self.notInstalledHelp : nil }
    public var ready: Bool { state == "Ready" }
    public let installing: Bool
    /// Why installing failed, in plain words.
    public let failure: String?
    public let action: Action
    /// The warning's hover text; the row shows the short one.
    public let gitWarning: String?

    public init(_ provider: ProviderInfo) {
        name = provider.name
        title = provider.displayName
        version = provider.version
        gitWarning = provider.gitGuard ? nil : Self.gitWarningText
        installing = provider.state == .installing
        failure = provider.state == .installFailed ? provider.stateDetail : nil
        let canInstall = provider.installable
        switch provider.state {
        case .ready:
            (state, action) = Self.signIn(of: provider)
        case .installing:
            (state, action) = ("Installing", .none)
        case .notInstalled:
            (state, action) =
                canInstall
                ? (Self.notInstalled, .install(again: false)) : (Self.notOnPath, .none)
        case .installFailed:
            (state, action) = ("Install failed", canInstall ? .install(again: true) : .none)
        case .unknown:
            (state, action) = ("Not ready", .none)
        }
    }

    /// The other engines' rows, in the daemon's order: every engine but Claude and Codex,
    /// whose sections stay their own.
    public static func others(_ providers: [ProviderInfo]) -> [EngineSetup] {
        providers.filter { ![ProviderInfo.claude, "codex"].contains($0.name) }
            .map(EngineSetup.init)
    }

    /// Engines that report their plan's limits: Accounts gives each an accounts section of
    /// its own, as Claude's and Codex's, with this setup as a row under the accounts.
    public static let ownSection: Set<String> = ["antigravity"]

    public var hasOwnSection: Bool { Self.ownSection.contains(name) }

    private static func signIn(of provider: ProviderInfo) -> (String, Action) {
        let signedIn = provider.signedIn
        switch provider.signIn {
        case .apiKey:
            if signedIn == true { return ("Ready", .removeKey) }
            return ("No key", .addKey(placeholder: "Paste your \(provider.displayName) API key"))
        case .terminal, .unknown:
            let state =
                signedIn == true ? "Ready" : signedIn == false ? "Signed out" : "Not checked"
            if signedIn != true, let command = provider.loginCommand {
                return (state, .signIn(command: command))
            }
            return (state, .none)
        case .browser:
            return (signedIn == false ? "Signed out" : "Ready", .none)
        }
    }
}
