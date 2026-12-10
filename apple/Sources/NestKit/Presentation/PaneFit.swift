import Foundation

/// What a pane's header and composer show at the pane's width. A chat's header keeps its
/// name first (B60): it drops the run's extra ports (B108) and the pull request chip, then
/// shortens who started the chat.
/// A pixie's header shortens its Details button to the icon, then drops its status word
/// and @slug. The composer's summary fits itself with the short labels below.
public struct PaneFit: Sendable, Equatable {
    /// The word beside the icon of a pixie's Details button.
    public let showsDetailsLabel: Bool
    /// Who started a chat in full and a pixie's @slug, in a header.
    public let showsHeaderDetails: Bool
    /// The status word beside its dot, in a pixie's header; a chat's header shows the dot.
    public let showsStatusLabel: Bool
    public let showsPullRequest: Bool
    /// A run's port chips beyond the first (B108); narrower headers keep the first and
    /// stop.
    public let showsAllPorts: Bool
    /// Tighter header and composer controls.
    public let compact: Bool

    public init(width: Double) {
        showsDetailsLabel = width >= 480
        showsPullRequest = width >= 420
        showsAllPorts = width >= 400
        showsHeaderDetails = width >= 360
        showsStatusLabel = width >= 380
        compact = width < 380
    }

    /// A model's name without its version.
    public static func shortModel(_ label: String) -> String {
        label.split(separator: " ").first.map(String.init) ?? label
    }
}

extension Effort {
    /// The composer summary's label in a narrow pane.
    public var shortLabel: String {
        switch self {
        case .medium: "Med"
        case .xhigh: "X-high"
        default: label
        }
    }
}

extension PermissionMode {
    /// The composer summary's label in a narrow pane.
    public var shortLabel: String {
        self == .acceptEdits ? "Edits" : label
    }
}
