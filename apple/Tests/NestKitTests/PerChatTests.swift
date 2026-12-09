import Foundation
import Observation
import Testing

@testable import NestKit

/// B177.8.4: a change to one chat wakes only what shows that chat.
@MainActor
@Suite struct PerChatTests {
    let model = AppModel(
        api: FakeAPI(), events: ManualEventSource(), preferences: MemoryStore())

    init() {
        add(Fixture.session("s1"))
        add(Fixture.session("s2"))
    }

    func add(_ session: Session) {
        model.live.route(
            Fixture.event(
                EventType.sessionCreated, Fixture.json(["session": session]), session: session.id))
    }

    func state(_ state: String, of id: String) {
        model.live.route(
            Fixture.event(EventType.sessionState, #"{"state": "\#(state)"}"#, session: id))
    }

    /// Whether `change` wakes what `read` read.
    func wakes(_ read: () -> Void, _ change: () -> Void) -> Bool {
        nonisolated(unsafe) var woken = false
        withObservationTracking(read) { woken = true }
        change()
        return woken
    }

    @Test func aChatsStatusWakesOnlyItsOwnRow() {
        let sessions = model.sessions
        #expect(wakes({ _ = sessions.session("s1") }, { state("running", of: "s1") }))
        #expect(!wakes({ _ = sessions.session("s2") }, { state("idle", of: "s1") }))
        // What lists every chat still hears of each change.
        #expect(wakes({ _ = sessions.sessions }, { state("running", of: "s1") }))
        // A row of a chat not loaded yet wakes when it arrives.
        #expect(wakes({ _ = sessions.session("s3") }, { add(Fixture.session("s3")) }))
    }

    @Test func aChatsActivityWakesOnlyItsOwnRow() {
        let activity = model.activity
        func tasks(_ id: String) {
            model.live.route(
                Fixture.event(
                    EventType.sessionTasks,
                    #"{"tasks": [{"id": "1", "subject": "Build", "status": "pending"}]}"#,
                    session: id))
        }
        #expect(!wakes({ _ = activity.goals(session: "s2") }, { tasks("s1") }))
        #expect(wakes({ _ = activity.goals(session: "s2") }, { tasks("s2") }))
    }

    /// A tab shows whether any chat runs, so a second one starting changes nothing on it.
    @Test func aDerivedValueWakesOnlyWhenItComesOutDifferent() async throws {
        let sessions = model.sessions
        let status = Derived { sessions.status(of: "todo-ui") }
        #expect(!status.value.running)
        state("running", of: "s1")
        try await waitFor { status.value.running }

        nonisolated(unsafe) var woken = false
        withObservationTracking {
            _ = status.value
        } onChange: {
            woken = true
        }
        state("running", of: "s2")
        state("idle", of: "s1")
        try await Task.sleep(for: .milliseconds(20))
        #expect(!woken)

        state("idle", of: "s2")
        try await waitFor { !status.value.running }
        #expect(woken)
    }

    /// Listing every chat must stay one observation: one for each chat made the views that
    /// list them 10 times slower with 1,000 chats.
    @Test func listingEveryChatDoesNotReadThemOneByOne() {
        let plain = Dictionary(uniqueKeysWithValues: (0..<2_000).map { ("c\($0)", $0) })
        let chats = PerChat<Int>()
        chats.replace(with: plain)
        func fastest(_ read: () -> Int) -> Duration {
            let clock = ContinuousClock()
            return (0..<50).map { _ in
                clock.measure {
                    withObservationTracking {
                        _ = read()
                    } onChange: {
                    }
                }
            }.min()!
        }
        #expect(
            fastest { chats.all.values.reduce(0, +) }
                < fastest { plain.values.reduce(0, +) } * 4)
    }

    @Test func aChatsTreeFollowsTheChatsItStarted() {
        let sessions = model.sessions
        var child = Fixture.session("c1")
        child.startedBySession = "s1"
        #expect(sessions.started(by: "s1").isEmpty)
        #expect(wakes({ _ = sessions.started(by: "s1") }, { add(child) }))
        #expect(sessions.started(by: "s1").map(\.id) == ["c1"])
        #expect(!wakes({ _ = sessions.started(by: "s2") }, { state("running", of: "c1") }))

        child.archivedAt = Date(timeIntervalSince1970: 2_000)
        add(child)
        #expect(sessions.started(by: "s1").isEmpty)
    }
}
