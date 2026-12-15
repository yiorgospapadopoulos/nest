import { useEffect, useState } from "react";
import { useAppearance } from "../../../appearance/context.ts";
import { deviceStorage } from "../../../store/legacyKeys.ts";
import { AccentChoice, ModeChoice } from "../../../ui/appearance/ThemeChoices.tsx";
import type { LinuxSettings } from "../../bridge.ts";
import { useBridge } from "../../context.ts";
import type { IslandOrder } from "../../island.ts";
import {
  ISLAND_SETTINGS_KEY,
  loadIslandSettings,
  saveIslandSettings,
  type IslandSettings,
} from "../../islandData.ts";
import {
  loadPaneGrid,
  PANE_GRID_KEY,
  savePaneGrid,
  type PaneGrid,
} from "../../layout/workspace.ts";
import { choiceItems } from "../parts1/choices.ts";
import { Dropdown, SettingsRow, SettingsSection, SwitchRow } from "../rows.tsx";

const PANE_GRIDS = ["2x2", "3x3"] as const;
const gridName = (grid: PaneGrid) => grid.replace("x", "×");

const ORDERS = ["newest", "oldest"] as const;
const orderName = (order: IslandOrder) => (order === "newest" ? "Newest first" : "Oldest first");

/** Mode and accent, the pixie pill, and how many panes the workspace builds up to. */
export function AppearancePage() {
  const { appearance, change } = useAppearance();
  return (
    <>
      <SettingsSection title="Theme">
        <SettingsRow label="Mode">
          <ModeChoice
            mode={appearance.theme}
            onChange={(theme) => {
              change({ theme });
            }}
          />
        </SettingsRow>
        <SettingsRow label="Accent colour">
          <AccentChoice
            accent={appearance.accent}
            onChange={(accent) => {
              change({ accent });
            }}
          />
        </SettingsRow>
      </SettingsSection>
      <PillSection />
      <PanesSection />
    </>
  );
}

/** The pixie pill's settings, kept on this device (B114). */
function PillSection() {
  const storage = deviceStorage();
  const [settings, setSettings] = useState<IslandSettings>(() => loadIslandSettings(storage));
  const change = (patch: Partial<IslandSettings>) => {
    const next = { ...settings, ...patch };
    saveIslandSettings(storage, next);
    setSettings(next);
    // The pill window hears the change as a storage event; this window's strip gap needs one too.
    window.dispatchEvent(new StorageEvent("storage", { key: ISLAND_SETTINGS_KEY }));
  };
  return (
    <SettingsSection title="Pixie pill">
      <SwitchRow
        label="Show the pixie pill"
        on={settings.shown}
        onChange={(shown) => {
          change({ shown });
        }}
      />
      <SettingsRow label="Order in the pill">
        <Dropdown
          label="Order in the pill"
          title={orderName(settings.order)}
          items={() =>
            choiceItems(ORDERS, settings.order, orderName, (order) => {
              change({ order });
            })
          }
        />
      </SettingsRow>
      <KeepOnTopRow />
    </SettingsSection>
  );
}

/** The Linux app's own switch, kept by the Tauri side. */
function KeepOnTopRow() {
  const bridge = useBridge();
  const [settings, setSettings] = useState<LinuxSettings | null>(null);
  useEffect(() => {
    let live = true;
    void bridge.settings().then((found) => {
      if (live) setSettings(found);
    });
    return () => {
      live = false;
    };
  }, [bridge]);
  if (settings === null) return null;
  return (
    <SwitchRow
      label="Keep the pixie pill on top"
      help="Runs Nest through XWayland, from the next start"
      on={settings.keepPillOnTop}
      onChange={(keepPillOnTop) => {
        setSettings({ ...settings, keepPillOnTop });
        void bridge.setSettings({ keepPillOnTop }).then(setSettings);
      }}
    />
  );
}

/** How many panes opening chats builds up to, stored on this device (B177.8). */
function PanesSection() {
  const storage = deviceStorage();
  const [grid, setGrid] = useState<PaneGrid>(() => loadPaneGrid(storage));
  const change = (next: PaneGrid) => {
    savePaneGrid(storage, next);
    setGrid(next);
    window.dispatchEvent(new StorageEvent("storage", { key: PANE_GRID_KEY }));
  };
  return (
    <SettingsSection title="Panes">
      <SettingsRow label="Most panes at once">
        <Dropdown
          label="Most panes at once"
          title={gridName(grid)}
          items={() => choiceItems(PANE_GRIDS, grid, gridName, change)}
        />
      </SettingsRow>
    </SettingsSection>
  );
}
