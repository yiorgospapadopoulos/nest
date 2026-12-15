// @vitest-environment node
import { describe, expect, it } from "vitest";
import { listed, matches, placeTitle, projectTabs, type SettingsPlace } from "./catalog.ts";

const names = (projects: string[], query: string) =>
  listed(projects, query).map(({ title, places }) => [title, places.map(placeTitle)]);

describe("the settings catalog", () => {
  it("groups the pages, then the projects", () => {
    expect(names(["demo-shop"], "")).toEqual([
      ["App", ["General", "Appearance", "Notifications", "Keyboard shortcuts"]],
      ["Agents", ["Accounts", "Usage", "Chats", "Pixies", "Permissions", "Instructions and tools"]],
      ["Connections", ["Devices", "Other apps"]],
      ["Nest", ["Storage", "About Nest"]],
      ["Projects", ["demo-shop", "Add project"]],
    ]);
  });

  it("keeps only the groups a search finds something in", () => {
    expect(names(["demo-shop", "notes"], "notes")).toEqual([
      ["Nest", ["About Nest"]],
      ["Projects", ["notes"]],
    ]);
    expect(names(["demo-shop"], "default branch")).toEqual([["Projects", ["demo-shop"]]]);
    expect(names(["demo-shop"], "  ")).toEqual(names(["demo-shop"], ""));
  });

  it("shows Performance only to a search that finds it", () => {
    expect(names([], "turn speed")).toEqual([["Nest", ["Performance"]]]);
  });

  // Rows that moved to another page (B177.8.9) are found where they are now.
  it.each([
    ["push and open", "permissions", "pixies"],
    ["sandbox", "permissions", "chats"],
    ["warn me at", "notifications", "usage"],
    ["stuck chats", "chats", "notifications"],
    ["archive chats", "chats", "storage"],
    ["install for the terminal", "accounts", "tools"],
  ] as const)("finds %s on %s", (query, page, before) => {
    expect(matches({ page }, query)).toBe(true);
    expect(matches({ page: before }, query)).toBe(false);
  });

  it("gives a plain folder no Triggers tab", () => {
    const project: SettingsPlace = { project: "x" };
    expect(matches(project, ".mcp.json")).toBe(true);
    expect(projectTabs(true)).toContain("Triggers");
    expect(projectTabs(false)).not.toContain("Triggers");
  });
});
