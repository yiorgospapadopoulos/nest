import CoreGraphics
import Testing

@testable import NestKit

private let wide = CGSize(width: 1000, height: 600)

private func row(_ id: Int, _ first: LayoutNode, _ second: LayoutNode, ratio: Double = 0.5)
    -> LayoutNode
{
    .split(id: id, direction: .row, ratio: ratio, first: first, second: second)
}

private func column(_ id: Int, _ first: LayoutNode, _ second: LayoutNode, ratio: Double = 0.5)
    -> LayoutNode
{
    .split(id: id, direction: .column, ratio: ratio, first: first, second: second)
}

private func leaf(_ id: String) -> LayoutNode { .leaf(id) }

/// a | b, with a split into a over c, and b into b over d.
private func fourPanes() -> WorkspaceLayout {
    var layout = WorkspaceLayout()
    for chat in ["a", "b", "c", "d"] {
        layout.open(chat, in: wide)
    }
    return layout
}

@Suite struct WorkspaceOpenTests {
    @Test func theFirstChatFillsTheWorkspace() {
        var layout = WorkspaceLayout()
        #expect(layout.open("a", in: wide) == .added)
        #expect(layout.root == leaf("a"))
        #expect(layout.focused == "a")
        #expect(layout.leaves == ["a"])
    }

    @Test func eachNewChatSplitsTheLargestPaneBesideItWhenTwoColumnsFit() {
        var layout = WorkspaceLayout()
        layout.open("a", in: wide)
        layout.open("b", in: wide)
        #expect(layout.root == row(1, leaf("a"), leaf("b")))

        // Equal panes: the first in reading order is split, and it is tall, so below.
        layout.open("c", in: wide)
        #expect(layout.root == row(1, column(2, leaf("a"), leaf("c")), leaf("b")))

        // b is now the largest pane.
        layout.open("d", in: wide)
        #expect(
            layout.root == row(1, column(2, leaf("a"), leaf("c")), column(3, leaf("b"), leaf("d"))))
        #expect(layout.leaves == ["a", "c", "b", "d"])
        #expect(layout.focused == "d")
    }

    /// Regression: a MacBook window with both side panels open leaves a nearly square
    /// middle, which used to stack the second chat although two columns fit easily.
    @Test func aNearlySquareWorkspacePutsTheSecondChatBesideTheFirst() {
        var layout = WorkspaceLayout()
        layout.open("a", in: CGSize(width: 860, height: 820))
        layout.open("b", in: CGSize(width: 860, height: 820))
        #expect(layout.root == row(1, leaf("a"), leaf("b")))
    }

    @Test func aPaneTooNarrowForTwoColumnsIsSplitBelow() {
        var layout = WorkspaceLayout()
        // Half a point short of two readable columns and the divider.
        let size = CGSize(
            width: 2 * WorkspaceLayout.minimumSideBySideWidth + WorkspaceLayout.gutter - 0.5,
            height: 300)
        layout.open("a", in: size)
        layout.open("b", in: size)
        #expect(layout.root == column(1, leaf("a"), leaf("b")))
    }

    @Test func aTallWorkspaceStacksTheSecondChat() {
        var layout = WorkspaceLayout()
        layout.open("a", in: CGSize(width: 600, height: 900))
        layout.open("b", in: CGSize(width: 600, height: 900))
        #expect(layout.root == column(1, leaf("a"), leaf("b")))
    }

    @Test func aFifthChatReplacesTheBottomRightPaneOnly() {
        var layout = fourPanes()

        #expect(layout.open("e", in: wide) == .replaced("d"))

        #expect(
            layout.root == row(1, column(2, leaf("a"), leaf("c")), column(3, leaf("b"), leaf("e"))))
        #expect(layout.focused == "e")
        let bottomRight = layout.paneFrames(in: wide).max { a, b in
            (a.frame.maxY, a.frame.maxX) < (b.frame.maxY, b.frame.maxX)
        }
        #expect(bottomRight?.chat == "e")

        #expect(layout.open("f", in: wide) == .replaced("e"))
        #expect(layout.leaves == ["a", "c", "b", "f"])
    }

    @Test func aFullWorkspaceReplacesEvenWhenMaximized() {
        var layout = fourPanes()
        layout.toggleMaximize("a")
        #expect(layout.open("e", in: wide) == .replaced("d"))
        #expect(layout.maximized == nil)
    }

    @Test func openingAnOpenChatFocusesIt() {
        var layout = fourPanes()
        let before = layout.root
        #expect(layout.open("a", in: wide) == .focused)
        #expect(layout.root == before)
        #expect(layout.focused == "a")
    }

    @Test func openingAnOpenChatWhileMaximizedShowsItMaximized() {
        var layout = fourPanes()
        layout.toggleMaximize("a")
        #expect(layout.open("c", in: wide) == .focused)
        #expect(layout.maximized == "c")
    }

    @Test func openingANewChatWhileMaximizedSplitsTheMaximizedPane() {
        var layout = WorkspaceLayout()
        layout.open("a", in: CGSize(width: 600, height: 900))
        layout.open("b", in: CGSize(width: 600, height: 900))
        layout.toggleMaximize("b")

        layout.open("c", in: CGSize(width: 600, height: 900))

        #expect(layout.root == column(1, leaf("a"), row(2, leaf("b"), leaf("c"))))
        #expect(layout.maximized == nil)
        #expect(layout.focused == "c")
    }
}

