// A chat's sandbox switch (B177.2), under the permission modes in the composer's menu.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Session } from "../../api/types.ts";
import { StoreProvider } from "../../store/StoreProvider.tsx";
import { fakeApi, type FakeApi } from "../../test/fakeApi.ts";
import { socketFactory } from "../../test/fakeSocket.ts";
import { acpProvider, claudeProvider, session } from "../../test/fixtures.ts";
import { memoryStorage } from "../../test/render.tsx";
import { Composer } from "./Composer.tsx";

function renderChat(api: FakeApi, chat: Session) {
  const storage = memoryStorage();
  render(
    <StoreProvider
      api={api}
      connect={socketFactory().connect}
      storage={() => storage}
      location={{ protocol: "http:", host: "127.0.0.1:8765" }}
    >
      <Composer target={{ kind: "chat", session: chat }} />
    </StoreProvider>,
  );
}

async function openPermissions() {
  fireEvent.pointerDown(await screen.findByRole("button", { name: /^Permission mode:/ }), {
    button: 0,
  });
}

describe("Sandbox", () => {
  it("switches a chat into its engine's sandbox and back", async () => {
    const api = fakeApi();
    renderChat(api, session());
    await openPermissions();
    const off = await screen.findByRole("menuitemcheckbox", { name: /^Sandbox/ });
    expect(off).toHaveAttribute("aria-checked", "false");
    fireEvent.click(off);
    expect(api.updateSession).toHaveBeenCalledWith("s1", { sandbox: true });
  });

  it("is not offered on an engine without a sandbox", async () => {
    const api = fakeApi();
    api.providers.mockResolvedValue({ providers: [claudeProvider(), acpProvider()] });
    renderChat(api, session({ provider: "opencode" }));
    await waitFor(() => {
      expect(api.providers).toHaveBeenCalled();
    });
    // The engines list arrives after the first render.
    await new Promise((done) => setTimeout(done, 0));

    await openPermissions();
    expect(await screen.findByRole("menuitemcheckbox", { name: /^Ask/ })).toBeInTheDocument();
    expect(screen.queryByRole("menuitemcheckbox", { name: /^Sandbox/ })).not.toBeInTheDocument();
  });
});
