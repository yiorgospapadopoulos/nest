/// The choices of a panel in rows, for its arrow keys (B177.8.12): up and down go from row to
/// row, onto the picked choice of a row with several, and left and right go along a row.
/// Moving chooses nothing.
public struct ChoiceGrid<Choice: Hashable> {
    public enum Direction: Sendable {
        case up, down, left, right
    }

    private let rows: [[Choice]]
    private let picked: Set<Choice>

    public init(rows: [[Choice]], picked: Set<Choice> = []) {
        self.rows = rows.filter { !$0.isEmpty }
        self.picked = picked
    }

    /// Where the arrow leads from `choice`: the first row's when there is none yet, and the
    /// same one at an end.
    public func moving(_ direction: Direction, from choice: Choice?) -> Choice? {
        guard let choice, let row = rows.firstIndex(where: { $0.contains(choice) }) else {
            return rows.first.flatMap(entry)
        }
        let along = rows[row]
        let column = along.firstIndex(of: choice) ?? 0
        switch direction {
        case .left: return along[max(column - 1, 0)]
        case .right: return along[min(column + 1, along.count - 1)]
        case .up: return row == 0 ? choice : entry(rows[row - 1])
        case .down: return row == rows.count - 1 ? choice : entry(rows[row + 1])
        }
    }

    private func entry(_ row: [Choice]) -> Choice? {
        row.first(where: picked.contains) ?? row.first
    }
}