@Suite struct WorkspaceDragTests {
    @Test(arguments: [
        (DropSide.left, row(1, leaf("b"), leaf("a"))),
        (DropSide.right, row(1, leaf("a"), leaf("b"))),
        (DropSide.top, column(1, leaf("b"), leaf("a"))),
        (DropSide.bottom, column(1, leaf("a"), leaf("b"))),
    ])
    func droppingOnASideSplitsTheTarget(side: DropSide, expected: LayoutNode) {
        var layout = WorkspaceLayout()
        layout.open("a", in: wide)
        #expect(layout.drop("b", onto: "a", side: side) == .added)
        #expect(layout.root == expected)
        #expect(layout.focused == "b")
    }

    @Test func droppingAnOpenChatMovesIt() {
        var layout = WorkspaceLayout()
        layout.open("a", in: wide)
        layout.open("b", in: wide)
        layout.open("c", in: wide)

        layout.drop("b", onto: "c", side: .right)

        #expect(layout.root == column(2, leaf("a"), row(3, leaf("c"), leaf("b"))))
    }

    @Test func droppingIntoAnEmptyWorkspaceOpensTheChat() {
        var layout = WorkspaceLayout()
        #expect(layout.drop("a", onto: nil, side: .left) == .added)
        #expect(layout.root == leaf("a"))
        #expect(layout.focused == "a")
    }

    @Test func droppingANewChatOnAFullWorkspaceReplacesTheTarget() {
        var layout = fourPanes()
        #expect(layout.drop("e", onto: "c", side: .left) == .replaced("c"))
        #expect(layout.leaves == ["a", "e", "b", "d"])
        #expect(layout.focused == "e")
    }

    @Test func droppingAnOpenChatOnAFullWorkspaceStillSplits() {
        var layout = fourPanes()
        #expect(layout.drop("d", onto: "a", side: .top) == .added)
        #expect(layout.leaves == ["d", "a", "c", "b"])
    }

    @Test func meaninglessDropsChangeNothing() {
        var layout = fourPanes()
        let before = layout
        #expect(layout.drop("a", onto: "a", side: .left) == nil)
        #expect(layout.drop("e", onto: "zzz", side: .left) == nil)
        #expect(layout.drop("e", onto: nil, side: .left) == nil)
        #expect(layout == before)
    }

    @Test func swapExchangesPanes() {
        var layout = fourPanes()
        layout.swap("a", "d")
        #expect(layout.leaves == ["d", "c", "b", "a"])
        layout.swap("a", "zzz")
        #expect(layout.leaves == ["d", "c", "b", "a"])
    }

