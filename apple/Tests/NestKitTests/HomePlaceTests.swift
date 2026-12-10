import Foundation
import Testing

@testable import NestKit

/// A path from a chat's text reaches Finder only in the home folder, links resolved, and an
/// app is never opened (B177.8.11).
@Suite struct HomePlaceTests {
    private func inHome(_ check: (_ home: URL, _ real: String) throws -> Void) throws {
        let manager = FileManager.default
        let top = manager.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? manager.removeItem(at: top) }
        let home = top.appending(path: "home")
        for folder in ["home/My notes", "home/Tool.app/Contents", "home/Odd/Contents", "away"] {
            try manager.createDirectory(
                at: top.appending(path: folder), withIntermediateDirectories: true)
        }
        try Data().write(to: home.appending(path: "run.command"))
        try manager.createSymbolicLink(
            at: home.appending(path: "out"), withDestinationURL: top.appending(path: "away"))
        try manager.createSymbolicLink(
            at: home.appending(path: "docs"), withDestinationURL: home.appending(path: "Tool.app"))
        try check(home, #require(HomePlace.realPath(home.path)))
    }

    @Test func aFolderOpensAndWhatCouldRunIsOnlyShown() throws {
        try inHome { home, real in
            func showing(_ name: String, reveal: Bool = false) -> HomePlace.Showing? {
                HomePlace.showing(home.path + "/" + name, reveal: reveal, home: home)
            }
            #expect(showing("My notes") == .folder(real + "/My notes"))
            #expect(showing("My notes", reveal: true) == .inItsFolder(real + "/My notes"))
            #expect(showing("run.command") == .inItsFolder(real + "/run.command"))
            #expect(showing("Tool.app") == .inItsFolder(real + "/Tool.app"))
            #expect(showing("Odd") == .inItsFolder(real + "/Odd"))
            // A link with a harmless name to an app.
            #expect(showing("docs") == .inItsFolder(real + "/Tool.app"))
        }
    }

    @Test func nothingOutsideTheHomeFolderShows() throws {
        try inHome { home, _ in
            for path in [
                home.path + "/out", home.path + "/../away", home.path + "/gone", "My notes",
                "/Applications", "/", "/net/example.com", "/System/Volumes/Data/net/example.com",
            ] {
                #expect(HomePlace.showing(path, reveal: true, home: home) == nil, "\(path)")
            }
        }
    }

    /// Looking under `/net` can mount a disk by a name the text chose, so a link there counts
    /// before it is followed.
    @Test func aPathThatLeadsToAnotherComputerIsNotFollowed() throws {
        try inHome { home, _ in
            let manager = FileManager.default
            for (name, target) in [("far", "/net/example.com"), ("disk", "/"), ("loop", "loop")] {
                try manager.createSymbolicLink(
                    atPath: home.path + "/" + name, withDestinationPath: target)
            }
            for path in [
                "/NET/example.com", "/opt/../net/example.com", "/.nofollow/net/example.com",
                home.path + "/far/x", home.path + "/disk/net/example.com", home.path + "/loop",
            ] {
                #expect(HomePlace.leadsToNetwork(path), "\(path)")
            }
            #expect(!HomePlace.leadsToNetwork(home.path + "/docs"))
        }
    }
}
