import CoreGraphics
import Foundation

/// `row` places its two children side by side, `column` stacks them.
public enum SplitDirection: String, Sendable, Hashable {
    case row
    case column
}

/// Where a chat dropped on a pane goes.
public enum DropSide: Sendable, Hashable {
    case left, right, top, bottom
}

/// The workspace's pane grid size: how many columns and rows opening panes builds up to.
public enum PaneGrid: String, Sendable, Hashable, CaseIterable {
    case twoByTwo = "2x2"
    case threeByThree = "3x3"

    public var columns: Int {
        switch self {
        case .twoByTwo: 2
        case .threeByThree: 3
        }
    }

    public var rows: Int {
        switch self {
        case .twoByTwo: 2
        case .threeByThree: 3
        }
    }

    public var maximumPanes: Int { columns * rows }

    public var label: String {
        switch self {
        case .twoByTwo: "2×2"
        case .threeByThree: "3×3"
        }
    }
}

/// The workspace's split tree: leaves are chat ids, splits divide their space by `ratio`
/// (the first child's share).
public indirect enum LayoutNode: Sendable, Hashable {
    case leaf(String)
    case split(
        id: Int, direction: SplitDirection, ratio: Double, first: LayoutNode, second: LayoutNode)

    /// Chat ids in reading order.
    public var leaves: [String] {
        switch self {
        case .leaf(let id): [id]
        case .split(_, _, _, let first, let second): first.leaves + second.leaves
        }
    }

    /// How many side-by-side columns this subtree spans at its widest.
    var columnCount: Int {
        switch self {
        case .leaf: 1
        case .split(_, .row, _, let first, let second): first.columnCount + second.columnCount
        case .split(_, .column, _, let first, let second):
            max(first.columnCount, second.columnCount)
        }
    }

    /// How many stacked rows this subtree spans at its tallest.
    var rowCount: Int {
        switch self {
        case .leaf: 1
        case .split(_, .column, _, let first, let second): first.rowCount + second.rowCount
        case .split(_, .row, _, let first, let second): max(first.rowCount, second.rowCount)
        }
    }

    /// Whether this subtree contains `target`.
    func containsLeaf(_ target: String) -> Bool {
        switch self {
        case .leaf(let id): id == target
        case .split(_, _, _, let first, let second):
            first.containsLeaf(target) || second.containsLeaf(target)
        }
    }

    /// Whether this subtree has no horizontal (`.row`) splits inside it.
    var isColumnStack: Bool {
        switch self {
        case .leaf: true
        case .split(_, .row, _, _, _): false
        case .split(_, .column, _, let first, let second):
            first.isColumnStack && second.isColumnStack
        }
    }

    /// The number of stacked rows in the column stack containing `target`.
    func columnStackRows(containing target: String) -> Int? {
        guard containsLeaf(target) else { return nil }
        if isColumnStack {
            return rowCount
        }
        guard case .split(_, _, _, let first, let second) = self else { return nil }
        return first.columnStackRows(containing: target)
            ?? second.columnStackRows(containing: target)
    }

    /// Appends `pane` at the bottom of the column stack containing `target`, giving each
    /// row in that stack an equal share of its height.
    func appendingToColumnStack(containing target: String, pane: String, splitID: Int) -> LayoutNode
    {
        guard containsLeaf(target) else { return self }
        if isColumnStack {
            let rows = rowCount
            return .split(
                id: splitID, direction: .column, ratio: Double(rows) / Double(rows + 1),
                first: self, second: .leaf(pane))
        }
        guard case .split(let id, let direction, let ratio, let first, let second) = self else {
            return self
        }
        return .split(
            id: id, direction: direction, ratio: ratio,
            first: first.appendingToColumnStack(containing: target, pane: pane, splitID: splitID),
            second: second.appendingToColumnStack(containing: target, pane: pane, splitID: splitID))
    }

    func removing(_ chat: String) -> LayoutNode? {
        switch self {
        case .leaf(let id):
            return id == chat ? nil : self
        case .split(let id, let direction, let ratio, let first, let second):
            guard let newFirst = first.removing(chat) else { return second.removing(chat) }
            guard let newSecond = second.removing(chat) else { return newFirst }
            return .split(
                id: id, direction: direction, ratio: ratio, first: newFirst, second: newSecond)
        }
    }

    /// Replaces every leaf through `transform`.
    func mapLeaves(_ transform: (String) -> String) -> LayoutNode {
        switch self {
        case .leaf(let id):
            return .leaf(transform(id))
        case .split(let id, let direction, let ratio, let first, let second):
            return .split(
                id: id, direction: direction, ratio: ratio, first: first.mapLeaves(transform),
                second: second.mapLeaves(transform))
        }
    }

    /// Replaces the leaf `target` with `node`.
    func replacingLeaf(_ target: String, with node: LayoutNode) -> LayoutNode {
        switch self {
        case .leaf(let id):
            return id == target ? node : self
        case .split(let id, let direction, let ratio, let first, let second):
            return .split(
                id: id, direction: direction, ratio: ratio,
                first: first.replacingLeaf(target, with: node),
                second: second.replacingLeaf(target, with: node))
        }
    }

    func settingRatio(_ newRatio: Double, of split: Int) -> LayoutNode {
        switch self {
        case .leaf:
            return self
        case .split(let id, let direction, let ratio, let first, let second):
            return .split(
                id: id, direction: direction, ratio: id == split ? newRatio : ratio,
                first: first.settingRatio(newRatio, of: split),
                second: second.settingRatio(newRatio, of: split))
        }
    }

    /// The smallest extent this node can take along the width or the height.
    func minimumExtent(horizontal: Bool) -> Double {
        switch self {
        case .leaf:
            return horizontal ? WorkspaceLayout.minimumPaneWidth : WorkspaceLayout.minimumPaneHeight
        case .split(_, let direction, _, let first, let second):
            let a = first.minimumExtent(horizontal: horizontal)
            let b = second.minimumExtent(horizontal: horizontal)
            return (direction == .row) == horizontal ? a + b + WorkspaceLayout.gutter : max(a, b)
        }
    }

    /// Leaf frames and split frames within `rect`.
    func frames(in rect: CGRect, leaves: inout [(String, CGRect)], splits: inout [Int: CGRect]) {
        switch self {
        case .leaf(let id):
            leaves.append((id, rect))
        case .split(let id, let direction, let ratio, let first, let second):
            splits[id] = rect
            let parts = Self.divide(rect, direction, ratio)
            first.frames(in: parts.first, leaves: &leaves, splits: &splits)
            second.frames(in: parts.second, leaves: &leaves, splits: &splits)
        }
    }

    /// The gutters of this node's splits within `rect`, outer splits first.
    func gutters(in rect: CGRect) -> [GutterFrame] {
        guard case .split(let id, let direction, let ratio, let first, let second) = self else {
            return []
        }
        let parts = Self.divide(rect, direction, ratio)
        let gutter = parts.gutter
        let span = direction == .row ? rect.width - gutter.width : rect.height - gutter.height
        return [
            GutterFrame(split: id, direction: direction, ratio: ratio, frame: gutter, span: span)
        ] + first.gutters(in: parts.first) + second.gutters(in: parts.second)
    }

    /// A split's two child rects and the gutter between them.
    static func divide(_ rect: CGRect, _ direction: SplitDirection, _ ratio: Double) -> (
        first: CGRect, gutter: CGRect, second: CGRect
    ) {
        let size = WorkspaceLayout.gutter
        if direction == .row {
            let width = (rect.width - size) * ratio
            return (
                CGRect(x: rect.minX, y: rect.minY, width: width, height: rect.height),
                CGRect(x: rect.minX + width, y: rect.minY, width: size, height: rect.height),
                CGRect(
                    x: rect.minX + width + size, y: rect.minY, width: rect.width - width - size,
                    height: rect.height)
            )
        }
        let height = (rect.height - size) * ratio
        return (
            CGRect(x: rect.minX, y: rect.minY, width: rect.width, height: height),
            CGRect(x: rect.minX, y: rect.minY + height, width: rect.width, height: size),
            CGRect(
                x: rect.minX, y: rect.minY + height + size, width: rect.width,
                height: rect.height - height - size)
        )
    }

    func split(_ id: Int) -> (direction: SplitDirection, first: LayoutNode, second: LayoutNode)? {
        guard case .split(let splitID, let direction, _, let first, let second) = self else {
            return nil
        }
        if splitID == id {
            return (direction, first, second)
        }
        return first.split(id) ?? second.split(id)
    }
}

