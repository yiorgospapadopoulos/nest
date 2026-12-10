// One chat's transcript alone, a pane of the Mac app (B124), from its own lean page
// (`transcript.html`, B177.0.2): nothing of the window around it is loaded.
import { useEffect, useMemo } from "react";
import type { Api } from "../api/client.ts";
import { useStore } from "../store/context.ts";
import type { PaneOf } from "../store/pane.ts";
import { AppFrame, type FrameProps } from "./AppFrame.tsx";
import type { Bridge, DaemonConnection } from "./bridge.ts";
import { TranscriptPage } from "./chat/TranscriptPage.tsx";
import type { TranscriptTarget } from "./chat/transcriptTarget.ts";
import { httpDaemon, useDaemonReconnect, type Daemon, type Refresh } from "./shell/daemon.ts";
import { useDiscovery } from "./shell/useDiscovery.ts";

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
  const { app, refresh } = useDiscovery(bridge, open, true);
  if (app === null) return null;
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

const same: Refresh = () => Promise.resolve("same");

export function PaneApp({
  target,
  refresh = same,
  ...frame
}: FrameProps & { target: TranscriptTarget; refresh?: Refresh }) {
  const pane = useMemo(() => paneOf(target), [target]);
  return (
    <AppFrame {...frame} pane={pane}>
      <Pane target={target} api={frame.api} refresh={refresh} />
    </AppFrame>
  );
}

/** What the store loads and listens to for a pane: one Nest chat, or a Claude Code chat. */
const paneOf = (target: TranscriptTarget): PaneOf => {
  if ("chat" in target) return { chat: target.chat };
  if ("side" in target) return { side: target.side };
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
