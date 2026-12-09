import Foundation
import Synchronization

/// What `LiveSync` applies in one pass on the main actor: a change of the connection, or
/// every event of a short moment.
enum LiveUpdate: Sendable, Equatable {
    case connected
    case reconnecting(attempt: Int, delay: Double)
    case events([Event])
}

extension EventSource {
    /// The source's updates in their order, with events gathered for `window` seconds before
    /// they are delivered together. Busy chats send hundreds a second, and each delivery is
    /// one more pass over the views. The gathering runs off the main actor.
    func batches(window: Double = 0.04, sleeper: any Sleeper = TaskSleeper())
        -> AsyncThrowingStream<LiveUpdate, any Error>
    {
        AsyncThrowingStream { continuation in
            let gathered = GatheredEvents(continuation)
            let task = Task {
                do {
                    for try await update in updates() {
                        switch update {
                        case .connected: gathered.deliver(then: .connected)
                        case .reconnecting(let attempt, let delay):
                            gathered.deliver(then: .reconnecting(attempt: attempt, delay: delay))
                        case .event(let event):
                            guard gathered.add(event) else { continue }
                            Task {
                                try? await sleeper.sleep(seconds: window)
                                gathered.deliver()
                            }
                        }
                    }
                    gathered.deliver()
                    continuation.finish()
                } catch {
                    gathered.deliver()
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }
}

/// Events waiting to be delivered together. Delivering holds the lock, so the stream's task
/// and the window's end cannot put them out of order.
private final class GatheredEvents: Sendable {
    private let continuation: AsyncThrowingStream<LiveUpdate, any Error>.Continuation
    private let waiting = Mutex<[Event]>([])

    init(_ continuation: AsyncThrowingStream<LiveUpdate, any Error>.Continuation) {
        self.continuation = continuation
    }

    /// True for the first event of a new window.
    func add(_ event: Event) -> Bool {
        waiting.withLock {
            $0.append(event)
            return $0.count == 1
        }
    }

    func deliver(then next: LiveUpdate? = nil) {
        waiting.withLock {
            if !$0.isEmpty {
                continuation.yield(.events($0))
                $0 = []
            }
            if let next {
                continuation.yield(next)
            }
        }
    }
}
