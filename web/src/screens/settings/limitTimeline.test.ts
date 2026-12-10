// @vitest-environment node
import { describe, expect, it } from "vitest";
import { accountWindow } from "../../test/accounts.ts";
import { axisOf, limitWarning, percentPlace, resetText } from "./limitTimeline.ts";

// Saturday 12 December 2026, 14:05.
const now = new Date(2026, 11, 12, 14, 5);
const hoursAhead = (hours: number) => new Date(now.getTime() + hours * 3600_000).toISOString();
const weekly = (utilization: number, hours: number) =>
  accountWindow({ label: "Weekly", minutes: 10080, utilization, resets_at: hoursAhead(hours) });

describe("limits on a clock", () => {
  it("says when a window runs out at its pace so far", () => {
    // Five of seven days gone and 88% used: full after 5 / 0.88 days, in about 16 hours.
    const window = weekly(0.88, 48);
    expect(limitWarning(window, now)).toBe("12% left, full around Sun 06:26");
    // Slower than the clock: it lasts until the reset.
    expect(limitWarning(weekly(0.85, 8), now)).toBe("15% left");
    expect(limitWarning(weekly(1, 48), now)).toBe("Used up");
    expect(limitWarning(weekly(0.6, 48), now)).toBeNull();
    // Past its reset it reads 0 until the next report.
    expect(limitWarning({ ...weekly(0.95, -1), reset: true }, now)).toBeNull();
  });

  it("names the reset, and a window the column does not name", () => {
    expect(resetText(accountWindow({ resets_at: hoursAhead(2) }), now)).toBe("Resets in 2h");
    expect(resetText(weekly(0.4, 43), now)).toBe("Resets Mon 09:05");
    expect(resetText({ ...weekly(0.5, 43), label: "Opus weekly", scope: "Opus" }, now)).toBe(
      "Opus weekly, resets Mon 09:05",
    );
    expect(resetText(accountWindow(), now)).toBe("Reset time not reported");
  });

  it("spans every window, with now on the axis and no name under it", () => {
    const axis = axisOf([accountWindow({ resets_at: hoursAhead(3) })], "hour", now);
    expect(axis?.now).toBeCloseTo(0.4);
    expect(axis?.ticks.map((t) => t.label)).toEqual(["14:05", "13", "15", "16", "17"]);
    const days = axisOf([weekly(0.4, 43)], "day", now);
    expect(days?.ticks.map((t) => t.label).join(" ")).toBe("Mon Tue Wed Thu Fri Sat Sun");
    expect(days?.ticks.filter((t) => t.current).map((t) => t.label)).toEqual(["Sat"]);
    // Eleven days are named every second day, today among them.
    const long = axisOf([weekly(0.4, 43), weekly(0.1, 160)], "day", now);
    expect(long?.ticks.map((t) => t.label).join(" ")).toBe("Tue Thu Sat Mon Wed Fri");
    expect(long?.ticks.filter((t) => t.current).map((t) => t.label)).toEqual(["Sat"]);
    expect(axisOf([accountWindow()], "hour", now)).toBeNull();
  });

  it("keeps a percentage inside its fill, or clear of the now line", () => {
    expect(percentPlace({ start: 0, end: 0.6 }, 0.4)).toEqual({ at: 0, inside: true });
    // Too narrow a fill, with now just after it.
    expect(percentPlace({ start: 0.3, end: 0.35 }, 0.4)).toEqual({ at: 0.4, inside: false });
    expect(percentPlace({ start: 0.3, end: 0.35 }, null)).toEqual({ at: 0.35, inside: false });
  });
});
