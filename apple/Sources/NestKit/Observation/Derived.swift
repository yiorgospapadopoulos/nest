import Observation

/// A value worked out from the stores, such as a project tab's status, that wakes its
/// readers only when it comes out different, not each time something it was worked out from
/// changes. It follows a moment after a change, once for all the changes made meanwhile.
@MainActor @Observable
public final class Derived<Value: Equatable> {
    public private(set) var value: Value
    @ObservationIgnored private let compute: @MainActor () -> Value

    public init(_ compute: @escaping @MainActor () -> Value) {
        self.compute = compute
        value = compute()
        update()
    }

    private func update() {
        let new = withObservationTracking(compute) { [weak self] in
            // Called just before the change is made.
            Task { @MainActor in self?.update() }
        }
        if new != value {
            value = new
        }
    }
}
