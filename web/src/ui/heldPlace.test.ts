import { afterEach, expect, it, vi } from "vitest";
import { heldPlace } from "./heldPlace.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

/** An answer in its list; `grow` is the browser reporting the answer's new height. */
function list() {
  let report: (height: number) => void = () => undefined;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: ResizeObserverCallback) {
        report = (height) => {
          const entry = { borderBoxSize: [{ blockSize: height, inlineSize: 0 }] };
          callback([entry as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
        };
      }
      observe = vi.fn();
      disconnect = vi.fn();
    },
  );
  const scroller = document.createElement("div");
  const answer = document.createElement("div");
  scroller.appendChild(document.createElement("div")).appendChild(answer);
  heldPlace(answer);
  return {
    scroller,
    grow: (height: number) => {
      report(height);
    },
  };
}

it("holds what is read further up while the answer grows, half pixels included", () => {
  const { scroller, grow } = list();
  grow(100);
  scroller.scrollTop = -200;
  for (let line = 1; line <= 10; line++) grow(100 + line * 18.5);
  expect(scroller.scrollTop).toBe(-385);
});

it("leaves the list at its end", () => {
  const { scroller, grow } = list();
  grow(100);
  grow(400);
  expect(scroller.scrollTop).toBe(0);
});