    @Test func replaceShowsAnotherChatInAPane() {
        var layout = fourPanes()
        layout.focus("c")
        layout.toggleMaximize("c")

        layout.replace("c", with: "e")

        #expect(layout.leaves == ["a", "e", "b", "d"])
        #expect(layout.focused == "e")
        #expect(layout.maximized == nil)
    }

    @Test func replaceKeepsFocusAndMaximizedElsewhere() {
        var layout = fourPanes()
        layout.toggleMaximize("a")
        layout.replace("c", with: "e")
        #expect(layout.focused == "a")
        #expect(layout.maximized == "a")
    }

    @Test func replaceWithAnOpenChatSwaps() {
        var layout = fourPanes()
        layout.replace("a", with: "b")
        #expect(layout.leaves == ["b", "c", "a", "d"])
        layout.replace("zzz", with: "e")
        #expect(layout.leaves == ["b", "c", "a", "d"])
    }
}

@Suite struct WorkspaceCloseAndResizeTests {
    @Test func removingAPaneCollapsesItsSplit() {
        var layout = fourPanes()
        layout.remove("c")
        #expect(layout.root == row(1, leaf("a"), column(3, leaf("b"), leaf("d"))))
        layout.remove("b")
        #expect(layout.root == row(1, leaf("a"), leaf("d")))
        layout.remove("zzz")
        #expect(layout.leaves == ["a", "d"])
    }

    @Test func removingTheFocusedOrMaximizedPaneMovesOn() {
        var layout = fourPanes()
        layout.toggleMaximize("d")
        layout.remove("d")
        #expect(layout.maximized == nil)
        #expect(layout.focused == "a")
        layout.toggleMaximize("b")
        layout.focus("c")
        layout.remove("a")
        #expect(layout.focused == "c")
        #expect(layout.maximized == "b")
    }

    @Test func removingTheLastPaneEmptiesTheWorkspace() {
        var layout = WorkspaceLayout()
        layout.open("a", in: wide)
        layout.remove("a")
        #expect(layout.root == nil)
        #expect(layout.focused == nil)
        #expect(layout.leaves.isEmpty)
    }

    @Test func maximizeTogglesAndRestores() {
        var layout = fourPanes()
        layout.toggleMaximize("b")
        #expect(layout.maximized == "b")
        #expect(layout.focused == "b")
        layout.toggleMaximize("b")
        #expect(layout.maximized == nil)
        layout.toggleMaximize("c")
        layout.restore()
        #expect(layout.maximized == nil)
        layout.toggleMaximize("zzz")
        layout.focus("zzz")
        #expect(layout.maximized == nil)
        #expect(layout.focused == "c")
    }

    @Test func paneFramesLeaveAGutterBetweenPanes() {
        let frames = fourPanes().paneFrames(in: wide)
        #expect(frames.map(\.chat) == ["a", "c", "b", "d"])
        #expect(frames[0].frame == CGRect(x: 0, y: 0, width: 499.5, height: 299.5))
        #expect(frames[1].frame == CGRect(x: 0, y: 300.5, width: 499.5, height: 299.5))
        #expect(frames[2].frame == CGRect(x: 500.5, y: 0, width: 499.5, height: 299.5))
        #expect(frames[3].frame == CGRect(x: 500.5, y: 300.5, width: 499.5, height: 299.5))
        #expect(WorkspaceLayout().paneFrames(in: wide).isEmpty)
    }

