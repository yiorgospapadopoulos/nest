import Foundation
import Testing

@testable import NestKit

/// B177.8.16: what events keep current is read once, not again on each project tab switch.
@MainActor
@Suite struct LiveReadsTests {
    let api = FakeAPI()
    let activity: ActivityStore

    init() {
        api.set { $0.sessions = ["s1", "s2", "s3"].map { Fixture.session($0) } }
        activity = ActivityStore(api: api)
    }

    private func reads(_ call: String) -> Int {
        api.calls.count { $0 == call }
    }

    @Test func onlyTheNewlyWatchedChatsAreRead() async {
        activity.reads.follow(true)
        await activity.loadMissing(["s1", "s2"])
        await activity.loadMissing(["s1", "s2", "s3"])
        #expect(["s1", "s2", "s3"].map { reads("session \($0)") } == [1, 1, 1])
    }

    /// The panel and the chat's pane ask for the same chat as a project opens.
    @Test func askingTwiceAtOnceReadsOnce() async throws {
        activity.reads.follow(true)
        let (gate, open) = AsyncStream<Void>.makeStream()
        api.set { $0.gates["session"] = gate }
        let first = Task { try await activity.loadIfMissing(session: "s1") }
        await api.reached("session")
        let second = Task { await activity.loadMissing(["s1", "s2"]) }
        await api.reached("session", count: 2)
        open.finish()
        try await first.value
        await second.value
        #expect(reads("session s1") == 1)
        #expect(reads("session s2") == 1)
    }

    /// Nothing tells what changed while the socket was down, so all of it is read again, and
    /// a read from before counts for nothing.
    @Test func aReconnectReadsAgain() async throws {
        activity.reads.follow(true)
        let (gate, open) = AsyncStream<Void>.makeStream()
        api.set { $0.gates["session"] = gate }
        let early = Task { try await activity.loadIfMissing(session: "s1") }
        await api.reached("session")
        activity.reads.follow(false)
        activity.reads.follow(true)
        open.finish()
        try await early.value
        try await activity.loadIfMissing(session: "s1")
        #expect(reads("session s1") == 2)
    }

    @Test func whileDisconnectedOrAfterAFailureItIsReadAgain() async {
        await activity.loadMissing(["s1"])
        await activity.loadMissing(["s1"])
        #expect(reads("session s1") == 2)

        activity.reads.follow(true)
        api.fail("session")
        await activity.loadMissing(["s2"])
        api.set { $0.failures = [:] }
        await activity.loadMissing(["s2"])
        #expect(reads("session s2") == 2)
    }

    /// A moved chat runs in another folder, and a project's new run command has no run event.
    @Test func aRunIsReadAgainForANewFolderOrCommand() async {
        let runs = RunStore(api: api)
        api.set { $0.runs["s1"] = RunFixture.status(.stopped) }
        runs.reads.follow(true)
        await runs.loadIfMissing("s1", folder: "/a")
        await runs.loadIfMissing("s1", folder: "/a")
        #expect(reads("runStatus s1") == 1)
        await runs.loadIfMissing("s1", folder: "/b")
        #expect(reads("runStatus s1") == 2)
        runs.apply(Fixture.event(EventType.repoUpdated, #"{"name": "todo-ui"}"#, session: nil))
        await runs.loadIfMissing("s1", folder: "/b")
        #expect(reads("runStatus s1") == 3)
    }
}
