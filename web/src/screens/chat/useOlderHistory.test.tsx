// The page before can land under the first item, as the newest page starts with the last
// message however old it is: the item being read keeps its place all the same.
import { render } from "@testing-library/react";
import { useRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useOlderHistory } from "./useOlderHistory.ts";

const store = { state: { older: {} as Record<string, number> }, actions: { loadOlder: vi.fn() } };
vi.mock("../../store/context.ts", () => ({ useStore: () => store }));

const ROW = 400;
const VIEW = 500;

function List({ rows }: { rows: string[] }) {
  const box = useRef<HTMLDivElement>(null);
  const nearTop = useOlderHistory("s1", box, null, false);
  return (
    <div
      ref={box}
      data-testid="box"
      onScroll={(event) => {
        nearTop(event.currentTarget);
      }}
    >
      {rows.map((row) => (
        <div key={row} data-ev={row} />
      ))}
    </div>
  );
}

/** Rows of one height, one after the other: jsdom lays nothing out. */
function layOut(box: HTMLElement): void {
  Object.defineProperty(box, "clientHeight", { value: VIEW });
  Object.defineProperty(box, "scrollHeight", { get: () => box.children.length * ROW });
  box.getBoundingClientRect = () => new DOMRect(0, 0, 300, VIEW);
  HTMLDivElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const at = [...box.children].indexOf(this);
    return new DOMRect(0, at * ROW - box.scrollTop, 300, ROW);
  };
}

describe("a reader scrolled up in a chat", () => {
  beforeEach(() => {
    store.state = { older: { s1: 50 } };
  });

  it.each([
    ["under the first item", ["1", "48", "49", "50", "51", "52"]],
    ["in an item drawn anew", ["1", "48", "49", "50-joined", "51", "52"]],
  ])("keeps what they read in place when older items land %s", (_, after) => {
    const { getByTestId, rerender } = render(<List rows={["1", "50", "51", "52"]} />);
    const box = getByTestId("box");
    layOut(box);
    box.scrollTop = 300;
    box.dispatchEvent(new Event("scroll", { bubbles: true }));

    store.state = { older: { s1: 48 } };
    rerender(<List rows={after} />);

    expect(box.scrollTop).toBe(300 + 2 * ROW);
  });
});
