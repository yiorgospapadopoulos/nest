import { lazyScreen, preloadWhenIdle } from "../ui/lazyScreen.ts";

// The window's heavy parts, each loaded when it first shows (B177.8.17). Import them from
// here: a direct import would bring the code back into the window's first load.

export const TerminalPane = lazyScreen(
  () => import("./shell/TerminalPane.tsx").then((m) => m.TerminalPane),
  null,
);
export const SettingsView = lazyScreen(() =>
  import("./settings/SettingsView.tsx").then((m) => m.SettingsView),
);
export const SetupGuide = lazyScreen(() =>
  import("./setup/SetupGuide.tsx").then((m) => m.SetupGuide),
);
export const ArtifactsView = lazyScreen(() =>
  import("./artifacts/ArtifactsView.tsx").then((m) => m.ArtifactsView),
);
export const PixieList = lazyScreen(() =>
  import("./pixies/PixieList.tsx").then((m) => m.PixieList),
);
export const PixiePane = lazyScreen(() =>
  import("./pixies/PixiePane.tsx").then((m) => m.PixiePane),
);
export const PixiePages = lazyScreen(() =>
  import("./pixies/PixiePages.tsx").then((m) => m.PixiePages),
);
export const NewPixieSheet = lazyScreen(
  () => import("./pixies/NewPixieSheet.tsx").then((m) => m.NewPixieSheet),
  null,
);

/** Gets the parts likely to be opened ready; the terminal and the guide wait until asked. */
export function preloadScreens(): () => void {
  return preloadWhenIdle([
    PixieList,
    PixiePane,
    PixiePages,
    SettingsView,
    ArtifactsView,
    NewPixieSheet,
  ]);
}
