import { useState, type ReactNode } from "react";
import type { Api } from "../api/client.ts";
import { useStore } from "../store/context.ts";
import { DRAFTS_KEY } from "../store/devicePrefs.ts";
import { deviceStorage } from "../store/legacyKeys.ts";
import { AppFrame, type FrameProps } from "./AppFrame.tsx";
import { DesktopToast } from "./ui/Toast.tsx";
import type { Bridge, DaemonConnection } from "./bridge.ts";
import { BridgeContext } from "./context.ts";
import { ConnectionBanner, Connecting } from "./shell/ConnectionBanner.tsx";
import {
  httpDaemon,
  useDaemon,
  useDaemonReconnect,
  type Daemon,
  type Refresh,
} from "./shell/daemon.ts";
import { DesktopShell } from "./shell/DesktopShell.tsx";
import { askSetup } from "./shell/firstSetup.ts";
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
  open = httpDaemon,
  storage,
}: {
  bridge: Bridge;
  // The daemon's API and event socket at an address; tests give fakes.
  open?: (found: DaemonConnection) => Daemon;
  storage?: () => Storage;
}) {
  // Unsent text lives only while the app runs, as the Mac's DraftBook: the shared store
  // keeps it on the device, so the window forgets it at launch.
  useState(() => {
    forgetDrafts(storage ?? deviceStorage);
  });
  const { app, refresh, found } = useDaemon(bridge, open);
  if (app === null) {
    return (
      <BridgeContext value={bridge}>
        <Launch found={found} />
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
      refresh={refresh}
      {...(storage === undefined ? {} : { storage })}
    />
  );
}

const same: Refresh = () => Promise.resolve("same");

/** The desktop window (B117): the Mac's layout over the same store as the phone app. */
export function DesktopApp({ refresh = same, ...frame }: FrameProps & { refresh?: Refresh }) {
  const { api } = frame;
  useState(() => {
    askSetup(api);
  });
  return (
    <AppFrame {...frame}>
      <div className="dk">
        <Root refresh={refresh} />
      </div>
      <div className="dk-banners">
        <DaemonBanner api={api} refresh={refresh} />
        <DesktopToast />
      </div>
    </AppFrame>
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
