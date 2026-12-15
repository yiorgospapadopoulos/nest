import Foundation
import Observation

/// Every version's release notes (B175): read on every connect, so the notes of the version
/// Nest was updated to show once after the restart, and kept for Settings > About Nest. A
/// daemon without them, or a failed read, shows nothing.
@MainActor @Observable
public final class ReleaseNotesStore {
    /// Nil until the daemon first answers.
    public private(set) var notes: ReleaseNotes?
    /// The version Settings' list calls new and shows open, fixed while the list shows, so
    /// the report that ends its "New" on the daemon changes nothing on screen.
    public private(set) var fresh: String?

    let api: any NestAPI

    public init(api: any NestAPI) {
        self.api = api
    }

    /// A failed read keeps what is known.
    public func load() async {
        if let notes = try? await api.releaseNotes() {
            self.notes = notes
        }
    }

    /// The notes to show once now: those of the version this device was updated to.
    public var note: Release? {
        guard let version = notes?.afterUpdate else { return nil }
        return notes?.releases.first { $0.version == version }
    }

    /// Whether the note offers Earlier notes.
    public var hasEarlier: Bool { (notes?.releases.count ?? 0) > 1 }

    /// Puts the note away for good: at once, then the daemon is told and its answer
    /// replaces the notes.
    public func closeNote() {
        guard let version = notes?.afterUpdate else { return }
        notes?.afterUpdate = nil
        Task {
            if let answer = try? await api.markReleaseNotesSeen(version, place: .note) {
                notes = answer
            }
        }
    }

    /// Whether the version's row says "New": the daemon calls it new, or did when the list
    /// showed.
    public func isNew(_ release: Release) -> Bool {
        release.isNew || release.version == fresh
    }

    /// Settings lists the notes: the version the daemon calls new now keeps "New" while the
    /// list shows, and the daemon hears it was listed, which ends that.
    public func listShown() async {
        fresh = notes?.releases.first(where: \.isNew)?.version
        guard let fresh else { return }
        if let answer = try? await api.markReleaseNotesSeen(fresh, place: .list) {
            notes = answer
        }
    }

    /// The list went: the next time it shows, nothing it listed is new.
    public func listHidden() {
        fresh = nil
    }
}
