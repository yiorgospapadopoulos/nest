/** Calls an action with the latest value, once a frame at most. */
export interface PerFrame<T> {
  next: (value: T) => void;
  /** Drops a value still waiting for its frame. */
  stop: () => void;
}

/** For pointer drags: the pointer can move many times between two frames (B177.8.15). */
export function perFrame<T>(act: (value: T) => void): PerFrame<T> {
  let frame: number | null = null;
  let latest: T;
  return {
    next: (value) => {
      latest = value;
      frame ??= requestAnimationFrame(() => {
        frame = null;
        act(latest);
      });
    },
    stop: () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
    },
  };
}
