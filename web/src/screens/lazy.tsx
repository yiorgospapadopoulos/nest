import { lazyScreen, preloadWhenIdle } from "../ui/lazyScreen.ts";
import { ScreenWait } from "../ui/ScreenWait.tsx";

// The phone app's screens, each loaded when it first shows (B177.8.17). Import them from
// here: a direct import would bring the code back into the app's first load.

// A chat covers the tabs, so its wait does as well.
const CHAT_WAIT = (
  <section className="push" aria-label="Loading">
    <ScreenWait />
  </section>
);

export const Inbox = lazyScreen(() => import("./inbox/Inbox.tsx").then((m) => m.Inbox));
export const ChatView = lazyScreen(
  () => import("./chat/ChatView.tsx").then((m) => m.ChatView),
  CHAT_WAIT,
);
export const PixieView = lazyScreen(
  () => import("./pixies/PixieView.tsx").then((m) => m.PixieView),
  CHAT_WAIT,
);
export const PixieSection = lazyScreen(() =>
  import("./pixies/PixieSection.tsx").then((m) => m.PixieSection),
);
export const Settings = lazyScreen(() => import("./settings/Settings.tsx").then((m) => m.Settings));

/** Gets every screen ready once the app has settled. */
export function preloadScreens(): () => void {
  return preloadWhenIdle([ChatView, Inbox, PixieSection, PixieView, Settings]);
}
