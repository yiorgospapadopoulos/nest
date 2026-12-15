import { useEffect, useState, type ReactNode } from "react";
import { useStore } from "../../store/context.ts";
import { connectionLost } from "../../store/updates.ts";
import { Icon } from "../../ui/Icon.tsx";
import { ProjectMark } from "../shell/bits.tsx";
import { useShell } from "../shell/context.ts";
import { Button } from "../ui/controls.tsx";
import { listed, placeTitle, samePlace, type FixedPage, type SettingsPlace } from "./catalog.ts";
import { AboutPage } from "./pages/AboutPage.tsx";
import { AccountsPage } from "./pages/AccountsPage.tsx";
import { AddProjectPage } from "./pages/AddProjectPage.tsx";
import { AppearancePage } from "./pages/AppearancePage.tsx";
import { AppsPage } from "./pages/AppsPage.tsx";
import { ChatsPage } from "./pages/ChatsPage.tsx";
import { DevicesPage } from "./pages/DevicesPage.tsx";
import { GeneralPage } from "./pages/GeneralPage.tsx";
import { NotificationsPage } from "./pages/NotificationsPage.tsx";
import { PerformancePage } from "./pages/PerformancePage.tsx";
import { PermissionsPage } from "./pages/PermissionsPage.tsx";
import { PixiesPage } from "./pages/PixiesPage.tsx";
import { ProjectPage } from "./pages/ProjectPage.tsx";
import { ShortcutsPage } from "./pages/ShortcutsPage.tsx";
import { StoragePage } from "./pages/StoragePage.tsx";
import { ToolsPage } from "./pages/ToolsPage.tsx";
import { UsagePage } from "./pages/UsagePage.tsx";
import { HeaderSlotContext } from "./headerSlot.ts";
import "./settings.css";

const PAGES: Record<FixedPage | "addProject", () => ReactNode> = {
  general: () => <GeneralPage />,
  appearance: () => <AppearancePage />,
  notifications: () => <NotificationsPage />,
  shortcuts: () => <ShortcutsPage />,
  accounts: () => <AccountsPage />,
  usage: () => <UsagePage />,
  chats: () => <ChatsPage />,
  pixies: () => <PixiesPage />,
  permissions: () => <PermissionsPage />,
  tools: () => <ToolsPage />,
  devices: () => <DevicesPage />,
  apps: () => <AppsPage />,
  storage: () => <StoragePage />,
  about: () => <AboutPage />,
  performance: () => <PerformancePage />,
  addProject: () => <AddProjectPage />,
};

/** A project's tile beside its name, and a plus for Add project; no page has an icon. */
function PlaceMark({ place }: { place: SettingsPlace }) {
  const { state } = useStore();
  if ("project" in place) {
    return (
      <ProjectMark
        name={place.project}
        repo={state.repos.find((r) => r.name === place.project)}
        size={14}
      />
    );
  }
  return place.page === "addProject" ? <Icon name="plus" /> : null;
}

const placeKey = (place: SettingsPlace) =>
  "project" in place ? `project:${place.project}` : place.page;

/**
 * What the Settings panel shows, as the Mac's SettingsView (SettingsPanel.swift): a sidebar
 * with the search field, the pages in their groups and the projects, and a line while the
 * Nest service does not answer; beside it the page's header and its body.
 */
export function SettingsView() {
  const { state, actions } = useStore();
  const lost = connectionLost(state);
  const shell = useShell();
  const [query, setQuery] = useState("");
  // Where a page puts its own controls in the header.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const asked = shell.settings ?? { page: "general" };
  // A removed project's page falls back to General.
  const place: SettingsPlace =
    "project" in asked && !state.repos.some((r) => r.name === asked.project)
      ? { page: "general" }
      : asked;

  useEffect(() => {
    void actions.loadAccount();
    void actions.loadChoices();
    void actions.loadSettings();
  }, [actions]);

  const groups = listed(
    state.repos.map((r) => r.name),
    query,
  );
  const open = (entry: SettingsPlace) => {
    shell.openSettings("project" in entry ? { project: entry.project } : entry);
  };
  const repo = "project" in place ? state.repos.find((r) => r.name === place.project) : undefined;
  const inPerformance = "page" in place && place.page === "performance";

  const item = (entry: SettingsPlace) => {
    const on =
      samePlace(entry, place) || (inPerformance && "page" in entry && entry.page === "about");
    return (
      <button
        key={placeKey(entry)}
        className={on ? "dks-item on" : "dks-item"}
        aria-current={on ? "page" : undefined}
        onClick={() => {
          open(entry);
        }}
      >
        <PlaceMark place={entry} />
        <span className="dks-itemt">{placeTitle(entry)}</span>
      </button>
    );
  };

  return (
    <div className="dks" role="region" aria-label="Settings">
      <nav className="dks-side" aria-label="Settings pages">
        <label className="dks-search">
          <Icon name="search" />
          <input
            placeholder="Search"
            aria-label="Search settings"
            value={query}
            spellCheck={false}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
          />
        </label>
        <div className="dks-list">
          {groups.map((group) => (
            <section key={group.title} aria-label={group.title}>
              <h2 className="dks-group">{group.title}</h2>
              {group.places.map(item)}
            </section>
          ))}
          {groups.length === 0 && <p className="dks-group">No matches</p>}
        </div>
        {lost && (
          <div className="dks-foot">
            <i />
            Nest service not connected
          </div>
        )}
      </nav>
      <section className="dks-detail" aria-label={placeTitle(place)}>
        <header className="dks-head">
          {inPerformance && (
            <Button
              kind="plain"
              iconOnly
              aria-label="Back to About Nest"
              onClick={() => {
                open({ page: "about" });
              }}
            >
              <Icon name="chevl" />
            </Button>
          )}
          {"project" in place && <PlaceMark place={place} />}
          <h1>{placeTitle(place)}</h1>
          <span className="dks-headslot" ref={setSlot} />
          <Button kind="plain" iconOnly aria-label="Close settings" onClick={shell.closeSettings}>
            <Icon name="x" />
          </Button>
        </header>
        <div className="dks-body" key={placeKey(place)}>
          <div className="dks-page">
            <HeaderSlotContext value={slot}>
              {"project" in place
                ? repo !== undefined && <ProjectPage key={repo.name} repo={repo} />
                : PAGES[place.page]()}
            </HeaderSlotContext>
          </div>
        </div>
      </section>
    </div>
  );
}
