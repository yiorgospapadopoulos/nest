import Foundation
import Synchronization
import Testing

@testable import NestKit

@Suite struct EventBatchesTests {
    let source = ManualEventSource()
    let window = HeldSleeper()

    func event(_ id: Int) -> Event {
        Fixture.event(EventType.sessionState, #"{"state": "running"}"#, id: id)
    }

    @Test func eventsGatherUntilTheirWindowEnds() async throws {
        var updates = source.batches(sleeper: window).makeAsyncIterator()
        source.continuation.yield(.event(event(1)))
        await window.until(waiting: 1)
        window.end()
        #expect(try await updates.next() == .events([event(1)]))

        for id in 2...4 {
            source.continuation.yield(.event(event(id)))
        }
        source.continuation.finish()
        #expect(try await updates.next() == .events([event(2), event(3), event(4)]))
        #expect(try await updates.next() == nil)
    }

    /// The stores reload on a connect, so what came before it must be applied before it.
    @Test func aConnectionChangeDeliversWhatCameBeforeItFirst() async throws {
        var updates = source.batches(sleeper: window).makeAsyncIterator()
        source.continuation.yield(.event(event(1)))
        source.continuation.yield(.reconnecting(attempt: 1, delay: 0.5))
        source.continuation.yield(.connected(resumed: true))
        source.continuation.yield(.event(event(2)))
        source.continuation.finish(throwing: EventStreamError.unauthorized)

        #expect(try await updates.next() == .events([event(1)]))
        #expect(try await updates.next() == .reconnecting(attempt: 1, delay: 0.5))
        #expect(try await updates.next() == .connected)
        #expect(try await updates.next() == .events([event(2)]))
        await #expect(throws: EventStreamError.unauthorized) { _ = try await updates.next() }
    }

    /// Nothing reaches the stores while the window is open; then everything does.
    @MainActor @Test func theLiveSyncAppliesWhatAWindowGathered() async throws {
        let model = AppModel(api: FakeAPI(), events: source, preferences: MemoryStore())
        model.live.sleeper = window
        for id in ["s1", "s2"] {
            let session = Fixture.json(["session": Fixture.session(id)])
            model.live.route(Fixture.event(EventType.sessionCreated, session, session: id))
        }
        var running: Set<String> {
            Set(model.sessions.sessions.values.filter { $0.state == .running }.map(\.id))
        }
        let run = Task { await model.live.run() }
        for id in ["s1", "s2"] {
            source.continuation.yield(
                .event(
                    Fixture.event(EventType.sessionState, #"{"state": "running"}"#, session: id)))
        }
        await window.until(waiting: 1)
        try await Task.sleep(for: .milliseconds(10))
        #expect(running.isEmpty)

        window.end()
        source.continuation.finish()
        await run.value
        #expect(running == ["s1", "s2"])
    }
}

/// Sleeps until the test ends the window.
final class HeldSleeper: Sleeper {
    private let held = Mutex<[CheckedContinuation<Void, Never>]>([])
    private let changes = Changes()

    func sleep(seconds: Double) async throws {
        await withCheckedContinuation { continuation in
            held.withLock { $0.append(continuation) }
            changes.note()
        }
    }

    func until(waiting count: Int) async {
        await changes.until { [self] in held.withLock { $0.count >= count } }
    }

    func end() {
        let waiting = held.withLock { held in
            defer { held = [] }
            return held
        }
        waiting.forEach { $0.resume() }
    }
}
