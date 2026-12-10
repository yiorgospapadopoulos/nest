// Finding the daemon from a page that shows nothing until then: a Mac pane or the pill. The
// window has its own start (Launch), which also says what is wrong and starts the service.
import { useEffect } from "react";
import type { Bridge, DaemonConnection } from "../bridge.ts";
import { RetryLoop } from "../layout/connection.ts";
import { useDaemon, type Daemon } from "./daemon.ts";
import { windowTimers } from "./useReconnect.ts";

/**
 * The daemon the platform names, tried again with the backoff until there is one. With
 * `trust`, an answer with a token is taken as it is, without a health check first: the
 * page's first load tells soon enough if the daemon is down, and it reconnects by itself.
 */
export function useDiscovery(
  bridge: Bridge,
  open: (found: DaemonConnection) => Daemon,
  trust = false,
) {
  const { app, refresh, found } = useDaemon(bridge, open, trust);
  const missing = app === null;
  useEffect(() => {
    if (!missing) return;
    const loop = new RetryLoop(found, () => undefined, windowTimers);
    loop.start();
    return () => {
      loop.stop();
    };
  }, [missing, found]);
  return { app, refresh };
}
