import Foundation

/// A session's uncommitted work (HEAD against the working tree), untracked files
/// included, with what Approve publishes it on.
public struct SessionDiff: Decodable, Sendable, Hashable {
    /// The commit the work is compared with; nil when the repository had no commits.
    public var base: String?
    /// HEAD as the review was read; Approve sends its commit back and is refused if it
    /// moved.
    /// Nil from daemons before B32.
    public var head: ReviewHead?
    public var files: [FileDiff]
    public var stats: DiffStats
    /// A hash of HEAD and every file shown; Approve sends it back and is
    /// refused when the changes differ from this review. Nil from daemons before B34.
    public var fingerprint: String?

    /// Where Approve goes: "Pushes to <branch>", or "Commits to <branch>, not pushed" for
    /// an approve that only commits (B56); nil when HEAD names no branch.
    public func target(pushes: Bool) -> String? {
        head?.branch.map { pushes ? "Pushes to \($0)" : "Commits to \($0), not pushed" }
    }

    enum CodingKeys: String, CodingKey {
        case base, head, files, stats, fingerprint
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        base = try container.decodeIfPresent(String.self, forKey: .base)
        head = try container.decodeIfPresent(ReviewHead.self, forKey: .head)
        files = try container.decode([FileDiff].self, forKey: .files)
        stats = try container.decode(DiffStats.self, forKey: .stats)
        fingerprint = try container.decodeIfPresent(String.self, forKey: .fingerprint)
    }

    /// Files marked shared with another in-place chat or the user (B177.3).
    public var sharedFiles: [FileDiff] {
        files.filter { $0.shared != nil }
    }

    /// Shared files currently held back from Approve for this chat (B177.3).
    public var heldBackFiles: [FileDiff] {
        files.filter { $0.shared?.heldBack == true }
    }

    /// Paths in this diff that can be committed by this chat (excluding held-back shared files).
    public func committablePaths(fallback: [String]? = nil) -> [String] {
        if sharedFiles.isEmpty, let fallback {
            return fallback
        }
        return files.filter { $0.shared?.heldBack != true }.map(\.path)
    }
}

/// HEAD's commit and the branch it names, each nil when there is none.
public struct ReviewHead: Decodable, Sendable, Hashable {
    public var commit: String?
    public var branch: String?

    public init(commit: String?, branch: String?) {
        self.commit = commit
        self.branch = branch
    }
}

public struct DiffStats: Decodable, Sendable, Hashable {
    public var files: Int
    public var additions: Int
    public var deletions: Int
}

public enum FileStatus: String, UnknownSafeEnum {
    case added, modified, deleted, renamed
    case unknown
}

/// Another open in-place chat, or the user ("You"), that also edited a file (B177.3).
public struct SharedFilePeer: Decodable, Sendable, Hashable {
    public var sessionID: String?
    public var title: String

    public init(sessionID: String?, title: String) {
        self.sessionID = sessionID
        self.title = title
    }

    enum CodingKeys: String, CodingKey {
        case title
        case sessionID = "session_id"
    }

    /// Formats peer names into readable prose ("Chat B", "Chat B and You").
    public static func formatNames(_ peers: [SharedFilePeer]) -> String {
        let names = peers.map(\.title)
        switch names.count {
        case 0: return "another chat"
        case 1: return names[0]
        case 2: return "\(names[0]) and \(names[1])"
        default: return "\(names.dropLast().joined(separator: ", ")) and \(names[names.count - 1])"
        }
    }
}

/// Shared-file state on an in-place review file (B177.3).
public struct SharedFileInfo: Decodable, Sendable, Hashable {
    public var others: [SharedFilePeer]
    public var takenBy: String?
    public var takenByTitle: String?
    public var heldBack: Bool
    public var contentOID: String

    public init(
        others: [SharedFilePeer], takenBy: String? = nil, takenByTitle: String? = nil,
        heldBack: Bool = true, contentOID: String = ""
    ) {
        self.others = others
        self.takenBy = takenBy
        self.takenByTitle = takenByTitle
        self.heldBack = heldBack
        self.contentOID = contentOID
    }

    enum CodingKeys: String, CodingKey {
        case others
        case takenBy = "taken_by"
        case takenByTitle = "taken_by_title"
        case heldBack = "held_back"
        case contentOID = "content_oid"
    }
}

public struct FileDiff: Decodable, Sendable, Hashable, Identifiable {
    public var path: String
    /// The previous path of a renamed file.
    public var oldPath: String?
    public var status: FileStatus
    public var additions: Int
    public var deletions: Int
    public var binary: Bool
    /// Lines beyond the daemon's per-file limit are left out; the counts include them.
    public var truncated: Bool
    public var hunks: [Hunk]
    /// Sent by daemons from B32 on; read through `isNestedRepository`.
    var nested: Bool?
    /// Present when another in-place chat or the user also edited this file before commit (B177.3).
    public var shared: SharedFileInfo?

    public var id: String { path }

    /// A git repository inside the work, which Nest does not commit; Approve is
    /// refused while one is among the changes.
    public var isNestedRepository: Bool { nested ?? false }

    public static let nestedRepositoryNote = "Nested repository, not committed"

    enum CodingKeys: String, CodingKey {
        case path, status, additions, deletions, binary, truncated, hunks, shared
        case oldPath = "old_path"
        case nested = "nested_repository"
    }
}

public struct Hunk: Decodable, Sendable, Hashable {
    public var oldStart: Int
    public var oldLines: Int
    public var newStart: Int
    public var newLines: Int
    /// The text after the @@ range, usually the enclosing function.
    public var header: String
    public var lines: [DiffLine]

    enum CodingKeys: String, CodingKey {
        case header, lines
        case oldStart = "old_start"
        case oldLines = "old_lines"
        case newStart = "new_start"
        case newLines = "new_lines"
    }
}

public enum DiffLineKind: String, UnknownSafeEnum {
    case context, add, delete
    case unknown
}

public struct DiffLine: Decodable, Sendable, Hashable {
    public var kind: DiffLineKind
    public var text: String
    public var oldLine: Int?
    public var newLine: Int?

    enum CodingKeys: String, CodingKey {
        case kind, text
        case oldLine = "old_line"
        case newLine = "new_line"
    }
}
