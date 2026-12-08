// @vitest-environment node
// Ported from NestKitTests/WorkspaceLayoutTests.swift and the drop zone rules: the rules a
// user relies on when opening, dragging, closing and focusing panes.
import { describe, expect, it } from "vitest";
import {
  dropHit,
  dropZone,
  loadPaneGrid,
  MINIMUM_PANE_WIDTH,
  savePaneGrid,
  WorkspaceLayout,
  type DropSide,
  type LayoutNode,
  type Size,
} from "./workspace.ts";

const wide: Size = { width: 1000, height: 600 };

const leaf = (id: string): LayoutNode => ({ leaf: id });
const row = (split: number, first: LayoutNode, second: LayoutNode, ratio = 0.5): LayoutNode => ({
  split,
  direction: "row",
  ratio,
  first,
  second,
});
const column = (split: number, first: LayoutNode, second: LayoutNode): LayoutNode => ({
  split,
  direction: "column",
  ratio: 0.5,
  first,
  second,
});

/** a | b, with a split into a over c, and b into b over d. */
function fourPanes(): WorkspaceLayout {
  const layout = new WorkspaceLayout();
  for (const id of ["a", "b", "c", "d"]) layout.open(id, wide, "2x2");
  return layout;
}

function ratioOf(node: LayoutNode | null, split: number): number | null {
  if (node === null || "leaf" in node) return null;
  if (node.split === split) return node.ratio;
  return ratioOf(node.first, split) ?? ratioOf(node.second, split);
}

describe("opening panes", () => {
  it("splits the largest pane, beside it while two columns fit, else below", () => {
    const layout = new WorkspaceLayout();
    expect(layout.open("a", wide, "2x2")).toBe("added");
    expect(layout.root).toEqual(leaf("a"));
    layout.open("b", wide, "2x2");
    expect(layout.root).toEqual(row(1, leaf("a"), leaf("b")));
    layout.open("c", wide, "2x2");
    expect(layout.root).toEqual(row(1, column(2, leaf("a"), leaf("c")), leaf("b")));
    layout.open("d", wide, "2x2");
    expect(layout.leaves).toEqual(["a", "c", "b", "d"]);
    expect(layout.focused).toBe("d");
  });

  it("stacks the second pane in a tall or narrow workspace", () => {
    const tall = new WorkspaceLayout();
    tall.open("a", { width: 600, height: 900 }, "2x2");
    tall.open("b", { width: 600, height: 900 }, "2x2");
    expect(tall.root).toEqual(column(1, leaf("a"), leaf("b")));
    // A nearly square middle with both side panels open still fits two columns.
    const square = new WorkspaceLayout();
    square.open("a", { width: 860, height: 820 }, "2x2");
    square.open("b", { width: 860, height: 820 }, "2x2");
    expect(square.root).toEqual(row(1, leaf("a"), leaf("b")));
  });

  it("shows a fifth pane in the last pane's place, even when maximized", () => {
    const layout = fourPanes();
    expect(layout.open("e", wide, "2x2")).toEqual({ replaced: "d" });
    expect(layout.leaves).toEqual(["a", "c", "b", "e"]);
    expect(layout.focused).toBe("e");
    layout.toggleMaximize("a");
    expect(layout.open("f", wide, "2x2")).toEqual({ replaced: "e" });
    expect(layout.maximized).toBeNull();
  });

  it("focuses an open pane without moving anything, keeping a maximized view", () => {
    const layout = fourPanes();
    const before = layout.root;
    expect(layout.open("a", wide, "2x2")).toBe("focused");
    expect(layout.root).toBe(before);
    expect(layout.focused).toBe("a");
    layout.toggleMaximize("a");
    layout.open("c", wide, "2x2");
    expect(layout.maximized).toBe("c");
  });

  it("splits the maximized pane for a new one and shows the split again", () => {
    const size = { width: 600, height: 900 };
    const layout = new WorkspaceLayout();
    layout.open("a", size, "2x2");
    layout.open("b", size, "2x2");
    layout.toggleMaximize("b");
    layout.open("c", size, "2x2");
    expect(layout.root).toEqual(column(1, leaf("a"), row(2, leaf("b"), leaf("c"))));
    expect(layout.maximized).toBeNull();
  });

  it("places a run pane beside its chat without taking the focus", () => {
    const layout = new WorkspaceLayout();
    layout.open("a", wide, "2x2");
    layout.place("run:1", "a", wide, "2x2");
    expect(layout.leaves).toEqual(["a", "run:1"]);
    expect(layout.focused).toBe("a");
    const full = fourPanes();
    full.focus("d");
    full.place("run:2", "d", wide, "2x2");
    expect(full.leaves).toEqual(["a", "c", "run:2", "d"]);
    expect(full.focused).toBe("d");
  });
});

