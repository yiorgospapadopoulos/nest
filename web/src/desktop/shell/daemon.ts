// Finding the daemon and staying connected to it, shared by the window and a Mac pane.
import { useCallback, useMemo, useRef, useState } from "react";
import { ApiError, HttpApi, type Api } from "../../api/client.ts";
import { browserSockets, type SocketFactory } from "../../api/events.ts";
import { useStore } from "../../store/context.ts";
import { connectionLost } from "../../store/updates.ts";
import type { Bridge, DaemonConnection } from "../bridge.ts";
import { useReconnect } from "./useReconnect.ts";

/** Asks the platform for the daemon's token again; "changed" builds the app again. */
export type Refresh = () => Promise<"changed" | "same">;

export interface Daemon {
  api: Api;
  connect: SocketFactory;
}

export const httpDaemon = (found: DaemonConnection): Daemon => ({
  api: new HttpApi(undefined, { base: found.base, token: found.token ?? "" }),
  connect: browserSockets(found.token),
});

/** Whether the daemon answers at all; a refusal is an answer. */
export async function answers(api: Api): Promise<boolean> {
  try {
    await api.health();
    return true;
  } catch (error) {
    return error instanceof ApiError;
  }
}

/**
 * The daemon the platform names, once it answers: its API and socket, built again whenever
 * the daemon gives a new token. `found` tries once; `refresh` asks for the token again.
 * With `trust`, a connection that comes with a token is taken without asking the daemon.
 */
export function useDaemon(
  bridge: Bridge,
  open: (found: DaemonConnection) => Daemon,
  trust = false,
) {
  const [daemon, setDaemon] = useState<DaemonConnection | null>(null);
  const current = useRef<DaemonConnection | null>(null);
  const adopt = useCallback((found: DaemonConnection) => {
    const now = current.current;
    if (now !== null && now.base === found.base && now.token === found.token) return false;
    current.current = found;
    setDaemon(found);
    return true;
  }, []);
  const refresh = useCallback<Refresh>(
    async () => (adopt(await bridge.daemon()) ? "changed" : "same"),
    [bridge, adopt],
  );
  const found = useCallback(async () => {
    const next = await bridge.daemon();
    const trusted = trust && next.token !== null;
    if (!trusted && !(await answers(open(next).api))) return false;
    adopt(next);
    return true;
  }, [bridge, adopt, open, trust]);
  const app = useMemo(() => {
    if (daemon === null) return null;
    const url = new URL(daemon.base);
    return {
      ...open(daemon),
      location: { protocol: url.protocol, host: url.host },
      key: `${daemon.base} ${daemon.token ?? ""}`,
    };
  }, [daemon, open]);
  return { app, refresh, found };
}

/**
 * While the daemon cannot be reached (after a failed first load, or once the event socket
 * dropped): when it answers again the app loads again, with a new token if the daemon
 * gives one, or the socket reconnects at once rather than after its own wait.
 */
export function useDaemonReconnect(api: Api, refresh: Refresh) {
  const { state, actions } = useStore();
  const offline = state.auth === "offline";
  const lost = state.auth === "ready" && connectionLost(state);
  return useReconnect(offline || lost, async () => {
    if ((await refresh()) === "changed") return true;
    if (!(await answers(api))) return false;
    if (offline) await actions.retry();
    // The event socket's wake (StoreProvider): it reconnects now, not after its back-off.
    else window.dispatchEvent(new Event("online"));
    return true;
  });
}
