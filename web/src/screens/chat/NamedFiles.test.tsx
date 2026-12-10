import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { StoreProvider } from "../../store/StoreProvider.tsx";
import { fakeApi } from "../../test/fakeApi.ts";
import { socketFactory } from "../../test/fakeSocket.ts";
import { session } from "../../test/fixtures.ts";
import { memoryStorage } from "../../test/render.tsx";
import { Markdown } from "../../ui/Markdown.tsx";
import { NamedFiles } from "./NamedFiles.tsx";

it("opens the chat's files on the phone and offers Copy path for the rest", async () => {
  const user = userEvent.setup();
  const api = fakeApi();
  api.sessions.mockResolvedValue([session({ id: "s1", cwd: "/w" })]);
  api.places.mockResolvedValue({
    places: {
      "a.ts": { path: "/w/a.ts", opens: "viewer", folder: false, reveal: true },
      "~/Pictures": { path: "/home/me/Pictures", opens: "folder", folder: true, reveal: true },
    },
  });
  api.namedFile.mockResolvedValue(new Blob(["const a = 1;\n"]));
  render(
    <StoreProvider api={api} connect={socketFactory().connect} storage={memoryStorage}>
      <NamedFiles session="s1">
        <Markdown text="`a.ts` in `~/Pictures`" />
      </NamedFiles>
    </StoreProvider>,
  );

  await user.click(await screen.findByRole("link", { name: "~/Pictures" }));
  expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Copy path"]);
  await user.click(screen.getByRole("menuitem", { name: "Copy path" }));
  expect(await navigator.clipboard.readText()).toBe("/home/me/Pictures");

  act(() => {
    screen.getByRole("link", { name: "a.ts" }).click();
  });
  expect(await screen.findByRole("dialog", { name: "a.ts" })).toBeInTheDocument();
});
