import { createContext, use, useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { Place } from "../api/types.ts";
import { fileRefsIn, type There } from "./fileRefs.ts";
import { localAddressesIn } from "./webAddress.ts";

// What a chat's text names becomes a link only once the daemon says it is there
// (B177.8.11). Each piece of text says which paths it could mean; what is asked together
// goes in one request, and every piece is drawn again when an answer finds something.

// As many as one request takes (`MAX_PATHS` in daemon/src/nestd/sessions/places.py).
const MOST = 500;
// A path that was not there is asked again after this, when the chat next draws new text: a
// reply often names a file before it is written.
const RECHECK_MS = 30_000;
// A long chat has many missing paths, and each piece of text drawn calls `want`.
const SWEEP_MS = 1000;

export type AskPlaces = (paths: string[]) => Promise<Record<string, Place> | null>;

/** What is known of the paths one chat's text names. */
export class PlaceBook {
  private readonly ask: AskPlaces;
  private readonly found = new Map<string, Place>();
  private readonly missing = new Map<string, number>();
  private readonly asking = new Set<string>();
  private waiting: string[] = [];
  private readonly listeners = new Set<() => void>();
  private changes = 0;
  private swept = 0;

  constructor(ask: AskPlaces) {
    this.ask = ask;
  }

  readonly get = (path: string): Place | undefined => this.found.get(path);
  readonly version = (): number => this.changes;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  want(paths: readonly string[]): void {
    const now = Date.now();
    const before = now - RECHECK_MS;
    for (const path of paths) {
      if (!this.found.has(path) && (this.missing.get(path) ?? 0) <= before) this.queue(path);
    }
    if (now - this.swept < SWEEP_MS) return;
    this.swept = now;
    // The latest named, as many as one request takes.
    for (const [path, asked] of [...this.missing].slice(-MOST)) {
      if (asked <= before) this.queue(path);
    }
  }

  private queue(path: string): void {
    if (this.asking.has(path)) return;
    this.asking.add(path);
    if (this.waiting.push(path) === 1) queueMicrotask(this.send);
  }

  private readonly send = (): void => {
    const paths = this.waiting;
    this.waiting = [];
    for (let at = 0; at < paths.length; at += MOST) void this.check(paths.slice(at, at + MOST));
  };

  private async check(paths: string[]): Promise<void> {
    const answer = await this.ask(paths);
    for (const path of paths) {
      this.asking.delete(path);
      const place = answer?.[path];
      if (answer !== null) this.missing.delete(path);
      if (place !== undefined) this.found.set(path, place);
      // With no answer nothing is known, so the next text that names it asks again.
      else if (answer !== null) this.missing.set(path, Date.now());
    }
    if (answer === null || Object.keys(answer).length === 0) return;
    this.changes += 1;
    for (const listener of this.listeners) listener();
  }
}

export interface ChatLinks {
  book: PlaceBook;
  // The link's element, where a menu that offers to copy the path opens.
  open: (place: Place, line: number | null, at: HTMLElement) => void;
  // Copy path and, where it works, Reveal.
  menu: (place: Place, at: { x: number; y: number }) => void;
  // Whether this computer is the daemon's, so its localhost addresses lead somewhere.
  here: boolean;
}

/** How the text inside links what it names; null where it stays text, as while it streams. */
export const ChatLinksContext = createContext<ChatLinks | null>(null);

const NOTHING = new PlaceBook(() => Promise.resolve(null));

/** Asks for the paths `read` offers and gives what it makes of those that are there. */
export function usePlaces<T>(read: (there: There) => T): { refs: T; placeOf: PlaceBook["get"] } {
  const book = use(ChatLinksContext)?.book ?? NOTHING;
  const version = useSyncExternalStore(book.subscribe, book.version);
  const wanted = useMemo(() => {
    const paths = new Set<string>();
    read((path) => {
      paths.add(path);
      return false;
    });
    return [...paths];
  }, [read]);
  useEffect(() => {
    if (book !== NOTHING) book.want(wanted);
  }, [book, wanted]);
  const there = useCallback<There>(
    (path, bare) => {
      const place = book.get(path);
      return place !== undefined && !(bare && place.folder);
    },
    // What the book knows changes with its version.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [book, version],
  );
  const refs = useMemo(() => read(there), [read, there]);
  return { refs, placeOf: book.get };
}

/** Whether this text could name anything to link. */
export function mayName(text: string): boolean {
  if (localAddressesIn(text).length > 0) return true;
  let offered = false;
  fileRefsIn(text, () => {
    offered = true;
    return true;
  });
  return offered;
}
