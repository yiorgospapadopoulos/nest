/// How much of a long list of rows is shown: a first batch, then one more each time its end
/// comes near. It belongs to one list at a time, so another list starts at its first batch.
public struct RowBatch: Sendable, Equatable {
    public static let size = 40

    private var list: String?
    private var limit = RowBatch.size

    public init() {}

    /// The rows of `list` shown so far, from its start.
    public func shown<Row>(of rows: [Row], in list: String) -> ArraySlice<Row> {
        rows.prefix(self.list == list ? limit : Self.size)
    }

    /// Shows one more batch of `list`.
    public mutating func grow(in list: String) {
        if self.list != list {
            self = RowBatch()
            self.list = list
        }
        limit += Self.size
    }

    /// Back to the first batch.
    public mutating func reset() {
        self = RowBatch()
    }
}
