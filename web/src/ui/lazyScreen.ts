import { createElement, lazy, Suspense, useState, type ComponentType, type ReactNode } from "react";
import { LoadGuard, ScreenWait } from "./ScreenWait.tsx";

/** A part of the app whose code loads apart from the page's own. */
export interface LazyScreen<P> {
  (props: P): ReactNode;
  /** Loads the code ahead of need; a failure is only met when the screen opens. */
  preload: () => Promise<void>;
}

class ScreenLoadError extends Error {}

const isLoadError = (error: Error) => error instanceof ScreenLoadError;

/**
 * The component `load` brings, loaded the first time it shows. Once loaded it draws at once,
 * without a frame of `wait` in between.
 */
export function lazyScreen<P extends object>(
  load: () => Promise<ComponentType<P>>,
  wait: ReactNode = createElement(ScreenWait),
): LazyScreen<P> {
  let loaded: ComponentType<P> | null = null;
  let loading: Promise<{ default: ComponentType<P> }> | null = null;
  const get = () => {
    loading ??= load().then(
      (component) => {
        loaded = component;
        return { default: component };
      },
      (error: unknown) => {
        loading = null;
        throw new ScreenLoadError("A screen's code did not load", { cause: error });
      },
    );
    return loading;
  };
  const Waiting = lazy(get);

  function Screen(props: P) {
    // Chosen once: changing it while mounted would start the screen over.
    const [chosen] = useState(() => ({ Now: loaded ?? Waiting }));
    return createElement(
      LoadGuard,
      { isLoadError },
      createElement(Suspense, { fallback: wait }, createElement(chosen.Now, props)),
    );
  }
  return Object.assign(Screen, {
    preload: () =>
      get().then(
        () => undefined,
        () => undefined,
      ),
  });
}

/** Loads `screens` in order once the page has settled, so opening them does not wait. */
export function preloadWhenIdle(screens: { preload: () => Promise<void> }[]): () => void {
  let stopped = false;
  const timer = setTimeout(() => {
    void (async () => {
      for (const screen of screens) {
        if (stopped) return;
        await screen.preload();
      }
    })();
  }, SETTLED_MS);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

// WebKit has no requestIdleCallback.
const SETTLED_MS = 1500;