    @Test func placementsAndGuttersFollowTheTree() {
        var layout = fourPanes()
        layout.resize(split: 1, ratio: 0.6, in: wide)
        #expect(layout.placements(in: wide).map(\.chat) == ["a", "c", "b", "d"])
        #expect(
            layout.placements(in: wide)[0]
                == PanePlacement(
                    chat: "a", frame: CGRect(x: 0, y: 0, width: 999 * 0.6, height: 299.5)))
        let gutters = layout.gutterFrames(in: wide)
        #expect(gutters.map(\.split) == [1, 2, 3])
        #expect(
            gutters[0]
                == GutterFrame(
                    split: 1, direction: .row, ratio: 0.6,
                    frame: CGRect(x: 999 * 0.6, y: 0, width: 1, height: 600), span: 999))
        #expect(
            gutters[1]
                == GutterFrame(
                    split: 2, direction: .column, ratio: 0.5,
                    frame: CGRect(x: 0, y: 299.5, width: 999 * 0.6, height: 1), span: 599))
        #expect(gutters[2].frame.minX == 999 * 0.6 + 1)
        #expect(WorkspaceLayout().gutterFrames(in: wide).isEmpty)
    }

    @Test func resizeKeepsPanesAboveTheirMinimumSize() throws {
        var layout = fourPanes()

        layout.resize(split: 1, ratio: 0.6, in: wide)
        #expect(
            layout.root
                == row(
                    1, column(2, leaf("a"), leaf("c")), column(3, leaf("b"), leaf("d")), ratio: 0.6)
        )

        layout.resize(split: 1, ratio: 0.05, in: wide)
        #expect(ratio(of: layout.root, split: 1) == 280.0 / 999)
        layout.resize(split: 1, ratio: 0.99, in: wide)
        #expect(ratio(of: layout.root, split: 1) == 1 - 280.0 / 999)

        layout.resize(split: 3, ratio: 0.9, in: wide)
        #expect(ratio(of: layout.root, split: 3) == 1 - 180.0 / 599)
    }

    @Test func nestedSplitsNeedRoomForAllTheirPanes() {
        var layout = WorkspaceLayout()
        layout.open("a", in: wide)
        layout.drop("b", onto: "a", side: .right)
        layout.drop("c", onto: "b", side: .right)
        layout.drop("d", onto: "a", side: .bottom)
        // Split 1 is a | (b | c): its second side needs two pane widths and a gutter.
        layout.resize(split: 1, ratio: 0.9, in: CGSize(width: 1400, height: 600))
        #expect(ratio(of: layout.root, split: 1) == 1 - 561.0 / 1399)
        // Its first side is a over d, which needs only one pane width.
        layout.resize(split: 1, ratio: 0, in: CGSize(width: 1400, height: 600))
        #expect(ratio(of: layout.root, split: 1) == 280.0 / 1399)
    }

    @Test func aTooSmallSplitSharesSpaceByMinimumSizes() {
        var layout = WorkspaceLayout()
        layout.open("a", in: wide)
        layout.open("b", in: wide)
        layout.resize(split: 1, ratio: 0.9, in: CGSize(width: 500, height: 600))
        #expect(abs((ratio(of: layout.root, split: 1) ?? 0) - 0.5) < 1e-9)
    }

    @Test func resizingAnUnknownSplitChangesNothing() {
        var layout = fourPanes()
        let before = layout
        layout.resize(split: 99, ratio: 0.2, in: wide)
        #expect(layout == before)
        var empty = WorkspaceLayout()
        empty.resize(split: 1, ratio: 0.2, in: wide)
        #expect(empty.root == nil)
    }

    private func ratio(of node: LayoutNode?, split id: Int) -> Double? {
        guard case .split(let splitID, _, let ratio, let first, let second) = node else {
            return nil
        }
        return splitID == id
            ? ratio : self.ratio(of: first, split: id) ?? self.ratio(of: second, split: id)
    }
}

/// Which pane a click lands on, so a click anywhere in a pane focuses it (B37).
@Suite struct WorkspacePaneAtTests {
    @Test func aPointFindsThePaneUnderIt() {
        var layout = WorkspaceLayout()
        #expect(layout.pane(at: CGPoint(x: 10, y: 10), in: wide) == nil)
        layout.open("a", in: wide)
        layout.open("b", in: wide)
        #expect(layout.pane(at: CGPoint(x: 10, y: 10), in: wide) == "a")
        #expect(layout.pane(at: CGPoint(x: 990, y: 590), in: wide) == "b")
        // The gutter between them and points outside belong to no pane.
        #expect(layout.pane(at: CGPoint(x: 500, y: 300), in: wide) == nil)
        #expect(layout.pane(at: CGPoint(x: -1, y: 10), in: wide) == nil)
        #expect(layout.pane(at: CGPoint(x: 10, y: 601), in: wide) == nil)
    }

