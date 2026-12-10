import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Place } from "../api/types.ts";
import { PlaceBook, type AskPlaces } from "./places.ts";

const FOUND: Place = { path: "/w/a.ts", opens: "viewer", folder: false, reveal: true };

describe("PlaceBook", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const settle = () => vi.advanceTimersByTimeAsync(0);

  it("asks once for what every message names together, in requests the daemon takes", async () => {
    const ask = vi.fn<AskPlaces>().mockResolvedValue({ "a.ts": FOUND });
    const book = new PlaceBook(ask);
    const heard = vi.fn();
    book.subscribe(heard);
    book.want(["a.ts", "b.ts"]);
    book.want(["b.ts", ...Array.from({ length: 600 }, (_, n) => `c/${String(n)}.ts`)]);
    await settle();
    expect(ask.mock.calls.map(([paths]) => paths.length)).toEqual([500, 102]);
    expect(book.get("a.ts")).toEqual(FOUND);
    expect(heard).toHaveBeenCalled();
  });

  it("asks again at once when the daemon was away, and later for what was missing", async () => {
    const ask = vi.fn<AskPlaces>().mockResolvedValueOnce(null).mockResolvedValue({});
    const book = new PlaceBook(ask);
    const want = async (...paths: string[]) => {
      book.want(paths);
      await settle();
    };
    await want("late.md");
    await want("late.md");
    await want("late.md");
    expect(ask).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(31_000);
    ask.mockResolvedValue({ "late.md": FOUND });
    // New text in the chat is enough, so a link shows in a message already drawn.
    await want("other.md");
    expect(ask).toHaveBeenLastCalledWith(["other.md", "late.md"]);
    expect(book.get("late.md")).toEqual(FOUND);
  });
});
