/** Runs a callback before the next frame is drawn. */
export type Frame = (draw: () => void) => void;

export const nextFrame: Frame = (draw) => {
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(draw);
  else setTimeout(draw, 16);
};

/**
 * Values by key outside React's state, with a subscription per key, so a change renders
 * only what shows that key (`useSyncExternalStore`).
 */
export class KeyedStore<T> {
  private readonly values = new Map<string, T>();
  private readonly listeners = new Map<string, Set<() => void>>();
  // Keys with a value not drawn yet, drawn on the next frame.
  private readonly due = new Set<string>();
  private framed = false;
  private readonly frame: Frame;

  constructor(frame: Frame = nextFrame) {
    this.frame = frame;
  }

  get(key: string): T | undefined {
    return this.values.get(key);
  }

  entries(): Iterable<[string, T]> {
    return this.values.entries();
  }

  /** Keeps the value and tells at once, with whatever waited for a frame. */
  set(key: string, value: T): void {
    this.values.set(key, value);
    this.due.delete(key);
    this.notify(key);
  }

  /** Keeps the value and tells on the next frame, however many come before it. */
  setNextFrame(key: string, value: T): void {
    this.values.set(key, value);
    this.due.add(key);
    if (this.framed) return;
    this.framed = true;
    this.frame(() => {
      this.framed = false;
      const due = [...this.due];
      this.due.clear();
      for (const waiting of due) this.notify(waiting);
    });
  }

  delete(key: string): void {
    this.due.delete(key);
    if (this.values.delete(key)) this.notify(key);
  }

  /** The keys something shows now. */
  watched(): Iterable<string> {
    return this.listeners.keys();
  }

  subscribe(key: string, listener: () => void): () => void {
    const set = this.listeners.get(key) ?? new Set();
    set.add(listener);
    this.listeners.set(key, set);
    return () => {
      set.delete(listener);
      if (set.size === 0 && this.listeners.get(key) === set) this.listeners.delete(key);
    };
  }

  private notify(key: string): void {
    for (const listener of [...(this.listeners.get(key) ?? [])]) listener();
  }
}
