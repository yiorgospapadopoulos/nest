import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsRow } from "./rows.tsx";

describe("a row's help (B173)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const rest = (pointerType: string) => {
    render(
      <SettingsRow label="Shared browser" help="A Chrome window you and the chat both use.">
        <span>Ready</span>
      </SettingsRow>,
    );
    const label = screen.getByText("Shared browser");
    fireEvent.pointerEnter(label, { pointerType });
    return label;
  };

  it("shows once the pointer has rested on the label, and goes when it leaves", () => {
    const label = rest("mouse");
    // Nothing at rest: the page looks as it did before.
    expect(screen.queryByRole("tooltip")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(screen.getByRole("tooltip")).toHaveTextContent(
      "A Chrome window you and the chat both use.",
    );
    fireEvent.pointerLeave(label);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("does not show for a pointer that only passed over", () => {
    const label = rest("mouse");
    act(() => {
      vi.advanceTimersByTime(200);
    });
    fireEvent.pointerLeave(label);
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("shows nothing for a touch", () => {
    rest("touch");
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});
