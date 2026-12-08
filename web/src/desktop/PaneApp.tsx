// One chat's transcript alone, a pane of the Mac app (B124), from its own lean page
// (`transcript.html`, B177.0.2): nothing of the window around it is loaded.
import { useEffect, useMemo } from "react";
import type { Api } from "../api/client.ts";
import type { SocketFactory } from "../api/events.ts";
import { AppearanceProvider } from "../appearance/AppearanceProvider.tsx";
import { useStore } from "../store/context.ts";
import type { PaneOf } from "../store/pane.ts";
import { StoreProvider } from "../store/StoreProvider.tsx";
import type { Bridge, DaemonConnection } from "./bridge.ts";
import { TranscriptPage } from "./chat/TranscriptPage.tsx";
import type { TranscriptTarget } from "./chat/transcriptTarget.ts";
import { ApiContext, BridgeContext } from "./context.ts";
import {
  httpDaemon,
  useDaemon,
  useDaemonReconnect,
  type Daemon,
  type Refresh,
} from "./shell/daemon.ts";
import { Launch } from "./shell/Launch.tsx";

/** A pane from launch: it finds the daemon by itself, and shows nothing until then. */
export function PaneRoot({
  bridge,
  target,
  open = httpDaemon,
  storage,
}: {
  bridge: Bridge;
  target: TranscriptTarget;
  // The daemon's API and event socket at an address; tests give fakes.
  open?: (found: DaemonConnection) => Daemon;
  storage?: () => Storage;
}) {
  const { app, refresh, found } = useDaemon(bridge, open);
  if (app === null) {
    return (
      <BridgeContext value={bridge}>
        <Launch pill found={found} />
      </BridgeContext>
    );
  }
  return (
    <PaneApp
      key={app.key}
      bridge={bridge}
      api={app.api}
      connect={app.connect}
      location={app.location}
      target={target}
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
  target: TranscriptTarget;
  storage?: () => Storage;
  refresh?: Refresh;
}

const same: Refresh = () => Promise.resolve("same");

export function PaneApp({
  bridge,
  api,
  connect,
  location,
  target,
  storage,
  refresh = same,
}: Props) {
  const pane = useMemo(() => paneOf(target), [target]);
  return (
    <BridgeContext value={bridge}>
      <ApiContext value={api}>
        <AppearanceProvider {...(storage === undefined ? {} : { storage })}>
          <StoreProvider
            api={api}
            connect={connect}
            location={location}
            pane={pane}
            {...(storage === undefined ? {} : { storage })}
          >
            <Pane target={target} api={api} refresh={refresh} />
          </StoreProvider>
        </AppearanceProvider>
      </ApiContext>
    </BridgeContext>
  );
}

/** What the store loads and listens to for a pane: one Nest chat, or a Claude Code chat. */
const paneOf = (target: TranscriptTarget): PaneOf => {
  if ("chat" in target) return { chat: target.chat };
  if ("side" in target) return { chat: target.side };
  return "claude" in target ? { claude: target.claude } : { chat: target.work.session };
};

// How often a pane asks the app for a token again after the daemon refused one.
const TOKEN_RETRY_MS = 3000;

function Pane({ target, api, refresh }: { target: TranscriptTarget; api: Api; refresh: Refresh }) {
  const { state } = useStore();
  useDaemonReconnect(api, refresh);
  const refused = state.auth === "unpaired";
  useEffect(() => {
    if (!refused) return;
    const timer = window.setInterval(() => void refresh(), TOKEN_RETRY_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [refused, refresh]);
  return <TranscriptPage target={target} />;
}