describe("dropping panes", () => {
  it.each<[DropSide, LayoutNode]>([
    ["left", row(1, leaf("b"), leaf("a"))],
    ["right", row(1, leaf("a"), leaf("b"))],
    ["top", column(1, leaf("b"), leaf("a"))],
    ["bottom", column(1, leaf("a"), leaf("b"))],
  ])("splits the target on the %s", (side, expected) => {
    const layout = new WorkspaceLayout();
    layout.open("a", wide, "2x2");
    expect(layout.drop("b", "a", side, "2x2")).toBe("added");
    expect(layout.root).toEqual(expected);
    expect(layout.focused).toBe("b");
  });

  it("moves an open pane, and replaces the target with a new one when full", () => {
    const layout = new WorkspaceLayout();
    for (const id of ["a", "b", "c"]) layout.open(id, wide, "2x2");
    layout.drop("b", "c", "right", "2x2");
    expect(layout.leaves).toEqual(["a", "c", "b"]);

    const full = fourPanes();
    expect(full.drop("e", "c", "left", "2x2")).toEqual({ replaced: "c" });
    expect(full.leaves).toEqual(["a", "e", "b", "d"]);
    // An open pane still splits when full.
    expect(full.drop("d", "a", "top", "2x2")).toBe("added");
    expect(full.leaves).toEqual(["d", "a", "e", "b"]);
  });

  it("opens into an empty workspace and ignores meaningless drops", () => {
    const empty = new WorkspaceLayout();
    expect(empty.drop("a", null, "left", "2x2")).toBe("added");
    expect(empty.root).toEqual(leaf("a"));
    const layout = fourPanes();
    const before = layout.toJSON();
    expect(layout.drop("a", "a", "left", "2x2")).toBeNull();
    expect(layout.drop("e", "zzz", "left", "2x2")).toBeNull();
    expect(layout.drop("e", null, "left", "2x2")).toBeNull();
    expect(layout.toJSON()).toEqual(before);
  });

  it("picks the zone by where the pointer is over a pane", () => {
    const size = { width: 400, height: 400 };
    const target = { isDragged: false, draggedIsOpen: false, openCount: 2 };
    expect(dropZone(200, 50, size, "chat", target)).toEqual({ split: "top" });
    expect(dropZone(200, 350, size, "chat", target)).toEqual({ split: "bottom" });
    expect(dropZone(100, 200, size, "chat", target)).toEqual({ split: "left" });
    expect(dropZone(300, 200, size, "chat", target)).toEqual({ split: "right" });
    expect(dropZone(300, 200, size, "pane", target)).toEqual({ swap: true });
    expect(dropZone(300, 200, size, "chat", { ...target, openCount: 4 })).toEqual({
      replace: true,
    });
    expect(dropZone(300, 200, size, "chat", { ...target, isDragged: true })).toEqual({
      none: true,
    });
    expect(dropZone(0, 0, size, "chat", null)).toEqual({ open: true });
  });

  it("finds the pane under the pointer, none over a gutter", () => {
    const layout = new WorkspaceLayout();
    layout.open("a", wide, "2x2");
    layout.open("b", wide, "2x2");
    expect(dropHit(layout, 900, 300, wide, "c", "chat", "2x2")?.pane).toBe("b");
    expect(dropHit(layout, 499.7, 300, wide, "c", "chat", "2x2")).toBeNull();
    expect(dropHit(layout, 100, 300, wide, "a", "chat", "2x2")?.zone).toEqual({ none: true });
  });
});

