// How much of the composer's summary shows in the room it has: whole words only.
import { useCallback } from "react";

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
 * Fits the summary whenever its words or its room change: the short words first
 * (`data-short`), then the `[data-drop]` parts marked `data-dropped`, lowest first. The
 * ref watches its box for as long as it is in the page, so typing in the composer, which
 * draws the summary again with the same words, measures nothing.
 */
export function useSummaryFit(): (box: HTMLElement | null) => (() => void) | undefined {
  return useCallback((box: HTMLElement | null) => {
    if (box === null) return undefined;
    const fit = () => {
      fitSummary(box);
    };
    fit();
    // Before the next frame is drawn; fitting changes only attributes, which it ignores.
    const words = new MutationObserver(fit);
    words.observe(box, { childList: true, characterData: true, subtree: true });
    const room = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    room?.observe(box);
    if (box.parentElement !== null) room?.observe(box.parentElement);
    return () => {
      words.disconnect();
      room?.disconnect();
    };
  }, []);
}
