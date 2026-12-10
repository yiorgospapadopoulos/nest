// How much of the composer's summary shows in the room it has: whole words only.
import { useCallback, useLayoutEffect, useRef } from "react";

export interface Droppable {
  // Lower goes first.
  drop: number;
  width: number;
}

/**
 * Which items leave a line that is `overflow` pixels too wide: the lowest `drop` first,
 * each giving back its width and one `gap`, until the rest fits.
 */
export function itemsToDrop(overflow: number, items: Droppable[], gap: number): Set<number> {
  const dropped = new Set<number>();
  let left = overflow;
  for (const item of [...items].sort((a, b) => a.drop - b.drop)) {
    if (left <= 0) break;
    dropped.add(item.drop);
    left -= item.width + gap;
  }
  return dropped;
}

/** The pixels a summary lacks: its name gives way first, so what is cut of it counts. */
function missing(button: HTMLElement): number {
  const name = button.querySelector<HTMLElement>(":scope > b");
  const cut = name === null ? 0 : name.scrollWidth - name.clientWidth;
  return Math.max(0, cut) + Math.max(0, button.scrollWidth - button.clientWidth);
}

function fitSummary(box: HTMLElement): void {
  const button = box.querySelector<HTMLElement>("button");
  if (button === null) return;
  const items = [...button.querySelectorAll<HTMLElement>(":scope > [data-drop]")];
  button.removeAttribute("data-short");
  for (const item of items) item.removeAttribute("data-dropped");
  if (missing(button) <= 0) return;
  button.setAttribute("data-short", "");
  const dropped = itemsToDrop(
    missing(button),
    items.map((item) => ({ drop: Number(item.dataset.drop), width: item.offsetWidth })),
    Number.parseFloat(getComputedStyle(button).columnGap) || 0,
  );
  for (const item of items) {
    if (dropped.has(Number(item.dataset.drop))) item.setAttribute("data-dropped", "");
  }
}

/**
 * Fits the summary after every render and whenever its room changes: the short words first
 * (`data-short`), then the `[data-drop]` parts marked `data-dropped`, lowest first.
 */
export function useSummaryFit(): (box: HTMLElement | null) => void {
  const box = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return undefined;
    const fit = () => {
      fitSummary(element);
    };
    fit();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    if (element.parentElement !== null) observer.observe(element.parentElement);
    return () => {
      observer.disconnect();
    };
  });
  return useCallback((element: HTMLElement | null) => {
    box.current = element;
  }, []);
}