describe("closing, swapping and resizing", () => {
  it("collapses a closed pane's split and moves the focus on", () => {
    const layout = fourPanes();
    layout.remove("c");
    expect(layout.root).toEqual(row(1, leaf("a"), column(3, leaf("b"), leaf("d"))));
    layout.toggleMaximize("d");
    layout.remove("d");
    expect(layout.maximized).toBeNull();
    expect(layout.focused).toBe("a");
    layout.remove("a");
    layout.remove("b");
    expect(layout.root).toBeNull();
    expect(layout.focused).toBeNull();
  });

  it("swaps panes, and replace swaps when the chat is open already", () => {
    const layout = fourPanes();
    layout.swap("a", "d");
    expect(layout.leaves).toEqual(["d", "c", "b", "a"]);
    layout.replace("d", "b");
    expect(layout.leaves).toEqual(["b", "c", "d", "a"]);
    layout.focus("c");
    layout.toggleMaximize("c");
    layout.replace("c", "e");
    expect(layout.focused).toBe("e");
    expect(layout.maximized).toBeNull();
  });

  it("keeps panes above their minimum size when resizing", () => {
    const layout = fourPanes();
    layout.resize(1, 0.6, wide);
    expect(ratioOf(layout.root, 1)).toBe(0.6);
    layout.resize(1, 0.05, wide);
    expect(ratioOf(layout.root, 1)).toBe(280 / 999);
    layout.resize(1, 0.99, wide);
    expect(ratioOf(layout.root, 1)).toBe(1 - 280 / 999);
    layout.resize(3, 0.9, wide);
    expect(ratioOf(layout.root, 3)).toBe(1 - 180 / 599);
    // Too small for both: the space is shared by their minimums.
    const small = new WorkspaceLayout();
    small.open("a", wide, "2x2");
    small.open("b", wide, "2x2");
    small.resize(1, 0.9, { width: 500, height: 600 });
    expect(ratioOf(small.root, 1)).toBeCloseTo(0.5);
  });

  it("lays panes out edge to edge with a one pixel divider", () => {
    const frames = fourPanes().paneFrames(wide);
    expect(frames.map((f) => f.pane)).toEqual(["a", "c", "b", "d"]);
    expect(frames[0]?.frame).toEqual({ x: 0, y: 0, width: 499.5, height: 299.5 });
    expect(frames[3]?.frame).toEqual({ x: 500.5, y: 300.5, width: 499.5, height: 299.5 });
  });

  it("gives every point of the workspace to a maximized pane", () => {
    const layout = new WorkspaceLayout();
    layout.open("a", wide, "2x2");
    layout.open("b", wide, "2x2");
    expect(layout.paneAt(10, 10, wide)).toBe("a");
    expect(layout.paneAt(500, 300, wide)).toBeNull();
    layout.toggleMaximize("b");
    expect(layout.paneAt(10, 10, wide)).toBe("b");
    expect(layout.paneAt(1001, 300, wide)).toBeNull();
  });
});

describe("focus dim and sidebar rows (B93)", () => {
  it("dims every pane but the focused one while two or more show", () => {
    const one = new WorkspaceLayout();
    one.open("a", wide, "2x2");
    expect(one.isDimmed("a")).toBe(false);
    const layout = fourPanes();
    layout.focus("b");
    expect(["a", "b", "c", "d"].map((id) => layout.isDimmed(id))).toEqual([
      true,
      false,
      true,
      true,
    ]);
    expect(layout.isDimmed("zzz")).toBe(false);
  });

  it("dims nothing while a pane is maximized", () => {
    const layout = fourPanes();
    layout.toggleMaximize("a");
    expect(layout.isDimmed("b")).toBe(false);
    layout.toggleMaximize("a");
    expect(layout.isDimmed("b")).toBe(true);
  });

  it("marks a chat's row focused, open or closed", () => {
    const layout = new WorkspaceLayout();
    expect(layout.rowState("a")).toBe("closed");
    layout.open("a", wide, "2x2");
    layout.open("terminal:1", wide, "2x2");
    // The only chat beside a focused terminal still reads as focused.
    expect(layout.rowState("a")).toBe("focused");
    expect(layout.rowState("terminal:1")).toBe("closed");
    layout.open("b", wide, "2x2");
    layout.focus("terminal:1");
    expect(layout.rowState("a")).toBe("open");
    expect(layout.rowState("b")).toBe("open");
    layout.focus("b");
    expect(layout.rowState("b")).toBe("focused");
  });
});

