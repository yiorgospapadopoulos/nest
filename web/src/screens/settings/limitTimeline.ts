import type { AccountWindow } from "../../api/types.ts";
import { clockTime } from "../../format.ts";
import { resetLine, resetTime, used } from "./accountText.ts";

// Limits as windows on a clock (B177.8.9): where each window starts and resets, the axis they
// share, and when one fills up at its pace so far. The Mac's LimitTimeline has the same rules.

const HOUR_MS = 3600_000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MINUTES = 7 * 24 * 60;
// From this share on a limit is drawn as nearly full, as the top bar's meter turns amber.
const NEARLY_FULL = 80;
// Hours closer to the time now than this share of the axis are left out.
const NOW_GAP = 0.09;

export interface Span {
  start: number;
  end: number;
}

/** "now", "45m", "2h 5m", "3d 4h": whole units, floored. */
export function duration(ms: number): string {
  if (ms <= 0) return "now";
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${String(minutes)}m`;
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) {
    const rest = hours % 24;
    const days = String(Math.floor(hours / 24));
    return rest > 0 ? `${days}d ${String(rest)}h` : `${days}d`;
  }
  return minutes % 60 > 0 ? `${String(hours)}h ${String(minutes % 60)}m` : `${String(hours)}h`;
}

/** The window from its start to its reset; null when its reset or length is not known. */
export function spanOf(window: AccountWindow): Span | null {
  if (window.reset || window.resets_at === null || window.minutes === null) return null;
  const end = new Date(window.resets_at).getTime();
  return { start: end - window.minutes * 60_000, end };
}

/** Windows of a day or less share the hour axis, the longer ones the day axis. */
export function splitByLength(windows: AccountWindow[]): {
  short: AccountWindow[];
  long: AccountWindow[];
} {
  const isShort = (w: AccountWindow) => w.minutes !== null && w.minutes <= 24 * 60;
  return { short: windows.filter(isShort), long: windows.filter((w) => !isShort(w)) };
}

export function nearlyFull(window: AccountWindow): boolean {
  return used(window) >= NEARLY_FULL;
}

/** When the window is used up at its pace so far, if that is before it resets. */
export function fullAround(window: AccountWindow, now: Date): Date | null {
  const span = spanOf(window);
  if (span === null || window.utilization <= 0 || window.utilization >= 1) return null;
  const elapsed = now.getTime() - span.start;
  if (elapsed <= 0) return null;
  const full = span.start + elapsed / window.utilization;
  return full < span.end ? new Date(full) : null;
}

/** "12% left, full around Sun 04:00", "12% left" or "Used up"; null below nearly full. */
export function limitWarning(window: AccountWindow, now: Date): string | null {
  if (!nearlyFull(window)) return null;
  const left = 100 - used(window);
  if (left <= 0) return "Used up";
  const full = fullAround(window, now);
  const rest = `${String(left)}% left`;
  return full === null ? rest : `${rest}, full around ${resetTime(full, now)}`;
}

/** The time to the reset, "2h 5m"; null when it is not known. */
export function timeLeft(window: AccountWindow, now: Date): string | null {
  if (window.reset || window.resets_at === null) return null;
  return duration(new Date(window.resets_at).getTime() - now.getTime());
}

/**
 * The line under a window: "Resets in 2h 5m" within a day, else "Resets Mon 09:00"; a window
 * the column does not name says which it is, "Opus weekly, resets Mon 09:00".
 */
export function resetText(window: AccountWindow, now: Date): string {
  const at = window.resets_at === null ? null : new Date(window.resets_at).getTime();
  const left = at === null ? null : at - now.getTime();
  const line =
    !window.reset && left !== null && left > 0 && left < DAY_MS
      ? `Resets in ${duration(left)}`
      : resetLine(window, now);
  const named = (window.scope ?? null) !== null;
  if (!named && (window.minutes === 300 || window.minutes === WEEK_MINUTES)) return line;
  return `${window.label}, ${line.charAt(0).toLowerCase()}${line.slice(1)}`;
}

export interface AxisTick {
  // From 0 at the axis' start to 1 at its end.
  at: number;
  label: string;
  // The time now on an axis of hours, today on one of days.
  current: boolean;
}

export interface Axis extends Span {
  // Where "now" is, from 0 to 1.
  now: number;
  ticks: AxisTick[];
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** A time's place on the axis, from 0 to 1. */
export function placeOn(axis: Span, at: number): number {
  return Math.min(1, Math.max(0, (at - axis.start) / (axis.end - axis.start)));
}

/**
 * The axis that holds every window that can be placed, with "now" on it; null without one.
 * Hours are named at the hour, days at their noon.
 */
export function axisOf(windows: AccountWindow[], unit: "hour" | "day", now: Date): Axis | null {
  const spans = windows.map(spanOf).filter((span): span is Span => span !== null);
  if (spans.length === 0) return null;
  const at = now.getTime();
  const start = Math.min(at, ...spans.map((s) => s.start));
  const end = Math.max(at, ...spans.map((s) => s.end));
  const axis = { start, end };
  const nowPlace = placeOn(axis, at);
  const length = end - start;
  // A longer axis names every second hour or day, or fewer, so the names keep apart.
  const step = Math.max(1, Math.ceil(length / (unit === "hour" ? HOUR_MS : DAY_MS) / 10));
  const dated = unit === "day" && length > 15 * DAY_MS;
  const name = (time: Date) =>
    unit === "hour"
      ? String(time.getHours())
      : dated
        ? String(time.getDate())
        : String(WEEKDAYS[time.getDay()]);
  const ticks: AxisTick[] =
    unit === "hour" ? [{ at: nowPlace, label: clockTime(now), current: true }] : [];
  const tick = new Date(unit === "hour" ? start : at);
  if (unit === "hour") {
    tick.setMinutes(0, 0, 0);
  } else {
    // Counted from today, so a longer axis never leaves today out.
    tick.setHours(12, 0, 0, 0);
    while (tick.getTime() > start) tick.setDate(tick.getDate() - step);
  }
  while (tick.getTime() <= end) {
    const place = (tick.getTime() - start) / length;
    const clear = unit === "day" || Math.abs(place - nowPlace) >= NOW_GAP;
    if (place >= 0 && clear) {
      const current = tick.toDateString() === now.toDateString() && unit === "day";
      ticks.push({ at: place, label: name(tick), current });
    }
    if (unit === "hour") tick.setHours(tick.getHours() + step);
    else tick.setDate(tick.getDate() + step);
  }
  return { ...axis, now: nowPlace, ticks };
}

// The share of a column a percentage takes.
const PERCENT_WIDTH = 0.14;

/**
 * Where a window's percentage stands, as the share of the column it starts at: inside the
 * fill when it fits there, else after it, and never under the "now" line.
 */
export function percentPlace(fill: Span, nowPlace: number | null): { at: number; inside: boolean } {
  const covered = (at: number) =>
    nowPlace !== null && nowPlace > at - 0.02 && nowPlace < at + PERCENT_WIDTH;
  const fits = fill.end - fill.start >= PERCENT_WIDTH;
  if (fits && !covered(fill.start)) return { at: fill.start, inside: true };
  const after = covered(fill.end) && nowPlace !== null ? nowPlace : fill.end;
  if (after + PERCENT_WIDTH <= 1) return { at: after, inside: after < fill.end };
  return { at: fill.end - PERCENT_WIDTH, inside: true };
}
