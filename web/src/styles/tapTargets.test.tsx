/// <reference types="node" />
import { readFileSync } from "node:fs";
import { screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { accountList } from "../test/accounts.ts";
import { fakeApi } from "../test/fakeApi.ts";
import {
  detail,
  groupEntry,
  pixie,
  queuedMessage,
  repo,
  review,
  runStatus,
  session,
  team,
} from "../test/fixtures.ts";
import { openPixie, showPixies } from "../test/pixies.ts";
import { renderApp } from "../test/render.tsx";
import { openSettings } from "../test/settings.ts";

// The app's own stylesheets: jsdom has no layout, but it applies their declared sizes.
const SHEETS = [
  ...["base.css", "screens.css", "content.css", "chat.css"].map((name) => `src/styles/${name}`),
  "src/ui/appearance/themeChoices.css",
].map((path) => readFileSync(path, "utf8"));

const styles = SHEETS.map((text) => {
  const style = document.createElement("style");
  style.textContent = text;
  return style;
});

// Attached at the first measurement of each test, after the app got where it is going:
// with them in place every style lookup while it renders matches all of their rules,
// which made these tests slow and flaky under load (jsdom ignores a disabled sheet).
function measuring() {
  if (styles[0]?.isConnected !== true) document.head.append(...styles);
}

afterEach(() => {
  for (const style of styles) style.remove();
});

/** The box a control declares, in CSS pixels. */
function box(element: HTMLElement) {
  measuring();
  const css = getComputedStyle(element);
  const px = (value: string) => Number.parseFloat(value) || 0;
  return {
    width: Math.max(px(css.width), px(css.minWidth)),
    height: Math.max(px(css.height), px(css.minHeight)),
  };
}

/**
 * What a tap reaches: the control's box, or the larger hit area a ::before of its own
 * declares (jsdom has no pseudo-element styles, so the rule is read from the sheet).
 */
function hitBox(element: HTMLElement) {
  const own = box(element);
  const px = (value: string) => Number.parseFloat(value) || 0;
  let width = own.width;
  let height = own.height;
  for (const style of styles) {
    for (const rule of style.sheet?.cssRules ?? []) {
      if (!(rule instanceof CSSStyleRule) || !rule.selectorText.endsWith("::before")) continue;
      if (!element.matches(rule.selectorText.replace(/::before$/, ""))) continue;
      width = Math.max(width, px(rule.style.width), px(rule.style.minWidth));
      height = Math.max(height, px(rule.style.height), px(rule.style.minHeight));
    }
  }
  return { width, height };
}

// Apple's smallest comfortable tap target.
const TAP = 44;

/** Text buttons are as wide as their words; their height is what falls short. */
function reach(control: HTMLElement, sides: "height" | "both" = "both") {
  const hit = hitBox(control);
  const name = control.textContent || (control.getAttribute("aria-label") ?? "");
  expect(hit.height, name).toBeGreaterThanOrEqual(TAP);
  if (sides === "both") expect(hit.width, name).toBeGreaterThanOrEqual(TAP);
}

describe("tap targets", () => {
  it("are at least 44 points in a chat", async () => {
    const chat = session({ state: "running" });
    const api = fakeApi();
    api.repos.mockResolvedValue([repo("todo-ui")]);
    api.sessions.mockImplementation((archived) => Promise.resolve(archived ? [] : [chat]));
    api.session.mockResolvedValue(
      detail({
        ...chat,
        queued: [queuedMessage()],
        background: {
          running: 1,
          completed: 0,
          items: [
            {
              id: "t1",
              kind: "bash",
              name: "npm run dev",
              description: null,
              status: "running",
              started_at: null,
              finished_at: null,
            },
          ],
        },
      }),
    );
    api.uploadAttachment.mockResolvedValue({
      id: "a1",
      filename: "shot.png",
      media_type: "image/png",
      size: 3,
      created_at: "x",
    });
    const { user } = await renderApp({ api });
    await user.click(screen.getByRole("tab", { name: "Chats" }));
    await user.click(screen.getByRole("button", { name: /^Validate contact form,/ }));
    await user.upload(screen.getByLabelText("Attach files"), new File(["x"], "shot.png"));
    await user.type(screen.getByLabelText("Message"), "Next");

    const controls = [
      await screen.findByRole("button", { name: "Remove shot.png" }),
      await screen.findByRole("button", { name: "Remove pending message" }),
      screen.getByRole("button", { name: "Edit pending message" }),
      screen.getByRole("button", { name: "Send" }),
    ];
    for (const control of controls) {
      expect(box(control), control.getAttribute("aria-label") ?? "").toEqual({
        width: TAP,
        height: TAP,
      });
    }
    // A text button: its height is what counts.
    expect(box(screen.getByRole("button", { name: "Send now" })).height).toBe(TAP);
    // The background bar spans the column; its height is what counts.
    expect(box(screen.getByRole("button", { name: "1 running task" })).height).toBe(TAP);
  });

  it("are at least 44 points for a chat's dev server (B108)", async () => {
    const api = fakeApi();
    const status = runStatus({ available: true, command: "npm run dev" });
    api.sessions.mockImplementation((archived) => Promise.resolve(archived ? [] : [session()]));
    api.run.mockResolvedValue(status);
    const { user, push } = await renderApp({ api });
    await user.click(screen.getByRole("tab", { name: "Chats" }));
    await user.click(screen.getByRole("button", { name: /^Validate contact form,/ }));

    const run = await screen.findByRole("button", { name: "Run" });
    expect(hitBox(run).height).toBeGreaterThanOrEqual(TAP);
    push({
      type: "run.changed",
      payload: { folder: "/w/s1", status: { ...status, state: "running", listening: [41020] } },
    });
    expect(hitBox(screen.getByRole("button", { name: "Ports 41020" })).height).toBe(TAP);
    expect(box(screen.getByRole("button", { name: "Stop npm run dev" }))).toEqual({
      width: TAP,
      height: TAP,
    });
  });

  it("are at least 44 points in the search field", async () => {
    const { user } = await renderApp();
    await user.click(screen.getByRole("tab", { name: "Chats" }));
    await user.type(screen.getByRole("searchbox"), "form");

    expect(box(screen.getByRole("button", { name: "Clear search" }))).toEqual({
      width: TAP,
      height: TAP,
    });
  });

  it("are at least 44 points in the pixie list and a pixie call", async () => {
    const tester = pixie({ team_id: "t1" });
    const chat = session();
    const api = fakeApi();
    api.pixies.mockResolvedValue([tester]);
    api.teams.mockResolvedValue([team({ leader_id: tester.id })]);
    api.repos.mockResolvedValue([repo("todo-ui")]);
    api.sessions.mockImplementation((archived) => Promise.resolve(archived ? [] : [chat]));
    api.session.mockResolvedValue(detail(chat));
    api.sessionEvents.mockResolvedValue([
      {
        id: 1,
        session_id: chat.id,
        type: "session.message",
        ts: "x",
        payload: {
          parent_tool_use_id: null,
          blocks: [
            { type: "tool_use", id: "a1", name: "Task", input: { subagent_type: "tester" } },
          ],
        },
      },
    ]);
    const { user } = await renderApp({ api });
    await showPixies(user);

    const controls = [
      screen.getByRole("button", { name: "New team" }),
      screen.getByRole("button", { name: "Actions for team QA" }),
    ];
    for (const control of controls) {
      const size = box(control);
      expect(Math.min(size.width, size.height), control.textContent).toBeGreaterThanOrEqual(TAP);
    }

    // The header spans the column; its height is what counts.
    expect(box(screen.getByRole("button", { name: /^QA/ })).height).toBeGreaterThanOrEqual(TAP);

    await user.click(screen.getByRole("button", { name: "Project: Pixies" }));
    await user.click(screen.getByRole("menuitemradio", { name: /todo-ui/ }));
    await user.click(screen.getByRole("button", { name: /^Validate contact form,/ }));
    for (const control of [
      // Tester leads the team, so its call is the team's (B70).
      await screen.findByRole("button", { name: "Open team QA" }),
      screen.getByRole("button", { name: /working/ }),
    ]) {
      expect(box(control).height).toBeGreaterThanOrEqual(TAP);
    }
  });

  it("are at least 44 points in a chat's tree (B46)", async () => {
    const api = fakeApi();
    api.pixies.mockResolvedValue([pixie()]);
    api.pixieGroups.mockResolvedValue({ s1: [groupEntry()] });
    api.sessions.mockImplementation((archived) => Promise.resolve(archived ? [] : [session()]));
    const { user } = await renderApp({ api });
    await user.click(screen.getByRole("tab", { name: "Chats" }));

    const tree = await screen.findByRole("list", { name: "Working in Validate contact form" });
    for (const control of within(tree).getAllByRole("button")) {
      const size = box(control);
      expect(
        Math.min(size.height, size.width || TAP),
        control.getAttribute("aria-label") ?? "",
      ).toBeGreaterThanOrEqual(TAP);
    }
    expect(box(within(tree).getByRole("button", { name: /^Actions for/ }))).toEqual({
      width: TAP,
      height: TAP,
    });
  });

  it("are at least 44 points on a pixie's details", async () => {
    const api = fakeApi();
    api.repos.mockResolvedValue([repo("web")]);
    await openPixie(api, pixie({ skills: ["review"] }), "Details");

    const controls = [
      screen.getByRole("button", { name: "brook" }),
      screen.getByRole("button", { name: "Colour #E5484D" }),
      screen.getByRole("button", { name: "Custom colour" }),
      screen.getByRole("button", { name: "Remove review" }),
    ];
    for (const control of controls) {
      const { width, height } = box(control);
      expect(
        Math.min(width, height),
        control.getAttribute("aria-label") ?? "",
      ).toBeGreaterThanOrEqual(TAP);
    }
    for (const name of [/^Edit name/, /^Edit slug/, "Add skill", /^Soul/]) {
      expect(box(screen.getByRole("button", { name })).height).toBeGreaterThanOrEqual(TAP);
    }
  });

  it("are at least 44 points on a Needs you row", async () => {
    const api = fakeApi();
    api.approvals.mockResolvedValue([review()]);
    api.sessions.mockImplementation((archived) => Promise.resolve(archived ? [] : [session()]));
    const { user } = await renderApp({ api });

    // A row's chevron and name (B102), then a plain button of the open item.
    const chevron = await screen.findByRole("button", { name: "Show details" });
    reach(chevron);
    reach(screen.getByRole("button", { name: "Validate contact form" }), "height");
    await user.click(chevron);
    reach(await screen.findByRole("button", { name: "Feedback" }), "height");
  });

  it("are at least 44 points in the Chats header", async () => {
    window.history.replaceState(null, "", "/projects");
    await renderApp();

    reach(screen.getByRole("switch", { name: "Show automated chats" }));
    // The project menu and New chat (B102).
    reach(screen.getByRole("button", { name: "Project: todo-ui" }), "height");
    reach(screen.getByRole("button", { name: "New chat in todo-ui" }));
  });

  it("are at least 44 points on the Settings list and the Appearance page", async () => {
    const { user } = await openSettings(null);

    reach(await screen.findByRole("button", { name: "Appearance" }), "height");
    await user.click(screen.getByRole("button", { name: "Appearance" }));
    reach(screen.getByRole("button", { name: "Back to Settings" }), "height");
    for (const name of ["Mode", "Accent colour"]) {
      const choices = within(await screen.findByRole("radiogroup", { name }));
      for (const choice of choices.getAllByRole("radio")) reach(choice);
    }
  });

  it("are at least 44 points on the Accounts page", async () => {
    const api = fakeApi();
    api.accounts.mockResolvedValue({ accounts: accountList() });
    await openSettings("Accounts", { api });
    reach(await screen.findByRole("button", { name: "Banked resets" }), "height");
    reach(screen.getByRole("button", { name: "Add local model" }), "height");
  });

  it("are at least 44 points on the Storage page (B86)", async () => {
    await openSettings("Storage");
    reach(await screen.findByRole("button", { name: "Review large attachments" }), "height");
  });

  it("are at least 44 points for a segmented control's segments", async () => {
    await openSettings("chats");
    reach(await screen.findByRole("button", { name: "Current branch" }), "height");
  });

  it("are at least 44 points on the Usage page (B84, B86)", async () => {
    const { user } = await openSettings("Usage");

    reach(await screen.findByRole("button", { name: "Refresh usage" }), "height");
    reach(screen.getByRole("button", { name: "Week" }), "height");
    reach(screen.getByRole("button", { name: "Previous period" }));
    reach(screen.getByRole("button", { name: "Next period" }));
    reach(screen.getByRole("button", { name: "Details" }), "height");
    await user.click(screen.getByRole("button", { name: "Details" }));
    reach(screen.getByRole("button", { name: "Back to Usage" }), "height");
  });

  it("are at least 44 points for a new chat's place selector", async () => {
    const api = fakeApi();
    api.repos.mockResolvedValue([repo("todo-ui")]);
    const { user } = await renderApp({ api });
    await user.click(screen.getByRole("tab", { name: "Chats" }));
    await user.click(screen.getByRole("button", { name: "New chat in todo-ui" }));

    const place = screen.getByRole("button", { name: /^Where the chat works: / });
    expect(hitBox(place).height).toBeGreaterThanOrEqual(TAP);
  });

  it("are at least 44 points for pixie limits, activity links and cards", async () => {
    const chat = session({ id: "s1", title: "Check the form" });
    const api = fakeApi();
    api.repos.mockResolvedValue([repo("todo-ui")]);
    api.sessions.mockImplementation((archived) => Promise.resolve(archived ? [] : [chat]));
    api.session.mockResolvedValue(detail({ ...chat, id: "pc", pixie_id: "p1" }));
    api.sessionEvents.mockResolvedValue([
      {
        id: 1,
        session_id: "pc",
        type: "pixie.card",
        ts: "x",
        payload: { kind: "session", session_id: "s1" },
      },
    ]);
    api.pixieActivity.mockResolvedValue([
      { id: 1, ts: "2026-10-14T10:00:00Z", tool: "nudge", session_id: "s1", summary: "Nudged" },
    ]);
    const { user } = await openPixie(api, pixie({ chat_session_id: "pc" }));

    const open = within(await screen.findByRole("group", { name: /^Chat:/ })).getByRole("button", {
      name: "Open",
    });
    expect(hitBox(open).height).toBeGreaterThanOrEqual(TAP);
    expect(hitBox(open).width).toBeGreaterThanOrEqual(TAP);

    await user.click(screen.getByRole("tab", { name: "Details" }));
    for (const name of ["Running chats at once", "New chats per day"]) {
      for (const step of within(screen.getByRole("group", { name })).getAllByRole("button")) {
        expect(box(step)).toEqual({ width: TAP, height: TAP });
      }
    }
    await user.click(screen.getByRole("button", { name: /^Activity/ }));
    const link = await screen.findByRole("button", { name: "Check the form" });
    expect(box(link).height).toBeGreaterThanOrEqual(TAP);
  });
});
