/// How many chat pages stay loaded while no view shows them. Each is a process of about
/// 100 MB. Going back and forth between two projects of four panes, with their side chats,
/// loads nothing again while memory lasts; when macOS runs short, the pages hidden longest
/// go first, and no new ones stay until it has room again.
public struct OffScreenPages: Sendable {
    /// How short of memory macOS says it is.
    public enum Pressure: Sendable {
        case normal, warning, critical
    }

    private static let gigabyte: UInt64 = 1 << 30
    /// Kept while macOS warns, for the switch back to the last project.
    private static let keptOnWarning = 2

    public var pressure = Pressure.normal
    private let limit: Int

    public init(physicalMemory: UInt64) {
        limit =
            switch physicalMemory {
            case ..<(16 * Self.gigabyte): 5
            case ..<(32 * Self.gigabyte): 8
            case ..<(64 * Self.gigabyte): 12
            default: 16
            }
    }

    public var kept: Int {
        switch pressure {
        case .normal: limit
        case .warning: min(limit, Self.keptOnWarning)
        case .critical: 0
        }
    }

    /// The pages to free, of the hidden ones listed from the last hidden to the first.
    public func evicted<Page>(_ hidden: [Page]) -> [Page] {
        Array(hidden.dropFirst(kept))
    }
}
