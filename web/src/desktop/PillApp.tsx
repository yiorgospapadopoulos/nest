// The pixie pill's window, from its own light page (`pill.html`, B177.8.17): the store and
// the pill, with nothing of the main window.
import type { DaemonConnection, Bridge } from "./bridge.ts";
import { useStore } from "../store/context.ts";
import { AppFrame, type FrameProps } from "./AppFrame.tsx";
import { Pill } from "./Pill.tsx";
import "./pill.css";
import { httpDaemon, type Daemon } from "./shell/daemon.ts";
import { useDiscovery } from "./shell/useDiscovery.ts";

/** The pill from launch: it finds the daemon by itself, and shows nothing until then. */
export function PillRoot({
  bridge,
  open = httpDaemon,
  storage,
}: {
  bridge: Bridge;
  // The daemon's API and event socket at an address; tests give fakes.
  open?: (found: DaemonConnection) => Daemon;
  storage?: () => Storage;
}) {
  const { app } = useDiscovery(bridge, open);
  if (app === null) return null;
  return (
    <PillApp
      key={app.key}
      bridge={bridge}
      api={app.api}
      connect={app.connect}
      location={app.location}
      {...(storage === undefined ? {} : { storage })}
    />
  );
}

export function PillApp(props: FrameProps) {
  return (
    <AppFrame {...props}>
      <ReadyPill />
    </AppFrame>
  );
}

/** The pill shows only once the store is ready; it stays hidden otherwise. */
function ReadyPill() {
  const { state } = useStore();
  return state.auth === "ready" ? <Pill /> : null;
}