    @Test func aMaximizedPaneTakesEveryPoint() {
        var layout = WorkspaceLayout()
        layout.open("a", in: wide)
        layout.open("b", in: wide)
        layout.toggleMaximize("b")
        #expect(layout.pane(at: CGPoint(x: 10, y: 10), in: wide) == "b")
        #expect(layout.pane(at: CGPoint(x: 500, y: 300), in: wide) == "b")
        #expect(layout.pane(at: CGPoint(x: 1001, y: 300), in: wide) == nil)
    }
}

/// Focus dim (B93): panes sit edge to edge with a 1 point divider between them, and with
/// two or more panes every pane but the focused one is dimmed.
@Suite struct WorkspaceFocusDimTests {
    @Test func panesAreSplitByAOnePointDivider() {
        #expect(WorkspaceLayout.gutter == 1)
        let frames = fourPanes().paneFrames(in: wide)
        #expect(frames[0].frame == CGRect(x: 0, y: 0, width: 499.5, height: 299.5))
        #expect(frames[1].frame == CGRect(x: 0, y: 300.5, width: 499.5, height: 299.5))
        #expect(frames[2].frame == CGRect(x: 500.5, y: 0, width: 499.5, height: 299.5))
        #expect(frames[3].frame.maxX == 1000)
        #expect(frames[3].frame.maxY == 600)
    }

    @Test func theGrabAreaIsWiderThanTheDividerAndCentredOnIt() {
        #expect(WorkspaceLayout.gutterGrabWidth == 10)
        let gutters = fourPanes().gutterFrames(in: wide)
        // A row split's divider is a vertical line: the grab area widens it sideways.
        #expect(gutters[0].frame == CGRect(x: 499.5, y: 0, width: 1, height: 600))
        #expect(gutters[0].grabArea == CGRect(x: 495, y: 0, width: 10, height: 600))
        // A column split's divider is a horizontal line: the grab area grows up and down.
        #expect(gutters[1].frame == CGRect(x: 0, y: 299.5, width: 499.5, height: 1))
        #expect(gutters[1].grabArea == CGRect(x: 0, y: 295, width: 499.5, height: 10))
    }

    @Test func onePaneIsNeverDimmed() {
        var layout = WorkspaceLayout()
        #expect(!layout.isDimmed("a"))
        layout.open("a", in: wide)
        #expect(!layout.isDimmed("a"))
    }

    @Test func withTwoOrMorePanesAllButTheFocusedOneAreDimmed() {
        var layout = fourPanes()
        layout.focus("b")
        #expect(!layout.isDimmed("b"))
        #expect(layout.isDimmed("a"))
        #expect(layout.isDimmed("c"))
        #expect(layout.isDimmed("d"))
        layout.focus("c")
        #expect(layout.isDimmed("b"))
        #expect(!layout.isDimmed("c"))
    }

    @Test func aPaneThatIsNotOpenIsNotDimmed() {
        let layout = fourPanes()
        #expect(!layout.isDimmed("zzz"))
    }

    @Test func nextAndPreviousPaneWrapAroundInReadingOrder() {
        var layout = fourPanes()
        #expect(layout.leaves == ["a", "c", "b", "d"])
        #expect(layout.neighbour(by: 1) == "a")
        #expect(layout.neighbour(by: -1) == "b")
        layout.focus("a")
        #expect(layout.neighbour(by: -1) == "d")
        #expect(layout.neighbour(by: 1) == "c")
        #expect(WorkspaceLayout().neighbour(by: 1) == nil)
    }

