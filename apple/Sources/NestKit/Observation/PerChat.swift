import Observation

/// A value for each chat, each observed on its own: a change to one chat's wakes only what
/// reads that chat, where a dictionary would wake everything that reads any. Setting an
/// equal value wakes nothing.
@MainActor @Observable
final class PerChat<Value: Equatable> {
    /// Every chat's value, for what shows them all; any change wakes it.
    private(set) var all: [String: Value] = [:]
    /// Each value again, watched alone. Kept after a chat goes, as a view may still be
    /// watching for it to come back.
    @ObservationIgnored private var cells: [String: PerChatCell<Value>] = [:]

    subscript(id: String) -> Value? {
        get { cell(id).value }
        set {
            let cell = cell(id)
            guard cell.value != newValue else { return }
            cell.value = newValue
            all[id] = newValue
        }
    }

    func replace(with values: [String: Value]) {
        for id in all.keys where values[id] == nil {
            self[id] = nil
        }
        for (id, value) in values {
            self[id] = value
        }
    }

    private func cell(_ id: String) -> PerChatCell<Value> {
        if let cell = cells[id] {
            return cell
        }
        let cell = PerChatCell<Value>()
        cells[id] = cell
        return cell
    }
}

@MainActor @Observable
final class PerChatCell<Value: Equatable> {
    var value: Value?
}