describe("balanced pane grids (B177.8)", () => {
  const ultrawide: Size = { width: 2400, height: 1200 };

  it("builds a 2x2 grid on wide screens instead of 3-4 vertical columns", () => {
    const layout = new WorkspaceLayout();
    for (const id of ["a", "b", "c", "d"]) {
      expect(layout.open(id, ultrawide, "2x2")).toBe("added");
    }
    expect(layout.root).toEqual(
      row(1, column(2, leaf("a"), leaf("c")), column(3, leaf("b"), leaf("d"))),
    );
    const frames = layout.paneFrames(ultrawide);
    expect(frames).toHaveLength(4);
    for (const { frame } of frames) {
      expect(frame.width).toBeCloseTo(1199.5, 5);
      expect(frame.height).toBeCloseTo(599.5, 5);
    }
    expect(layout.open("e", ultrawide, "2x2")).toEqual({ replaced: "d" });
  });

  it("scales 3x3 smoothly from 1 to 9 panes with balanced geometry", () => {
    const layout = new WorkspaceLayout();
    const size: Size = { width: 1800, height: 1200 };
    for (const id of ["a", "b", "c", "d", "e", "f"]) {
      expect(layout.open(id, size, "3x3")).toBe("added");
    }
    const six = layout.paneFrames(size);
    expect(six).toHaveLength(6);
    for (const { frame } of six) {
      expect(Math.abs(frame.width - 600)).toBeLessThan(2);
      expect(Math.abs(frame.height - 600)).toBeLessThan(2);
    }
    for (const id of ["g", "h", "i"]) {
      expect(layout.open(id, size, "3x3")).toBe("added");
    }
    const nine = layout.paneFrames(size);
    expect(nine).toHaveLength(9);
    for (const { frame } of nine) {
      expect(Math.abs(frame.width - 600)).toBeLessThan(2);
      expect(Math.abs(frame.height - 400)).toBeLessThan(2);
    }
    expect(layout.open("j", size, "3x3")).toEqual({ replaced: "i" });
    expect(layout.leaves).toHaveLength(9);
  });

  it("never makes a pane narrower than the minimum: a narrow window gets fewer columns", () => {
    const layout = new WorkspaceLayout();
    const size: Size = { width: 720, height: 1200 };
    for (const id of ["a", "b", "c", "d", "e", "f", "g", "h", "i"]) layout.open(id, size, "3x3");
    const frames = layout.paneFrames(size);
    expect(frames.length).toBeLessThan(9);
    for (const { frame } of frames) expect(frame.width).toBeGreaterThanOrEqual(MINIMUM_PANE_WIDTH);
  });

  it("respects the 3x3 cap in dropZone and minimum sizes when resizing", () => {
    const size: Size = { width: 400, height: 400 };
    expect(
      dropZone(300, 200, size, "chat", {
        isDragged: false,
        draggedIsOpen: false,
        openCount: 4,
        maxPanes: 9,
      }),
    ).toEqual({ split: "right" });
    expect(
      dropZone(300, 200, size, "chat", {
        isDragged: false,
        draggedIsOpen: false,
        openCount: 9,
        maxPanes: 9,
      }),
    ).toEqual({ replace: true });

    const layout = new WorkspaceLayout();
    const gridSize: Size = { width: 1200, height: 900 };
    for (const id of ["a", "b", "c", "d", "e", "f", "g", "h", "i"]) {
      layout.open(id, gridSize, "3x3");
    }
    const outer = layout.gutterFrames(gridSize).find((g) => g.direction === "row");
    expect(outer).toBeDefined();
    if (outer !== undefined) layout.resize(outer.split, 0.99, gridSize);
    for (const { frame } of layout.paneFrames(gridSize)) {
      expect(frame.width).toBeGreaterThanOrEqual(280 - 1e-6);
      expect(frame.height).toBeGreaterThanOrEqual(180 - 1e-6);
    }
  });

  it("persists pane grid in storage with 2x2 default", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };
    expect(loadPaneGrid(storage)).toBe("2x2");
    savePaneGrid(storage, "3x3");
    expect(loadPaneGrid(storage)).toBe("3x3");
  });
});
