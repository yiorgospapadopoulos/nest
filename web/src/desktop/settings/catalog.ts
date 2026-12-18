// The Settings pages in their groups and what their rows are called, for the sidebar's
// search, as NestKit's SettingsCatalog.swift (B81, B177.8.9).
import { CHATS_SWITCH, PIXIES_SWITCH } from "../../screens/chat/useComputer.ts";
import { COMPACT_AT_TITLE, SANDBOX_TITLE } from "../../screens/chat/options.ts";
import { HABIT_USAGE_LABEL } from "../../screens/pixies/options.ts";
import {
  KEEP_AWAKE_TITLE,
  STARTED_CHATS_TITLE,
  SUGGESTED_REPLIES_TITLE,
} from "../../screens/settings/choices.ts";
import { NOTIFY_TOGGLES } from "../notifications.ts";
import { SHORTCUT_GROUPS, SHORTCUTS } from "../layout/shortcuts.ts";

export const GROUPS = [
  { title: "App", pages: ["general", "appearance", "notifications", "shortcuts"] },
  {
    title: "Agents",
    pages: ["accounts", "usage", "chats", "pixies", "permissions", "tools"],
  },
  { title: "Connections", pages: ["devices", "apps"] },
  { title: "Nest", pages: ["storage", "about"] },
] as const;

type ListedPage = (typeof GROUPS)[number]["pages"][number];

// Performance opens from About Nest, and the list shows it only to a search that finds it.
export type FixedPage = ListedPage | "performance";

export const FIXED_PAGES: readonly ListedPage[] = GROUPS.flatMap((group) => [...group.pages]);

/** A page of Settings: a fixed one, a project's, or Add project. */
export type SettingsPlace = { page: FixedPage | "addProject" } | { project: string };

/** What `openSettings` opens: a page, a project's page, or General when neither is given. */
export interface SettingsTarget {
  page?: FixedPage | "addProject";
  project?: string;
}

export function placeOf(target: SettingsTarget | undefined): SettingsPlace {
  if (target?.project !== undefined) return { project: target.project };
  return { page: target?.page ?? "general" };
}

export function samePlace(a: SettingsPlace, b: SettingsPlace): boolean {
  return "project" in a
    ? "project" in b && a.project === b.project
    : "page" in b && a.page === b.page;
}

const TITLES: Record<FixedPage | "addProject", string> = {
  general: "General",
  appearance: "Appearance",
  notifications: "Notifications",
  shortcuts: "Keyboard shortcuts",
  accounts: "Accounts",
  usage: "Usage",
  chats: "Chats",
  pixies: "Pixies",
  permissions: "Permissions",
  tools: "Instructions and tools",
  devices: "Devices",
  apps: "Other apps",
  storage: "Storage",
  about: "About Nest",
  performance: "Performance",
  addProject: "Add project",
};

export function placeTitle(place: SettingsPlace): string {
  return "project" in place ? place.project : TITLES[place.page];
}

const WORKTREES = [
  "Worktrees folder",
  "Branch name prefix",
  "Check out submodules",
  "Remove merged worktrees",
];

