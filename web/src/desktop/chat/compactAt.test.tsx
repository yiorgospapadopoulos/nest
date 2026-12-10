// The size a chat compacts at by itself (B146), chosen in the composer's options panel.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Session } from "../../api/types.ts";
import { StoreProvider } from "../../store/StoreProvider.tsx";
import { fakeApi, type FakeApi } from "../../test/fakeApi.ts";
import { socketFactory } from "../../test/fakeSocket.ts";
import { acpProvider, claudeProvider, pixie, session } from "../../test/fixtures.ts";
import { memoryStorage } from "../../test/render.tsx";
import { Composer } from "./Composer.tsx";

const context = { percent: 41, used: 82_000, limit: 200_000 };

function renderChat(api: FakeApi, chat: Session) {
  const storage = memoryStorage();
  render(
    <StoreProvider
      api={api}
      connect={socketFactory().connect}
      storage={() => storage}
      location={{ protocol: "http:", host: "127.0.0.1:8765" }}
    >
      <Composer
        target={
          chat.pixie_id === null
            ? { kind: "chat", session: chat }
            : { kind: "pixie", pixie: chat.pixie_id, session: chat }
        }
      />
    </StoreProvider>,
  );
}

function openPanel() {
  fireEvent.click(screen.getByRole("button", { name: /Context 41 percent$/ }));
}

function chooseSize(current: string, size: string) {
  const sizes = within(screen.getByRole("radiogroup", { name: "Compact at" }));
  expect(sizes.getByRole("radio", { name: current })).toBeChecked();
  fireEvent.click(sizes.getByRole("radio", { name: size }));
}

describe("Compact at", () => {
  it("sets a chat's size, and Auto gives it back to the engine", () => {
    const api = fakeApi();
    renderChat(api, session({ context }));
    openPanel();
    chooseSize("Auto", "300k");
    expect(api.updateSession).toHaveBeenCalledWith("s1", { compact_at: 300_000 });

    chooseSize("Auto", "Auto");
    expect(api.updateSession).toHaveBeenLastCalledWith("s1", { compact_at: "auto" });
  });

  it("changes a pixie's own chat through its pixie", async () => {
    const api = fakeApi();
    api.pixies.mockResolvedValue([pixie({ compact_at: 400_000, chat_session_id: "s1" })]);
    renderChat(api, session({ context, pixie_id: "p1", compact_at: 400_000 }));
    await waitFor(() => {
      expect(api.pixies).toHaveBeenCalled();
    });

    openPanel();
    chooseSize("400k", "1M");
    expect(api.updatePixie).toHaveBeenCalledWith("p1", { compact_at: 1_000_000 });
    expect(api.updateSession).not.toHaveBeenCalled();
  });

  it("is not offered on an engine that compacts its own way", async () => {
    const api = fakeApi();
    api.providers.mockResolvedValue({ providers: [claudeProvider(), acpProvider()] });
    renderChat(api, session({ context, provider: "opencode" }));
    await waitFor(() => {
      expect(api.providers).toHaveBeenCalled();
    });
    // The engines list arrives after the first render.
    await new Promise((done) => setTimeout(done, 0));

    openPanel();
    expect(screen.getByRole("button", { name: "Compact" })).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "Compact at" })).not.toBeInTheDocument();
  });
});
