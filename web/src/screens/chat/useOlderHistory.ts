// A chat opens on its newest events (B177.8.2). Its earlier ones load as the reader nears
// the top, and back to a search hit older than what is loaded. Items that come in above
// keep the reader's place: a virtual list holds it itself, a full one is moved here.
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { useStore } from "../../store/context.ts";

// How close to the top a scroll starts loading the page before.
const NEAR_TOP = 600;

// The item at the top when the page was asked for, and where it was.
interface Anchor {
  node: HTMLElement;
  top: number;
}

function topItem(el: HTMLElement): Anchor | null {
  const node = el.querySelector<HTMLElement>("[data-ev]");
  return node === null ? null : { node, top: node.offsetTop };
}

/** Moves the view by as much as the item it showed moved down. */
function holdPlace(el: HTMLElement, held: Anchor): void {
  if (held.node.isConnected) el.scrollTop += held.node.offsetTop - held.top;
}

/** Returns what the transcript's scroll handler calls with its scrolling element. */
export function useOlderHistory(
  id: string,
  box: RefObject<HTMLElement | null>,
  firstKey: string | undefined,
  focus: number | null,
  virtual: boolean,
): (el: HTMLElement) => void {
  const { state, actions } = useStore();
  const older = state.older[id];
  const anchor = useRef<Anchor | null>(null);

  useEffect(() => {
    if (focus !== null && older !== undefined && focus < older) {
      void actions.loadThrough(id, older, focus);
    }
  }, [focus, older, id, actions]);

  useLayoutEffect(() => {
    const held = anchor.current;
    const el = box.current;
    anchor.current = null;
    if (held !== null && el !== null && !virtual) holdPlace(el, held);
  }, [firstKey, virtual, box]);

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
    anchor.current = topItem(el);
    void actions.loadOlder(id, older);
  };
}
