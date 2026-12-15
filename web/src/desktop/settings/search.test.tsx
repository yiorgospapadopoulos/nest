// The sidebar's search filters the pages, leaves the open page where it is, and knows every
// row the pages draw.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { fakeApi } from "../../test/fakeApi.ts";
import { socketFactory } from "../../test/fakeSocket.ts";
import { memoryStorage } from "../../test/render.tsx";
import { browserBridge } from "../bridge.ts";
import { DesktopApp } from "../DesktopApp.tsx";
import { SettingsView } from "../screens.ts";
import { FIXED_PAGES, matches, placeTitle } from "./catalog.ts";

beforeAll(SettingsView.preload);

beforeAll(() => {
  // jsdom has none; the workspace measures itself with one.
  globalThis.ResizeObserver = class {
    observe() {
      return undefined;
    }
    unobserve() {
      return undefined;
    }
    disconnect() {
      return undefined;
    }
  };
});

async function openSettings() {
  const storage = memoryStorage();
  render(
    <DesktopApp
      bridge={browserBridge({ search: "" }, null)}
      api={fakeApi()}
      connect={socketFactory().connect}
      location={{ protocol: "http:", host: "127.0.0.1:8765" }}
      storage={() => storage}
    />,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
  return within(screen.getByRole("navigation", { name: "Settings pages" }));
}

// Rows named by what is there: the sample's skills, servers and device, and the version.
const NAMED_BY_DATA = ["review", "docs", "Files", "MacBook Airthis one", "Nest 0.1.0"];

describe("the settings search", { timeout: 20_000 }, () => {
  it("filters the pages and keeps the open page", async () => {
    const pages = await openSettings();
    fireEvent.change(screen.getByRole("textbox", { name: "Search settings" }), {
      target: { value: "accent" },
    });
    expect(pages.getByRole("button", { name: "Appearance" })).toBeInTheDocument();
    expect(pages.queryByRole("button", { name: "General" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "General" })).toBeInTheDocument();
  });

  it("knows every row of every page", async () => {
    const pages = await openSettings();
    const unknown: string[] = [];
    for (const page of FIXED_PAGES) {
      fireEvent.click(pages.getByRole("button", { name: placeTitle({ page }) }));
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      for (const label of document.querySelectorAll(".dks-row > .dks-lab > span")) {
        // A row with a warning under its name is called by the name.
        const name = label.querySelector(".dksp-risk")?.firstChild?.textContent;
        const text = name ?? label.textContent;
        if (!matches({ page }, text) && !NAMED_BY_DATA.includes(text))
          unknown.push(`${page}: ${text}`);
      }
    }
    expect(unknown).toEqual([]);
  });
});
