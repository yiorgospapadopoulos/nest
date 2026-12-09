import { useCallback, useRef, type RefObject } from "react";
import type { ScrollFollow } from "./scrollFollow.ts";

const nextFrame = (draw: () => void) => {
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(draw);
  else setTimeout(draw, 16);
};

/**
 * Keeps a followed transcript at its end, scrolling once a frame however often content
 * arrives (B177.8.2): each scroll makes the browser lay the page out again.
 */
export function useFrameScroll(
  box: RefObject<HTMLElement | null>,
  follow: RefObject<ScrollFollow>,
): () => void {
  const due = useRef(false);
  return useCallback(() => {
    if (due.current) return;
    due.current = true;
    nextFrame(() => {
      due.current = false;
      const el = box.current;
      if (el !== null && follow.current.contentArrived()) el.scrollTop = el.scrollHeight;
    });
  }, [box, follow]);
}
