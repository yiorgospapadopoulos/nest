import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lazyScreen } from "./lazyScreen.ts";

function Hello({ name }: { name: string }) {
  return <p>Hello {name}</p>;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a lazy screen", () => {
  it("draws at once when its code is already there", async () => {
    const load = vi.fn(() => Promise.resolve(Hello));
    const Screen = lazyScreen(load);
    await Screen.preload();
    render(<Screen name="pixie" />);
    expect(screen.getByText("Hello pixie")).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("waits for its code, then shows", async () => {
    const Screen = lazyScreen(() => Promise.resolve(Hello));
    const view = render(<Screen name="pixie" />);
    expect(view.container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(await screen.findByText("Hello pixie")).toBeInTheDocument();
  });

  it("offers a reload when its code is gone, and leaves the rest of the page up", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const load = vi.fn(() => Promise.reject(new TypeError("gone")));
    const Screen = lazyScreen<{ name: string }>(load);
    // A failed load ahead of need says nothing.
    await Screen.preload();
    render(
      <>
        <p>The chats</p>
        <Screen name="pixie" />
      </>,
    );
    await act(() => Promise.resolve());
    expect(await screen.findByRole("button", { name: "Reload" })).toBeInTheDocument();
    expect(screen.getByText("The chats")).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });
});