/// The divider between a split's two children, where dragging resizes them.
public struct GutterFrame: Sendable, Hashable {
    public let split: Int
    public let direction: SplitDirection
    public let ratio: Double
    /// The divider line itself.
    public let frame: CGRect
    /// The split's length along its direction without the gutter; a drag of this many
    /// points moves the ratio by 1.
    public let span: Double

    /// Where the pointer grabs the divider: `WorkspaceLayout.gutterGrabWidth` across,
    /// centred on the line and reaching over the edges of the panes on both sides.
    public var grabArea: CGRect {
        let reach = (WorkspaceLayout.gutterGrabWidth - WorkspaceLayout.gutter) / 2
        return direction == .row
            ? frame.insetBy(dx: -reach, dy: 0) : frame.insetBy(dx: 0, dy: -reach)
    }
}

/// Where a chat's pane sits in the workspace.
public struct PanePlacement: Sendable, Hashable {
    public let chat: String
    public let frame: CGRect
}

/// How a chat's (or pixie's) sidebar row shows its pane (B93).
public enum PaneRowState: Sendable, Hashable {
    /// In the focused pane, or the only chat open.
    case focused
    /// Open in another pane.
    case open
    case closed
}

/// What opening a chat did.
public enum OpenOutcome: Sendable, Equatable {
    /// It was open already and is now focused.
    case focused
    case added
    /// The workspace was full; the named chat's pane now shows it.
    case replaced(String)
}

