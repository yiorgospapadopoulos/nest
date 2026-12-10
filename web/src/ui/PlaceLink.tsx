import { use, useCallback, useRef, type PointerEvent, type ReactNode } from "react";
import type { Place } from "../api/types.ts";
import { codeRef, fileRefsIn, lineRef, linkRef, type There } from "./fileRefs.ts";
import { ChatLinksContext, usePlaces } from "./places.ts";
import { localAddressesIn, webAddress } from "./webAddress.ts";

// The links in what an agent wrote (B177.8.11): a file or folder the daemon says is there, and
// web addresses the Markdown parser left as text. Everything else stays the text it is, and
// a link's text is always the agent's own, selected and copied as it is.

const LONG_PRESS_MS = 520;
const PRESS_SLOP = 8;
// Longer output than this is mostly a list no one clicks through line by line.
const MOST_LINES = 400;

/** A long press, which iOS gives pages no event for; the click after it does nothing. */
function useLongPress(act: (at: { x: number; y: number }) => void) {
  const press = useRef<{ x: number; y: number; timer: number } | null>(null);
  const actedRef = useRef(false);
  const end = () => {
    if (press.current !== null) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  return {
    actedRef,
    handlers: {
      onPointerDown: (event: PointerEvent) => {
        actedRef.current = false;
        if (event.pointerType !== "touch") return;
        const at = { x: event.clientX, y: event.clientY };
        const timer = window.setTimeout(() => {
          actedRef.current = true;
          act(at);
        }, LONG_PRESS_MS);
        press.current = { ...at, timer };
      },
      onPointerMove: (event: PointerEvent) => {
        const from = press.current;
        if (from === null) return;
        if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > PRESS_SLOP) end();
      },
      onPointerUp: end,
      onPointerCancel: end,
    },
  };
}

interface PlaceLinkProps {
  place: Place;
  line: number | null;
  children: ReactNode;
}

/** A file or folder that is there. It has no href, so nothing but its click takes it. */
function PlaceLink({ place, line, children }: PlaceLinkProps) {
  const links = use(ChatLinksContext);
  const { actedRef, handlers } = useLongPress((at) => links?.menu(place, at));
  return (
    <a
      className="md-file"
      role="link"
      tabIndex={0}
      {...handlers}
      onClick={(event) => {
        if (actedRef.current) actedRef.current = false;
        else links?.open(place, line, event.currentTarget);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") links?.open(place, line, event.currentTarget);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        const box = event.currentTarget.getBoundingClientRect();
        const keyed = event.clientX === 0 && event.clientY === 0;
        links?.menu(
          place,
          keyed ? { x: box.left + 8, y: box.bottom } : { x: event.clientX, y: event.clientY },
        );
      }}
    >
      {children}
    </a>
  );
}

export function WebLink({ url, children }: { url: string; children: ReactNode }) {
  return (
    <a className="md-web" href={url} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

/** Plain text with what it names as links. */
export function NamedText({ text }: { text: string }) {
  const here = use(ChatLinksContext)?.here === true;
  const { refs, placeOf } = usePlaces(
    useCallback((there: There) => fileRefsIn(text, there), [text]),
  );
  const out: ReactNode[] = [];
  let last = 0;
  const found = [
    ...refs.map((ref) => ({ ...ref, url: null })),
    ...(here ? localAddressesIn(text) : []),
  ].sort((a, b) => a.start - b.start);
  for (const ref of found) {
    if (ref.start < last) continue;
    if (ref.start > last) out.push(text.slice(last, ref.start));
    const shown = text.slice(ref.start, ref.end);
    if (ref.url !== null) {
      out.push(<WebLink key={ref.start} url={ref.url} children={shown} />);
    } else {
      const place = placeOf(ref.path);
      out.push(
        place === undefined ? (
          shown
        ) : (
          <PlaceLink key={ref.start} place={place} line={ref.line} children={shown} />
        ),
      );
    }
    last = ref.end;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

/** A code span: a web address, a file or a folder when it is one and nothing else. */
export function NamedCode({ text, children }: { text: string; children: ReactNode }) {
  const here = use(ChatLinksContext)?.here === true;
  const { refs: ref, placeOf } = usePlaces(
    useCallback(
      (there: There) => {
        const named = codeRef(text);
        return named !== null && there(named.path, named.bare) ? named : null;
      },
      [text],
    ),
  );
  const url = webAddress(text, here);
  if (url !== null) return <WebLink url={url} children={children} />;
  const place = ref === null ? undefined : placeOf(ref.path);
  if (ref === null || place === undefined) return children;
  return <PlaceLink place={place} line={ref.line} children={children} />;
}

/** A Markdown link to a path or a `file://` address; its words alone when nothing is there. */
export function LinkedPath({ href, children }: { href: string; children: ReactNode }) {
  const { refs: ref, placeOf } = usePlaces(
    useCallback(
      (there: There) => {
        const named = linkRef(href);
        return named !== null && there(named.path, false) ? named : null;
      },
      [href],
    ),
  );
  const place = ref === null ? undefined : placeOf(ref.path);
  if (ref === null || place === undefined) return children;
  return <PlaceLink place={place} line={ref.line} children={children} />;
}

/**
 * A code block's or a command's output (B177.8.11): a line that is a path or a web address
 * and nothing else is a link; one inside a longer line stays text. `draw` gives the text
 * between two offsets its colours.
 */
export function NamedLines({
  text,
  draw = (start, end) => text.slice(start, end),
}: {
  text: string;
  draw?: (start: number, end: number) => ReactNode;
}) {
  const here = use(ChatLinksContext)?.here === true;
  const { refs, placeOf } = usePlaces(
    useCallback((there: There) => linesOf(text, here, there), [text, here]),
  );
  if (refs.length === 0) return <>{draw(0, text.length)}</>;
  const out: ReactNode[] = [];
  let last = 0;
  for (const { start, end, named } of refs) {
    const shown = draw(start, end);
    const place = typeof named === "string" ? undefined : placeOf(named.path);
    if (typeof named !== "string" && place === undefined) continue;
    out.push(<span key={`t${String(last)}`}>{draw(last, start)}</span>);
    out.push(
      typeof named === "string" ? (
        <WebLink key={start} url={named} children={shown} />
      ) : place === undefined ? null : (
        <PlaceLink key={start} place={place} line={named.line} children={shown} />
      ),
    );
    last = end;
  }
  out.push(<span key={`t${String(last)}`}>{draw(last, text.length)}</span>);
  return <>{out}</>;
}

interface NamedLine {
  start: number;
  end: number;
  named: string | { path: string; line: number | null };
}

function linesOf(text: string, here: boolean, there: There): NamedLine[] {
  const out: NamedLine[] = [];
  let start = 0;
  for (const line of text.split("\n", MOST_LINES)) {
    const shown = line.trim();
    const ref = shown === "" ? null : lineRef(shown);
    const named = webAddress(shown, here) ?? (ref !== null && there(ref.path, false) ? ref : null);
    if (named !== null) {
      const from = start + line.indexOf(shown);
      out.push({ start: from, end: from + shown.length, named });
    }
    start += line.length + 1;
  }
  return out;
}