    @Test func aMaximizedPaneShowsAloneUndimmed() {
        var layout = fourPanes()
        layout.toggleMaximize("a")
        #expect(!layout.isDimmed("a"))
        #expect(!layout.isDimmed("b"))
        layout.toggleMaximize("a")
        #expect(layout.isDimmed("b"))
    }
}

/// Sidebar rows that fill (B93 stage 2): a row shows whether its chat's pane is focused,
/// open in the workspace but not focused, or closed.
@Suite struct WorkspaceRowStateTests {
    @Test func aChatWithNoPaneIsClosed() {
        #expect(WorkspaceLayout().rowState(of: "a") == .closed)
        #expect(fourPanes().rowState(of: "zzz") == .closed)
    }

    @Test func theOnlyOpenChatIsFocused() {
        var layout = WorkspaceLayout()
        layout.open("a", in: wide)
        #expect(layout.rowState(of: "a") == .focused)
    }

    @Test func theOnlyChatBesideAFocusedToolPaneIsFocused() {
        var layout = WorkspaceLayout()
        layout.open("a", in: wide)
        layout.open("terminal:1", in: wide)
        #expect(layout.focused == "terminal:1")
        #expect(layout.rowState(of: "a") == .focused, "the only open chat")
        #expect(layout.rowState(of: "terminal:1") == .closed, "tool panes have no row")
    }

    @Test func theFocusedPanesChatIsFocusedAndTheOtherOpenOnesAreOpen() {
        var layout = fourPanes()
        layout.focus("c")
        #expect(layout.rowState(of: "c") == .focused)
        #expect(layout.rowState(of: "a") == .open)
        #expect(layout.rowState(of: "b") == .open)
        #expect(layout.rowState(of: "d") == .open)
    }

    @Test func twoChatsBesideAFocusedToolPaneAreBothOpen() {
        var layout = WorkspaceLayout()
        layout.open("a", in: wide)
        layout.open("b", in: wide)
        layout.open("terminal:1", in: wide)
        #expect(layout.rowState(of: "a") == .open)
        #expect(layout.rowState(of: "b") == .open)
    }
}

/// Balanced pane grids (B177.8): 2×2 default never creates 3–4 vertical columns on wide
/// screens, and 3×3 scales smoothly 1 → 2×1 → 2×2 → 3×2 → 3×3 up to 9 panes.
@Suite struct WorkspacePaneGridTests {
    private let ultrawide = CGSize(width: 2400, height: 1200)

