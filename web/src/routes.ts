// App paths, so notifications can open an item and a reload lands where the user was:
// /inbox, /projects, /settings, /settings/<page>, /settings/projects/<project>,
// /settings/usage/details (the usage breakdown, B84; its old /settings/agents/usage still
// opens it, B86), /chat/<session id> and /pixie/<pixie id>. /account, the Settings tab's old
// name, still opens Settings (B81), and a page's old name still opens it (B177.8.9).

export type Tab = "inbox" | "projects" | "settings";

// The Settings pages in their groups, as the desktop's and the Mac's (B177.8.9), which also
// have Keyboard shortcuts.
export const SETTINGS_GROUPS = [
  { title: "App", pages: ["general", "appearance", "notifications"] },
  { title: "Agents", pages: ["accounts", "usage", "chats", "pixies", "permissions", "tools"] },
  { title: "Connections", pages: ["devices", "apps"] },
  { title: "Nest", pages: ["storage", "about"] },
] as const;

type ListedPage = (typeof SETTINGS_GROUPS)[number]["pages"][number];

// Performance is not in the list: About Nest opens it.
export type SettingsPageId = ListedPage | "performance";

export const SETTINGS_PAGES: readonly SettingsPageId[] = [
  ...SETTINGS_GROUPS.flatMap((group): readonly ListedPage[] => group.pages),
  "performance",
];

const OLD_PAGES: Partial<Record<string, SettingsPageId>> = {
  agents: "chats",
  computer: "permissions",
  terminal: "apps",
  configuration: "tools",
  extensions: "tools",
  features: "about",
};

// A Settings page, a project's page in Settings, or the usage breakdown under Usage.
export type SettingsPage = { page: SettingsPageId } | { project: string } | { detail: "usage" };

export interface Route {
  tab: Tab;
  // The session open full screen, if any.
  chat: string | null;
  // Or the pixie whose page is open (D072).
  pixie?: string;
  // The Settings page open, on the Settings tab.
  settings?: SettingsPage;
}

const TABS: readonly string[] = ["inbox", "projects", "settings"];
const INBOX: Route = { tab: "inbox", chat: null };

function decoded(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}

function settingsRoute(rest: string[]): Route {
  const [first, second, ...more] = rest;
  if (first === undefined) return { tab: "settings", chat: null };
  if (first === "projects" && second !== undefined && second !== "" && more.length === 0) {
    const project = decoded(second);
    return project === null ? INBOX : { tab: "settings", chat: null, settings: { project } };
  }
  const details =
    (first === "usage" && second === "details") || (first === "agents" && second === "usage");
  if (details && more.length === 0) {
    return { tab: "settings", chat: null, settings: { detail: "usage" } };
  }
  const page = SETTINGS_PAGES.find((id) => id === first) ?? OLD_PAGES[first];
  return page !== undefined && second === undefined
    ? { tab: "settings", chat: null, settings: { page } }
    : INBOX;
}

export function parseRoute(path: string): Route {
  const [, first = "", second, ...rest] = path.split("/");
  if ((first === "chat" || first === "pixie") && second && rest.length === 0) {
    const id = decoded(second);
    if (id === null) return INBOX;
    // A chat or a pixie opens over the projects tab, where going back makes sense.
    return first === "chat"
      ? { tab: "projects", chat: id }
      : { tab: "projects", chat: null, pixie: id };
  }
  if (first === "settings") return settingsRoute(second === undefined ? [] : [second, ...rest]);
  if (first === "account" && second === undefined) return { tab: "settings", chat: null };
  return {
    tab: TABS.includes(first) && second === undefined ? (first as Tab) : "inbox",
    chat: null,
  };
}

export function routePath({ tab, chat, pixie, settings }: Route): string {
  if (pixie !== undefined) return `/pixie/${encodeURIComponent(pixie)}`;
  if (chat !== null) return `/chat/${encodeURIComponent(chat)}`;
  if (tab === "settings" && settings !== undefined) {
    if ("detail" in settings) return "/settings/usage/details";
    return "page" in settings
      ? `/settings/${settings.page}`
      : `/settings/projects/${encodeURIComponent(settings.project)}`;
  }
  return `/${tab}`;
}
