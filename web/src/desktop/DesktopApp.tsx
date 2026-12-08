import { useState, type ReactNode } from "react";
import type { Api } from "../api/client.ts";
import type { SocketFactory } from "../api/events.ts";
import { AppearanceProvider } from "../appearance/AppearanceProvider.tsx";
import { useStore } from "../store/context.ts";
import { DRAFTS_KEY } from "../store/devicePrefs.ts";
import { deviceStorage } from "../store/legacyKeys.ts";
import { StoreProvider } from "../store/StoreProvider.tsx";
import { DesktopToast } from "./ui/Toast.tsx";
import type { Bridge, DaemonConnection } from "./bridge.ts";
import { ApiContext, BridgeContext } from "./context.ts";
import { Pill } from "./Pill.tsx";
import { ConnectionBanner, Connecting } from "./shell/ConnectionBanner.tsx";
import {
  httpDaemon,
  useDaemon,
  useDaemonReconnect,
  type Daemon,
  type Refresh,
} from "./shell/daemon.ts";
import { DesktopShell } from "./shell/DesktopShell.tsx";
import { Launch } from "./shell/Launch.tsx";
import { WindowFrame } from "./shell/WindowFrame.tsx";

function forgetDrafts(storage: () => Storage) {
  try {
    storage().removeItem(DRAFTS_KEY);
  } catch {
    // A blocked storage kept nothing either.
  }
}

/**
 * The window from launch: until the daemon answers, its frame and what to do about it,
 * trying again with the Mac's backoff (the token comes from the running daemon, so there
 * is none before); then the app, built again whenever the daemon gives a new token.
 */
export function DesktopRoot({
  bridge,
  pill = false,
  open = httpDaemon,
  storage,
}: {
  bridge: Bridge;
  pill?: boolean;
  // The daemon's API and event socket at an address; tests give fakes.
  open?: (found: DaemonConnection) => Daemon;
  storage?: () => Storage;
}) {
  // Unsent text lives only while the app runs, as the Mac's DraftBook: the shared store
  // keeps it on the device, so the window forgets it at launch. The pill only reads it.
  useState(() => {
    if (!pill) forgetDrafts(storage ?? deviceStorage);
  });
  const { app, refresh, found } = useDaemon(bridge, open);
  if (app === null) {
    return (
      <BridgeContext value={bridge}>
        <Launch pill={pill} found={found} />
      </BridgeContext>
    );
  }
  return (
    <DesktopApp
      key={app.key}
      bridge={bridge}
      api={app.api}
      connect={app.connect}
      location={app.location}
      pill={pill}
      refresh={refresh}
      {...(storage === undefined ? {} : { storage })}
    />
  );
}

interface Props {
  bridge: Bridge;
  api: Api;
  connect: SocketFactory;
  location: { protocol: string; host: string };
  storage?: () => Storage;
  // The pixie pill's window instead of the main one.
  pill?: boolean;
  refresh?: Refresh;
}

const same: Refresh = () => Promise.resolve("same");

/** The desktop window (B117): the Mac's layout over the same store as the phone app. */
export function DesktopApp({
  bridge,
  api,
  connect,
  location,
  storage,
  pill = false,
  refresh = same,
}: Props) {
  return (
    <BridgeContext value={bridge}>
      <ApiContext value={api}>
        <AppearanceProvider {...(storage === undefined ? {} : { storage })}>
          <StoreProvider
            api={api}
            connect={connect}
            location={location}
            {...(storage === undefined ? {} : { storage })}
          >
            {pill ? (
              <PillRoot />
            ) : (
              <>
                <div className="dk">
                  <Root refresh={refresh} />
                </div>
                <div className="dk-banners">
                  <DaemonBanner api={api} refresh={refresh} />
                  <DesktopToast />
                </div>
              </>
            )}
          </StoreProvider>
        </AppearanceProvider>
      </ApiContext>
    </BridgeContext>
  );
}

function Root({ refresh }: { refresh: Refresh }) {
  const { state, actions, address } = useStore();
  // A token the daemon refused may be an old one: the daemon is asked for it again first.
  const tryAgain = () => {
    void refresh().then(
      (result) => {
        if (result === "same") void actions.retry();
      },
      () => void actions.retry(),
    );
  };
  switch (state.auth) {
    case "loading":
      return <Notice title="" busy />;
    case "unpaired":
      return (
        <Notice title="Nest did not accept this app">
          The daemon at <code>{address}</code> refused this app&apos;s token. Check that Nest runs
          as your user, then try again.
          <button className="b b-pri" onClick={tryAgain}>
            Try again
          </button>
        </Notice>
      );
    case "forbidden":
      return (
        <Notice title="This app is not allowed">
          The daemon at <code>{address}</code> refused the app&apos;s origin.
        </Notice>
      );
    case "offline":
      return (
        <WindowFrame>
          <Connecting />
        </WindowFrame>
      );
    case "ready":
      return <DesktopShell />;
  }
}

/** The pill shows only once the store is ready; it stays hidden otherwise. */
function PillRoot() {
  const { state } = useStore();
  return state.auth === "ready" ? <Pill /> : null;
}

function Notice({
  title,
  busy,
  children,
}: {
  title: string;
  busy?: boolean;
  children?: ReactNode;
}) {
  return (
    <WindowFrame>
      <main
        className="center"
        aria-busy={busy === true}
        aria-label={busy === true ? "Loading" : title}
      >
        {busy !== true && (
          <section className="pair gl" aria-label={title}>
            <h1>{title}</h1>
            <p>{children}</p>
          </section>
        )}
      </main>
    </WindowFrame>
  );
}

/** The Mac's ConnectionBanner over the window while the daemon cannot be reached. */
function DaemonBanner({ api, refresh }: { api: Api; refresh: Refresh }) {
  return <ConnectionBanner reconnect={useDaemonReconnect(api, refresh)} />;
}
