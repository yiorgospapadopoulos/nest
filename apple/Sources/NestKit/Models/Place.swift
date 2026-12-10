import Foundation

/// A file or folder a chat's text names that the daemon says is there (B177.8.11).
public struct Place: Codable, Sendable, Hashable {
    /// What a click does: a file of the chat opens, a folder opens in Finder, anything else
    /// in the home folder is shown in its folder, and outside it only its path is copied.
    public enum Opens: String, Codable, Sendable {
        case viewer, folder, reveal, copy
    }

    public var path: String
    public var opens: Opens
    public var folder: Bool
    /// In the home folder, so Finder may show it.
    public var reveal: Bool

    public init(path: String, opens: Opens, folder: Bool, reveal: Bool) {
        self.path = path
        self.opens = opens
        self.folder = folder
        self.reveal = reveal
    }
}

/// `POST /api/sessions/{id}/places`.
struct FindPlaces: Encodable, Sendable {
    /// As many paths as one request takes.
    static let most = 500

    var paths: [String]
}

struct Places: Decodable, Sendable {
    var places: [String: Place]
}
