// Archived and Goals draw their rows in batches: a long list must not mount at once.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "../../api/types.ts";
import type { Actions } from "../../store/actions.ts";
import { ProvideStore } from "../../store/ProvideStore.tsx";
import { initialState, type State } from "../../store/state.ts";
import { fakeApi } from "../../test/fakeApi.ts";
import { repo, session } from "../../test/fixtures.ts";
import { browserBridge } from "../bridge.ts";
import { ApiContext, BridgeContext } from "../context.ts";
import { ProjectState } from "../layout/project.ts";
import { ShellContext, type Shell } from "./context.ts";
import { EMPTY_DESK } from "./desk.ts";
import { RightPanel } from "./RightPanel.tsx";
import { Sidebar } from "./Sidebar.tsx";

const TOTAL = 95;

/** The observers alive now, so a test can bring the end of the list near. */
const watching = new Set<() => void>();

class FakeObserver {
  private readonly reach: () => void;
  constructor(callback: IntersectionObserverCallback) {
    this.reach = () => {
      callback(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        this as unknown as IntersectionObserver,
      );
    };
  }
  observe() {
    watching.add(this.reach);
  }
  disconnect() {
    watching.delete(this.reach);
  }
}

const scrollToEnd = () => {
  act(() => {
    for (const reach of [...watching]) reach();
  });
};

function archive(project: string): Record<string, Session> {
  const chats = Array.from({ length: TOTAL }, (_, i) =>
    session({
      id: `${project}-${String(i)}`,
      repo: project,
      title: `Old chat ${String(i)}`,
      archived_at: "2026-01-01T00:00:00Z",
    }),
  );
  return Object.fromEntries(chats.map((chat) => [chat.id, chat]));
}

function setup(sessions = { ...archive("todo-ui"), ...archive("map-viewer") }) {
  const state: State = {
    ...initialState,
    repos: [repo("todo-ui"), repo("map-viewer")],
    sessions,
    archivedLoaded: true,
  };
  const actions = {
    onEvent: () => () => undefined,
    loadArchived: vi.fn(),
    loadChoices: vi.fn(),
    loadGoals: vi.fn(),
    refreshRepo: vi.fn().mockResolvedValue(undefined),
  } as unknown as Actions;
  const tree = (project: string) => {
    const shell = {
      desk: { ...EMPTY_DESK, tabs: { open: [project], current: project, last: project } },
      project,
      repo: repo(project),
      state: new ProjectState(),
      update: vi.fn(),
      openPane: vi.fn(),
    } as unknown as Shell;
    return (
      <BridgeContext value={browserBridge({ search: "" }, null)}>
        <ApiContext value={fakeApi()}>
          <ProvideStore value={{ state, actions, address: "127.0.0.1:8765" }}>
            <ShellContext value={shell}>
              <Sidebar />
              <RightPanel />
            </ShellContext>
          </ProvideStore>
        </ApiContext>
      </BridgeContext>
    );
  };
  const { rerender } = render(tree("todo-ui"));
  return {
    show: (project: string) => {
      rerender(tree(project));
    },
  };
}

const header = () => screen.getByRole("button", { name: `Archived, ${String(TOTAL)}` });
const rows = () =>
  within(screen.getByRole("region", { name: "Archived" })).queryAllByRole("button", {
    name: /^Old chat/,
  }).length;

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", FakeObserver);
});
afterEach(() => {
  vi.unstubAllGlobals();
  watching.clear();
});

describe("the Archived group", () => {
  afterEach(() => {
    // Which projects are folded open outlives the sidebar.
    for (const open of screen.queryAllByRole("button", { name: /^Archived/, expanded: true })) {
      fireEvent.click(open);
    }
  });

  it("mounts nothing while closed and only a first batch when opened", () => {
    setup();
    expect(rows()).toBe(0);
    fireEvent.click(header());
    expect(rows()).toBe(40);
    expect(header()).toHaveTextContent(String(TOTAL));
  });

  it("adds a batch each time the end comes near, until every chat shows", () => {
    setup();
    fireEvent.click(header());
    scrollToEnd();
    expect(rows()).toBe(80);
    scrollToEnd();
    expect(rows()).toBe(TOTAL);
    expect(watching.size).toBe(0);
  });

  it("starts over when closed and opened again", () => {
    setup();
    fireEvent.click(header());
    scrollToEnd();
    fireEvent.click(header());
    expect(rows()).toBe(0);
    fireEvent.click(header());
    expect(rows()).toBe(40);
  });

  it("keeps each project's own fold and starts over on a project switch", () => {
    const { show } = setup();
    fireEvent.click(header());
    scrollToEnd();
    show("map-viewer");
    expect(rows()).toBe(0);
    show("todo-ui");
    expect(rows()).toBe(40);
  });
});

it("draws a project's goals a few chats at a time, under the count of them all", () => {
  const working = Array.from({ length: 25 }, (_, i) =>
    session({ id: `g${String(i)}`, title: `Goal ${String(i)}`, state: "running" }),
  );
  setup(Object.fromEntries(working.map((chat) => [chat.id, chat])));
  const goals = within(screen.getByRole("region", { name: "Goals" }));
  const shown = () => goals.getAllByRole("article").length;
  expect(goals.getByRole("button", { name: "Goals, 25" })).toBeInTheDocument();
  expect(shown()).toBe(10);
  scrollToEnd();
  expect(shown()).toBe(20);
  scrollToEnd();
  expect(shown()).toBe(25);
});