/// One project's split workspace of up to `grid.maximumPanes` chats (4 in 2×2, 9 in 3×3).
public struct WorkspaceLayout: Sendable, Hashable {
    public static let maximumPanes = PaneGrid.twoByTwo.maximumPanes
    public static let minimumPaneWidth = 280.0
    public static let minimumPaneHeight = 180.0
    /// The divider between two panes (B93: panes sit edge to edge).
    public static let gutter = 1.0
    /// How wide the divider is to grab for resizing.
    public static let gutterGrabWidth = 10.0
    /// A new chat goes beside a pane when both halves keep at least this width.
    public static let minimumSideBySideWidth = 360.0

    public private(set) var root: LayoutNode?
    /// The chat shown alone, if any.
    public private(set) var maximized: String?
    public private(set) var focused: String?
    private var nextSplitID = 1

    public init() {}

    public var leaves: [String] { root?.leaves ?? [] }

    public func contains(_ chat: String) -> Bool {
        leaves.contains(chat)
    }

    /// Pane placements in reading order, keyed by chat so views keep their identity.
    public func placements(in size: CGSize) -> [PanePlacement] {
        paneFrames(in: size).map { PanePlacement(chat: $0.chat, frame: $0.frame) }
    }

    /// The gutters of every split for a workspace of `size`, outer splits first.
    public func gutterFrames(in size: CGSize) -> [GutterFrame] {
        root?.gutters(in: CGRect(origin: .zero, size: size)) ?? []
    }

    /// Pane frames in reading order for a workspace of `size`.
    public func paneFrames(in size: CGSize) -> [(chat: String, frame: CGRect)] {
        var leaves: [(String, CGRect)] = []
        var splits: [Int: CGRect] = [:]
        root?.frames(in: CGRect(origin: .zero, size: size), leaves: &leaves, splits: &splits)
        return leaves.map { (chat: $0.0, frame: $0.1) }
    }

    /// The pane under a point of a workspace of `size`: the maximized one anywhere in it,
    /// else the pane whose frame holds the point; none in a gutter or outside.
    public func pane(at point: CGPoint, in size: CGSize) -> String? {
        guard CGRect(origin: .zero, size: size).contains(point) else { return nil }
        if let maximized {
            return maximized
        }
        return paneFrames(in: size).first { $0.frame.contains(point) }?.chat
    }