    @Test func wideScreenTwoByTwoBuildsTwoByTwoNotFourColumns() {
        var layout = WorkspaceLayout()
        for chat in ["a", "b", "c", "d"] {
            #expect(layout.open(chat, in: ultrawide, grid: .twoByTwo) == .added)
        }
        #expect(
            layout.root
                == row(1, column(2, leaf("a"), leaf("c")), column(3, leaf("b"), leaf("d"))))
        let frames = layout.paneFrames(in: ultrawide)
        #expect(frames.count == 4)
        for (_, frame) in frames {
            #expect(abs(frame.width - 1199.5) < 1e-6)
            #expect(abs(frame.height - 599.5) < 1e-6)
        }
        #expect(layout.open("e", in: ultrawide, grid: .twoByTwo) == .replaced("d"))
    }

    @Test func threeByThreeBuildsBalancedGridUpToNinePanes() {
        var layout = WorkspaceLayout()
        let size = CGSize(width: 1800, height: 1200)

        for chat in ["a", "b", "c", "d", "e", "f"] {
            #expect(layout.open(chat, in: size, grid: .threeByThree) == .added)
        }
        let six = layout.paneFrames(in: size)
        #expect(six.count == 6)
        // 3 columns × 2 rows: every pane is roughly 1/3 width × 1/2 height.
        for (_, frame) in six {
            #expect(abs(frame.width - 600) < 2)
            #expect(abs(frame.height - 600) < 2)
        }

        for chat in ["g", "h", "i"] {
            #expect(layout.open(chat, in: size, grid: .threeByThree) == .added)
        }
        let nine = layout.paneFrames(in: size)
        #expect(nine.count == 9)
        // 3 columns × 3 rows: every pane is roughly 1/3 width × 1/3 height.
        for (_, frame) in nine {
            #expect(abs(frame.width - 600) < 2)
            #expect(abs(frame.height - 400) < 2)
        }

        #expect(layout.open("j", in: size, grid: .threeByThree) == .replaced("i"))
        #expect(layout.leaves.count == 9)
    }

    @Test func dropZoneRespectsThreeByThreeCap() {
        let size = CGSize(width: 400, height: 300)
        let centerRight = CGPoint(x: 320, y: 150)

        let fourInTwoByTwo = DropZone.Target(
            isDraggedChat: false, draggedIsOpen: false, openCount: 4,
            maximumPanes: PaneGrid.twoByTwo.maximumPanes)
        #expect(
            DropZone.zone(at: centerRight, in: size, kind: .chat, target: fourInTwoByTwo)
                == .replace)

        let fourInThreeByThree = DropZone.Target(
            isDraggedChat: false, draggedIsOpen: false, openCount: 4,
            maximumPanes: PaneGrid.threeByThree.maximumPanes)
        #expect(
            DropZone.zone(at: centerRight, in: size, kind: .chat, target: fourInThreeByThree)
                == .split(.right))

        let nineInThreeByThree = DropZone.Target(
            isDraggedChat: false, draggedIsOpen: false, openCount: 9,
            maximumPanes: PaneGrid.threeByThree.maximumPanes)
        #expect(
            DropZone.zone(at: centerRight, in: size, kind: .chat, target: nineInThreeByThree)
                == .replace)
    }

    @Test func threeByThreeResizeRespectsMinimumSizes() {
        var layout = WorkspaceLayout()
        let size = CGSize(width: 1200, height: 900)
        for chat in ["a", "b", "c", "d", "e", "f", "g", "h", "i"] {
            layout.open(chat, in: size, grid: .threeByThree)
        }
        let outerVertical = layout.gutterFrames(in: size).first { $0.direction == .row }!
        layout.resize(split: outerVertical.split, ratio: 0.99, in: size)
        let frames = layout.paneFrames(in: size)
        for (_, frame) in frames {
            #expect(frame.width >= WorkspaceLayout.minimumPaneWidth - 1e-6)
            #expect(frame.height >= WorkspaceLayout.minimumPaneHeight - 1e-6)
        }
    }

    @Test func narrowWindowUsesFewerColumnsThanTheGrid() {
        var layout = WorkspaceLayout()
        // Three columns would be about 266 points wide, under the 280 minimum.
        let size = CGSize(width: 800, height: 1200)
        for chat in ["a", "b", "c", "d", "e", "f"] {
            #expect(layout.open(chat, in: size, grid: .threeByThree) == .added)
        }
        #expect(layout.root?.columnCount == 2)
        for (_, frame) in layout.paneFrames(in: size) {
            #expect(frame.width >= WorkspaceLayout.minimumPaneWidth)
        }
        #expect(layout.open("g", in: size, grid: .threeByThree) == .replaced("f"))
    }

    @Test @MainActor func relaunchReopensPanesInTheChosenGrid() {
        let backing = MemoryStore()
        backing.set("a\nb\nc\nd\ne", forKey: "pixies.panes")
        let app = AppStore(api: FakeAPI(), store: backing) { .threeByThree }
        #expect(app.pixieState.layout.leaves.count == 5)
    }

    @Test @MainActor func settingsStorePersistsPaneGrid() {
        let backing = MemoryStore()
        let first = SettingsStore(store: backing)
        #expect(first.paneGrid == .twoByTwo)
        first.paneGrid = .threeByThree
        let reloaded = SettingsStore(store: backing)
        #expect(reloaded.paneGrid == .threeByThree)
    }
}
