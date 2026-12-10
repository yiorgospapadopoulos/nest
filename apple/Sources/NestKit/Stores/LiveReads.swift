/// Which items of a store were read since the daemon's events began to keep them current, so
/// showing one again, as on a project tab switch, asks the daemon for nothing. Two views
/// asking for the same item at once share one read.
@MainActor
final class LiveReads {
    private struct Read {
        let task: Task<Void, any Error>
        let token: Int
    }

    private var live = false
    private var current: Set<String> = []
    private var underWay: [String: Read] = [:]
    private var lastToken = 0

    /// The events come (`live`) or stopped. Either way changes may have been missed, so every
    /// item counts as not read.
    func follow(_ live: Bool) {
        self.live = live
        forgetAll()
    }

    /// Every item is read again when next asked for, also one being read now.
    func forgetAll() {
        current = []
        underWay = [:]
    }

    func forget(_ id: String) {
        current.remove(id)
        underWay[id] = nil
    }

    /// Reads the item unless it is current. A read that fails is tried again next time; one
    /// begun goes on when the view that asked for it leaves.
    func once(_ id: String, _ read: @escaping @MainActor () async throws -> Void) async throws {
        guard !current.contains(id) else { return }
        if let read = underWay[id] {
            return try await read.task.value
        }
        lastToken += 1
        let token = lastToken
        let task = Task {
            defer {
                if underWay[id]?.token == token {
                    underWay[id] = nil
                }
            }
            try await read()
            if live, underWay[id]?.token == token {
                current.insert(id)
            }
        }
        underWay[id] = Read(task: task, token: token)
        try await task.value
    }
}