    /// Opens a chat by click: focus it if open; otherwise build a balanced grid up to
    /// `grid` (2×2 by default: 1 → 2 side-by-side → 2×2; 3×3: 1 → 2×1 → 2×2 → 3×2 → 3×3).
    /// When the grid is full, the last pane in reading order shows it instead.
    @discardableResult
    public mutating func open(
        _ chat: String, in size: CGSize, grid: PaneGrid = .twoByTwo
    ) -> OpenOutcome {
        if contains(chat) {
            focused = chat
            if maximized != nil {
                maximized = chat
            }
            return .focused
        }
        defer {
            maximized = nil
            focused = chat
        }
        let open = leaves
        if open.count >= grid.maximumPanes {
            let last = open[open.count - 1]
            root = root?.replacingLeaf(last, with: .leaf(chat))
            return .replaced(last)
        }
        guard let root else {
            self.root = .leaf(chat)
            return .added
        }
        if let maximized {
            insert(chat, at: maximized, side: .right)
            return .added
        }
        if open.count == 1 {
            let halfWidth = (size.width - Self.gutter) / 2
            let side: DropSide = halfWidth >= Self.minimumSideBySideWidth ? .right : .bottom
            insert(chat, at: open[0], side: side)
            return .added
        }
        let frames = paneFrames(in: size)
        let target = frames.reduce(frames[0]) { best, candidate in
            let bestArea = best.frame.width * best.frame.height
            let area = candidate.frame.width * candidate.frame.height
            return area > bestArea * 1.01 ? candidate : best
        }
        let cols = root.columnCount
        let rows = root.rowCount
        let targetColRows = root.columnStackRows(containing: target.chat) ?? 1

        // A new column only when every column keeps the minimum width (B177.8.5).
        let columnsFit = { (columns: Double) in
            (size.width - Self.gutter * (columns - 1)) / columns >= Self.minimumPaneWidth
        }
        let halves = (target.frame.width - Self.gutter) / 2 >= Self.minimumPaneWidth

        if cols > 1 && target.frame.width > (size.width / Double(cols)) * 1.25 && halves {
            insert(chat, at: target.chat, side: .right)
        } else if targetColRows < rows {
            appendRow(inColumnOf: target.chat, pane: chat)
        } else if cols >= 2 && rows == 1 && targetColRows < grid.rows {
            appendRow(inColumnOf: target.chat, pane: chat)
        } else if cols < grid.columns && columnsFit(Double(cols + 1)) {
            appendColumn(pane: chat, existingColumns: cols)
        } else if targetColRows < grid.rows {
            appendRow(inColumnOf: target.chat, pane: chat)
        } else if cols < grid.columns {
            // Too narrow for another column and every row is used: the last pane shows it.
            let last = open[open.count - 1]
            self.root = root.replacingLeaf(last, with: .leaf(chat))
            return .replaced(last)
        } else {
            insert(chat, at: target.chat, side: .bottom)
        }
        return .added
    }

    /// Adds a pane next to `target` without taking the focus (B108): to its right when both
    /// halves stay wide enough to read and the grid has room for another column, else below it.
    /// When the grid is full, the last pane in reading order other than `target` shows it instead.
    /// Without `target` open it opens as a click would.
    public mutating func place(
        _ pane: String, beside target: String, in size: CGSize, grid: PaneGrid = .twoByTwo
    ) {
        guard !contains(pane) else { return }
        guard contains(target) else {
            open(pane, in: size, grid: grid)
            return
        }
        if leaves.count >= grid.maximumPanes {
            replace(leaves.last { $0 != target }!, with: pane)
            // The replaced pane had the focus: it goes to the chat, not the new pane.
            if focused == pane {
                focused = target
            }
            return
        }
        let frame = paneFrames(in: size).first { $0.chat == target }!.frame
        let cols = root?.columnCount ?? 1
        let wide =
            maximized != nil
            || (cols < grid.columns
                && (frame.width - Self.gutter) / 2 >= Self.minimumSideBySideWidth)
        insert(pane, at: target, side: wide ? .right : .bottom)
    }

    /// Drops a chat onto a pane: splits the target on `side`. A chat that is not open yet
    /// replaces the target when the grid is full. Dropping into an empty workspace opens it.
    @discardableResult
    public mutating func drop(
        _ chat: String, onto target: String?, side: DropSide, grid: PaneGrid = .twoByTwo
    ) -> OpenOutcome? {
        guard root != nil else {
            root = .leaf(chat)
            focused = chat
            return .added
        }
        guard let target, chat != target, contains(target) else { return nil }
        defer { focus(chat) }
        if !contains(chat) && leaves.count >= grid.maximumPanes {
            replace(target, with: chat)
            return .replaced(target)
        }
        root = root?.removing(chat)
        insert(chat, at: target, side: side)
        return .added
    }

    /// Swaps two open chats' panes.
    public mutating func swap(_ a: String, _ b: String) {
        guard contains(a), contains(b) else { return }
        root = root?.mapLeaves { $0 == a ? b : $0 == b ? a : $0 }
    }

