// A chat opens on its newest events (B177.8.2). Its earlier ones load as the reader nears
// the top, and back to a search hit older than what is loaded. Items that come in above
// what is read keep the reader's place: a virtual list holds it itself, a full one is
// moved here. They can land under the first item, as the newest page starts with the last
// message however old it is, so the item being read is held, not the first one.
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { useStore } from "../../store/context.ts";

// How close to the top a scroll starts loading the page before.
const NEAR_TOP = 600;

// An item and where it was in the scrolled content.
interface Anchor {
  node: HTMLElement;
  top: number;
}

/** The item in the middle of the view and those after it, as one can be drawn anew when the
 * page before joins its group of tool calls. */
function readItems(el: HTMLElement): Anchor[] {
  const view = el.getBoundingClientRect();
  const middle = view.top + el.clientHeight / 2;
  return [...el.querySelectorAll<HTMLElement>("[data-ev]")].flatMap((node) => {
    const { top, bottom } = node.getBoundingClientRect();
    return bottom > middle ? [{ node, top: top - view.top + el.scrollTop }] : [];
  });
}

/** Moves the view by as much as the item it showed moved down. */
function holdPlace(el: HTMLElement, held: Anchor[]): void {
  const still = held.find(({ node }) => node.isConnected);
  if (still === undefined) return;
  const top = still.node.getBoundingClientRect().top - el.getBoundingClientRect().top;
  el.scrollTop += top + el.scrollTop - still.top;
}

/** Returns what the transcript's scroll handler calls with its scrolling element. */
export function useOlderHistory(
  id: string,
  box: RefObject<HTMLElement | null>,
  focus: number | null,
  virtual: boolean,
): (el: HTMLElement) => void {
  const { state, actions } = useStore();
  const older = state.older[id];
  const anchor = useRef<Anchor[]>([]);

  useEffect(() => {
    if (focus !== null && older !== undefined && focus < older) {
      void actions.loadThrough(id, older, focus);
    }
  }, [focus, older, id, actions]);

  useLayoutEffect(() => {
    const held = anchor.current;
    const el = box.current;
    anchor.current = [];
    if (el !== null && !virtual) holdPlace(el, held);
  }, [older, virtual, box]);

  // A page too short to scroll loads the one before it at once. Its height, not where it
  // is scrolled: a chat that opens scrolls to its end only on the next frame.
  useEffect(() => {
    const el = box.current;
    if (el !== null && older !== undefined && el.scrollHeight - el.clientHeight < NEAR_TOP) {
      void actions.loadOlder(id, older);
    }
  }, [older, id, actions, box]);

  return (el) => {
    if (older === undefined || el.scrollTop >= NEAR_TOP) return;
    anchor.current = readItems(el);
    void actions.loadOlder(id, older);
  };
}
