import Foundation

/// Every version's release notes (B175), as `GET /api/release-notes` answers them for this
/// device.
public struct ReleaseNotes: Codable, Sendable, Hashable {
    /// Newest first.
    public var releases: [Release]
    /// The version whose notes this device shows once now, if any.
    public var afterUpdate: String?

    public init(releases: [Release], afterUpdate: String? = nil) {
        self.releases = releases
        self.afterUpdate = afterUpdate
    }

    enum CodingKeys: String, CodingKey {
        case releases
        case afterUpdate = "after_update"
    }
}

public struct Release: Codable, Sendable, Hashable, Identifiable {
    public var version: String
    /// A plain date, `YYYY-MM-DD`.
    public var date: String
    public var changes: [String]
    /// Its row in Settings says "New" on this device.
    public var isNew: Bool

    public init(version: String, date: String, changes: [String], isNew: Bool = false) {
        self.version = version
        self.date = date
        self.changes = changes
        self.isNew = isNew
    }

    public var id: String { version }

    enum CodingKeys: String, CodingKey {
        case version, date, changes
        case isNew = "new"
    }
}

/// Where this device saw a version's notes: the note shown once after an update, or the
/// list in Settings.
public enum ReleaseNotesPlace: String, Codable, Sendable {
    case note, list
}

/// `POST /api/release-notes/seen`.
struct ReleaseNotesSeenRequest: Encodable {
    let version: String
    let place: ReleaseNotesPlace
}
