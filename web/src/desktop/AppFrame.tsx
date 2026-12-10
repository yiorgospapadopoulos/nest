// What the window, a Mac pane and the pill each stand in: the platform, the daemon's API,
// the appearance and the store (B177.8.17). Nothing of the window's look is loaded here.
import type { ReactNode } from "react";
import type { Api } from "../api/client.ts";
import type { SocketFactory } from "../api/events.ts";
import { AppearanceProvider } from "../appearance/AppearanceProvider.tsx";
import type { PaneOf } from "../store/pane.ts";
import { StoreProvider } from "../store/StoreProvider.tsx";
import type { Bridge } from "./bridge.ts";
import { ApiContext, BridgeContext } from "./context.ts";

export interface FrameProps {
  bridge: Bridge;
  api: Api;
  connect: SocketFactory;
  location: { protocol: string; host: string };
  storage?: () => Storage;
}

export function AppFrame({
  bridge,
  api,
  connect,
  location,
  storage,
  pane,
  children,
}: FrameProps & { pane?: PaneOf; children: ReactNode }) {
  const stored = storage === undefined ? {} : { storage };
  return (
    <BridgeContext value={bridge}>
      <ApiContext value={api}>
        <AppearanceProvider {...stored}>
          <StoreProvider
            api={api}
            connect={connect}
            location={location}
            {...(pane === undefined ? {} : { pane })}
            {...stored}
          >
            {children}
          </StoreProvider>
        </AppearanceProvider>
      </ApiContext>
    </BridgeContext>
  );
}