const LABELS: Record<FixedPage | "addProject" | "project", readonly string[]> = {
  general: [
    KEEP_AWAKE_TITLE,
    "Default editor",
    "Voice input",
    "Open the Nest window when I log in",
  ],
  appearance: [
    "Mode",
    "Auto",
    "Light",
    "Dark",
    "Accent colour",
    "Pixie pill",
    "Show the pixie pill",
    "Order in the pill",
    "Newest first",
    "Oldest first",
    "Keep the pixie pill on top",
    "Panes",
    "Most panes at once",
    "2×2",
    "3×3",
  ],
  notifications: [
    "Needs you",
    "Progress",
    ...NOTIFY_TOGGLES.map((t) => t.title),
    "Reports that reach the phone",
    "Usage limits",
    "Warn me at",
    "Also as a notification",
    "Phone push",
    "Quiet hours",
    "Test notification",
    "Sound",
    "Send to ntfy",
    "Server",
    "Topic",
    "Link address",
  ],
  shortcuts: [
    "Restore defaults",
    ...SHORTCUT_GROUPS.map((g) => g.title),
    ...Object.values(SHORTCUTS).map((s) => s.title),
  ],
  accounts: [
    "Claude",
    "Codex",
    "Other engines",
    "Local models",
    "Ollama",
    "LM Studio",
    "GitHub",
    "Sign in",
    "Sign out",
    "Add key",
    "Check again",
    "Claude Code",
    "Install for the terminal",
  ],
  usage: [
    "Limits",
    "5 hour",
    "Weekly",
    "Refresh",
    "Check limits",
    "Day",
    "Week",
    "Month",
    "Year",
    "Subagents",
    "Top bar shows",
  ],
  chats: [
    "Model",
    "Thinking",
    "Permission mode",
    "Work in",
    COMPACT_AT_TITLE,
    "Message box",
    SUGGESTED_REPLIES_TITLE,
    "Archive chats idle for",
    "Show automated chats",
    "Worktrees",
    ...WORKTREES,
    "Stuck chats",
    "Waiting on a prompt",
    "No new output",
    "Same call repeated",
  ],
  pixies: [
    "Pause all habits",
    "New pixies start with",
    "Model",
    "Autonomy",
    "Project files",
    "Limits",
    HABIT_USAGE_LABEL,
    "Chats running at once",
    "Chats started per day",
  ],
  permissions: [
    "Push and open pull requests on their own",
    "Apps on this computer",
    CHATS_SWITCH,
    PIXIES_SWITCH,
    "Accessibility for Nest Computer",
    "Screen Recording for Nest",
    "iOS Simulator",
    "Android Emulator",
    "Shared browser",
    SANDBOX_TITLE,
    STARTED_CHATS_TITLE,
    "Artifact pages may ask Claude",
  ],
  tools: [
    "Instructions",
    "AGENTS.md",
    "CLAUDE.md",
    "Skills",
    "New skill",
    "MCP servers",
    "Add server",
    "Claude",
    "Codex",
    "Uses shared",
    "Copy to Shared",
    "Plugins",
    "Browse",
    "Marketplaces",
    "Connectors",
    "Hooks",
    "Subagents",
    "Slash commands",
    "Permission rules",
    "Settings file",
    "Rules",
    "config.toml",
  ],
  devices: ["Pair a device", "Revoke", "Phone", "iPhone", "Android"],
  apps: [
    "Claude Code",
    "Codex",
    "Other MCP apps",
    "nest command",
    "Access",
    "Read only",
    "Read and message",
    "Full",
  ],
  storage: [
    "Space used",
    "Attachments",
    "Artifacts",
    "Nest itself",
    "Chats",
    "Engines",
    "Backups",
    "Logs",
    "Other",
    "Clean up",
    "Large attachments",
  ],
  about: [
    "Version",
    "Update",
    "Undo update",
    "What's new",
    "Release notes",
    "Report a bug",
    "Restart Nest",
    "Rebuild the search index",
    "Check setup",
    "Performance",
    "Uninstall Nest",
  ],
  performance: [
    "Run all",
    "Clear old runs",
    "Context cost",
    "Turn speed and cache",
    "Load speed",
    "Waiting on you",
    "Activity",
    "What changed",
    "Pixies",
    "Subagents",
    "Reliability",
    "Engines",
    "Mac app",
    "Daemon",
    "Worktrees",
    "Quality gates",
  ],
  project: [
    "General",
    "Folder",
    "Kind",
    "Default branch",
    "Push to",
    "Tab icon",
    "Sprite",
    "Colour",
    "Remove from Nest",
    "Chats and worktrees",
    "Work in",
    "Linked files",
    "Setup commands",
    "Setup time limit",
    ...WORKTREES,
    "Artifacts",
    "Saved in this project",
    "Instructions and tools",
    "Instructions",
    "Project skills",
    "MCP servers",
    ".mcp.json",
    "Triggers",
  ],
  addProject: ["Folder", "Add"],
};

/** What the page's rows are called, for the search field. */
export function placeLabels(place: SettingsPlace): readonly string[] {
  return LABELS["project" in place ? "project" : place.page];
}

/**
 * Whether the page's title or one of its rows contains the query, ignoring case and
 * surrounding spaces; an empty query matches every page.
 */
export function matches(place: SettingsPlace, query: string): boolean {
  const words = query.trim().toLowerCase();
  if (words === "") return true;
  return [placeTitle(place), ...placeLabels(place)].some((label) =>
    label.toLowerCase().includes(words),
  );
}

export interface ListedGroup {
  title: string;
  places: SettingsPlace[];
}

/**
 * The sidebar's groups, then each project and Add project, as the query leaves them; a
 * group with nothing left goes.
 */
export function listed(projects: readonly string[], query: string): ListedGroup[] {
  const groups: ListedGroup[] = GROUPS.map(({ title, pages }) => ({
    title,
    places: pages.map((page) => ({ page })),
  }));
  if (query.trim() !== "") groups.at(-1)?.places.push({ page: "performance" });
  groups.push({
    title: "Projects",
    places: [...projects.map((project) => ({ project })), { page: "addProject" }],
  });
  return groups
    .map(({ title, places }) => ({
      title,
      places: places.filter((place) => matches(place, query)),
    }))
    .filter((group) => group.places.length > 0);
}

// The tabs of a project's page; a plain folder has no triggers.
export const PROJECT_TABS = [
  "General",
  "Chats and worktrees",
  "Instructions and tools",
  "Triggers",
] as const;

export type ProjectTab = (typeof PROJECT_TABS)[number];

export function projectTabs(git: boolean): ProjectTab[] {
  return PROJECT_TABS.filter((tab) => git || tab !== "Triggers");
}