    /// Shows `chat` in `target`'s pane; an open chat swaps places instead.
    public mutating func replace(_ target: String, with chat: String) {
        guard contains(target) else { return }
        if contains(chat) {
            swap(target, chat)
            return
        }
        root = root?.replacingLeaf(target, with: .leaf(chat))
        if focused == target {
            focused = chat
        }
        if maximized == target {
            maximized = nil
        }
    }

    /// Closes a pane; its sibling takes the space.
    public mutating func remove(_ chat: String) {
        guard contains(chat) else { return }
        root = root?.removing(chat)
        if maximized == chat {
            maximized = nil
        }
        if focused == chat {
            focused = leaves.first
        }
    }

    /// Whether a pane draws dimmed (B93): with two or more panes on screen, every pane
    /// but the focused one. A maximized pane shows alone, so nothing is dimmed then.
    public func isDimmed(_ pane: String) -> Bool {
        maximized == nil && leaves.count > 1 && contains(pane) && focused != pane
    }

    /// How the sidebar row of a chat or pixie shows its pane: focused when its pane has the
    /// focus or it is the only chat open (beside terminal or browser panes), open when
    /// another pane has it, else closed. Tool panes have no row and read as closed.
    public func rowState(of chat: String) -> PaneRowState {
        guard PaneKind(paneID: chat) == .chat, contains(chat) else { return .closed }
        let chats = leaves.filter { PaneKind(paneID: $0) == .chat }
        return focused == chat || chats == [chat] ? .focused : .open
    }

    public mutating func focus(_ chat: String) {
        if contains(chat) {
            focused = chat
        }
    }

    /// The pane `offset` places from the focused one in reading order, wrapping around:
    /// Next pane and Previous pane. With none focused, the first or the last.
    public func neighbour(by offset: Int) -> String? {
        let panes = leaves
        guard !panes.isEmpty else { return nil }
        let start = focused.flatMap(panes.firstIndex(of:)) ?? (offset > 0 ? panes.count - 1 : 0)
        let index = (start + offset) % panes.count
        return panes[index < 0 ? index + panes.count : index]
    }

    /// Maximizes the chat, or restores the split view when it is the maximized one.
    public mutating func toggleMaximize(_ chat: String) {
        guard contains(chat) else { return }
        maximized = maximized == chat ? nil : chat
        focused = chat
    }

    public mutating func restore() {
        maximized = nil
    }

    /// Sets a split's ratio, kept within what its panes' minimum sizes allow in `size`.
    public mutating func resize(split id: Int, ratio: Double, in size: CGSize) {
        var leaves: [(String, CGRect)] = []
        var splits: [Int: CGRect] = [:]
        root?.frames(in: CGRect(origin: .zero, size: size), leaves: &leaves, splits: &splits)
        guard let rect = splits[id], let split = root?.split(id) else { return }
        let horizontal = split.direction == .row
        let total = (horizontal ? rect.width : rect.height) - Self.gutter
        let lower = split.first.minimumExtent(horizontal: horizontal) / total
        let upper = 1 - split.second.minimumExtent(horizontal: horizontal) / total
        // Too small for both minimums: share the space in proportion to them.
        let clamped = lower > upper ? lower / (lower + 1 - upper) : min(max(ratio, lower), upper)
        root = root?.settingRatio(clamped, of: id)
    }

    private mutating func takeSplitID() -> Int {
        let id = nextSplitID
        nextSplitID += 1
        return id
    }

    private mutating func appendColumn(pane: String, existingColumns: Int) {
        guard let current = root else { return }
        let id = takeSplitID()
        root = .split(
            id: id, direction: .row,
            ratio: Double(existingColumns) / Double(existingColumns + 1),
            first: current, second: .leaf(pane))
    }

    private mutating func appendRow(inColumnOf target: String, pane: String) {
        let id = takeSplitID()
        root = root?.appendingToColumnStack(containing: target, pane: pane, splitID: id)
    }

    private mutating func insert(_ chat: String, at target: String, side: DropSide) {
        let id = takeSplitID()
        let direction: SplitDirection = side == .left || side == .right ? .row : .column
        let first = side == .left || side == .top
        root = root?.replacingLeaf(
            target,
            with: .split(
                id: id, direction: direction, ratio: 0.5,
                first: first ? .leaf(chat) : .leaf(target),
                second: first ? .leaf(target) : .leaf(chat)))
    }
}
