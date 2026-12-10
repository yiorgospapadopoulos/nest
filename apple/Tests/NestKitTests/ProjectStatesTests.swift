import CoreGraphics
import Observation
import Testing

@testable import NestKit

/// B177.8.16: a pane's move wakes the workspace and the rows it changes, not the sidebar, the
/// panels, the island or another project.
@MainActor
@Suite struct ProjectStatesTests {
    static let size = CGSize(width: 1200, height: 800)
    let app = AppStore(api: FakeAPI(), store: MemoryStore())

    init() {
        app.update("a") {
            $0.openChat("1", in: Self.size)
            $0.openChat("2", in: Self.size)
        }
        app.update("b") { $0.openChat("9", in: Self.size) }
    }

    func wakes(_ read: () -> Void, _ change: () -> Void) -> Bool {
        nonisolated(unsafe) var woken = false
        withObservationTracking(read) { woken = true }
        change()
        return woken
    }

    /// What the window, the side bars and the island read of a project.
    func readAround(_ project: String) {
        _ = app.projectNames
        _ = app.chrome(of: project)
        _ = NotificationPolicy.focusedChat(
            app: app, pixies: [], pixiesOpen: false, windowFocused: true)
    }

    @Test func resizingWakesOnlyTheWorkspace() throws {
        let split = try #require(app.state(of: "a").layout.gutterFrames(in: Self.size).first).split
        var ratio = 0.5
        func resize() {
            ratio += 0.05
            app.update("a") { $0.layout.resize(split: split, ratio: ratio, in: Self.size) }
        }
        #expect(wakes({ _ = app.state(of: "a") }, resize))
        #expect(!wakes({ readAround("a") }, resize))
        #expect(!wakes({ _ = app.panes(of: "a") }, resize))
        #expect(!wakes({ _ = app.rowState(of: "1", in: "a") }, resize))
        #expect(!wakes({ _ = app.state(of: "b") }, resize))
    }

    @Test func openingAPaneWakesOnlyTheRowsItChanges() {
        #expect(app.rowState(of: "1", in: "a") == .open)
        #expect(app.rowState(of: "2", in: "a") == .focused)
        func open(_ chat: String) -> () -> Void {
            { app.update("a") { $0.openChat(chat, in: Self.size) } }
        }
        #expect(!wakes({ _ = app.rowState(of: "1", in: "a") }, open("3")))
        #expect(wakes({ _ = app.rowState(of: "4", in: "a") }, open("4")))
        #expect(app.rowState(of: "4", in: "a") == .focused)
        #expect(
            !wakes({ _ = app.chrome(of: "a") }) {
                app.update("a") { $0.closePane("4") }
            })
        #expect(app.rowState(of: "4", in: "a") == .closed)
        #expect(app.panes(of: "a") == ["1", "2", "3"])
    }

    @Test func squeezingASideBarWakesTheChrome() {
        #expect(wakes({ readAround("a") }) { app.update("a") { $0.leftCollapsed = true } })
        #expect(app.chrome(of: "a").leftCollapsed)
        #expect(!app.chrome(of: "b").leftCollapsed)
    }

    /// A view of a project without a state follows its first one.
    @Test func aNewProjectWakesWhatWaitsForIt() {
        #expect(
            wakes({ _ = app.panes(of: "c") }) {
                app.update("c") { $0.openChat("7", in: Self.size) }
            })
        #expect(app.projectNames == ["a", "b", "c"])
        #expect(app.openPanes == ["1", "2", "7", "9"])
    }
}
