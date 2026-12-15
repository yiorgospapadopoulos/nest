// While a reply streams, no row of any chat on screen draws again (B177.8.2), and the
// daemon is told which chats are on screen.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { memo, type ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import type { NestEvent } from "../../api/types.ts";
import { fakeApi } from "../../test/fakeApi.ts";
import { socketFactory } from "../../test/fakeSocket.ts";
import { detail, event, repo, session } from "../../test/fixtures.ts";
import { memoryStorage } from "../../test/render.tsx";
import { browserBridge } from "../bridge.ts";
import { DesktopApp } from "../DesktopApp.tsx";
import { ProjectState } from "../layout/project.ts";
import { EMPTY_DESK, saveDesk } from "../shell/desk.ts";

const drawn = vi.hoisted(() => [] as string[]);
vi.mock("./Rows.tsx", async (original) => {
  const real = await original<typeof import("./Rows.tsx")>();
  const { useAgentLive, useRows, useRowsData } = await import("./rowsContext.ts");
  // Reads what the real row reads, so a context that changes shows here too.
  const Counted = memo(function Counted(props: ComponentProps<typeof real.TranscriptRow>) {
    const rows = useRows();
    useRowsData();
    useAgentLive();
    drawn.push(`${rows.chat}:${props.item.key}`);
    return <real.TranscriptRow {...props} />;
  });
  return { ...real, TranscriptRow: Counted };
});

// jsdom lays nothing out: the workspace is 1200 by 800, told once it is observed.
const size = (el: Element) =>
  el.classList.contains("dk-work") ? { width: 1200, height: 800 } : { width: 400, height: 300 };
class Sizes {
  private readonly callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }
  observe(target: Element): void {
    const { width, height } = size(target);
    const entry = { target, borderBoxSize: [{ blockSize: height, inlineSize: width }] };
    this.callback([entry as unknown as ResizeObserverEntry], this);
  }
  unobserve(): void {
    // Sizes never change here.
  }
  disconnect(): void {
    // Nothing to let go of.
  }
}
vi.stubGlobal("ResizeObserver", Sizes);
for (const [name, side] of [
  ["clientWidth", "width"],
  ["clientHeight", "height"],
] as const) {
  Object.defineProperty(HTMLElement.prototype, name, {
    configurable: true,
    get(this: HTMLElement) {
      return size(this)[side];
    },
  });
}

const said = (id: number, chat: string, text: string): NestEvent =>
  event({
    id,
    session_id: chat,
    type: "session.message",
    payload: { blocks: [{ type: "text", text }] },
  });

/** Two chats side by side, the first with a reply running; its page's socket. */
async function openChats() {
  const chats = [
    session({ id: "s1", state: "running", title: "First chat" }),
    session({ id: "s2", title: "Second chat" }),
  ];
  const api = fakeApi();
  api.repos.mockResolvedValue([repo("todo-ui")]);
  api.sessions.mockImplementation((archived) => Promise.resolve(archived ? [] : chats));
  api.session.mockImplementation((id) =>
    Promise.resolve(detail(chats.find((c) => c.id === id) ?? chats[0])),
  );
  api.sessionEvents.mockImplementation((id) =>
    Promise.resolve([said(id === "s1" ? 1 : 2, id, `Hello from ${id}`), said(3, id, "Again")]),
  );
  const project = new ProjectState();
  for (const pane of ["s1", "s2"]) project.openChat(pane, { width: 1200, height: 800 }, "2x2");
  saveDesk(localStorage, {
    ...EMPTY_DESK,
    tabs: { open: ["todo-ui"], current: "todo-ui", last: "todo-ui" },
    projects: { "todo-ui": project },
  });
  const sockets = socketFactory();
  const storage = memoryStorage();
  render(
    <DesktopApp
      bridge={browserBridge({ search: "" }, null)}
      api={api}
      connect={sockets.connect}
      location={{ protocol: "http:", host: "127.0.0.1:8765" }}
      storage={() => storage}
    />,
  );
  await screen.findByText("Hello from s1");
  await screen.findByText("Hello from s2");
  act(() => {
    sockets.last().open();
  });
  return sockets.last();
}

describe("streaming beside other chats", () => {
  it("draws only the live reply, in its own chat", async () => {
    const socket = await openChats();
    expect(socket.sent.at(-1)).toEqual({ subscribe: ["s1", "s2"] });
    drawn.length = 0;

    for (const text of ["Stream", "ing ", "along"]) {
      act(() => {
        socket.emit({ id: null, session_id: "s1", type: "session.delta", payload: { text } });
      });
    }

    expect(await screen.findByText("Streaming along")).toBeInTheDocument();
    expect(drawn).toEqual([]);
  });

  it("stays at the end when a reply's streamed text goes before its message is drawn", async () => {
    const socket = await openChats();
    const box = screen.getByText("Hello from s1").closest<HTMLElement>(".dc-tx");
    if (box === null) throw new Error("no transcript");
    // Scrolls as a browser does: a page that gets shorter pulls the view up with it.
    const reply = "A long reply";
    const height = () => (box.textContent.includes(reply) ? 1300 : 300);
    let top = 0;
    Object.defineProperties(box, {
      scrollHeight: { configurable: true, get: height },
      scrollTop: {
        configurable: true,
        get: () => (top = Math.min(top, height() - 300)),
        set: (value: number) => {
          top = Math.min(value, height() - 300);
        },
      },
    });
    act(() => {
      socket.emit({ id: null, session_id: "s1", type: "session.delta", payload: { text: reply } });
    });
    await waitFor(() => {
      expect(box.scrollTop).toBe(1000);
    });
    fireEvent.scroll(box);

    act(() => {
      socket.emit(event({ id: 4, session_id: "s1", type: "session.result", payload: {} }));
    });
    expect(box.scrollTop).toBe(0);
    act(() => {
      socket.emit(said(5, "s1", reply));
    });
    // The browser tells of the move at the next frame.
    fireEvent.scroll(box);

    expect(box.scrollTop).toBe(1000);
    expect(within(box.parentElement ?? box).queryByText("Jump to latest")).toBeNull();
  });
});
