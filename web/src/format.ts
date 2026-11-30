/** Short display formats shared by the screens. */

const MINUTE = 60_000;

/** "now", "5m", "2h 5m", "3d": how long ago `iso` was. */
export function ago(iso: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - new Date(iso).getTime()) / MINUTE);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${String(minutes)}m`;
  if (minutes < 1440) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest ? `${String(hours)}h ${String(rest)}m` : `${String(hours)}h`;
  }
  return `${String(Math.floor(minutes / 1440))}d`;
}

/** 950, 12k, 1.4M, 3M, 1.5B */
export function tokens(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${String(Math.round(n / 1000))}k`;
  // From where the millions would round to 1000.0.
  if (n < 999_950_000) return `${oneDecimal(n / 1_000_000)}M`;
  return `${oneDecimal(n / 1_000_000_000)}B`;
}

/** One decimal, without a trailing ".0". */
function oneDecimal(value: number): string {
  const text = value.toFixed(1);
  return text.endsWith(".0") ? text.slice(0, -2) : text;
}

export function percent(fraction: number): number {
  return Math.round(Math.min(1, Math.max(0, fraction)) * 100);
}

/** "18:30" in the local time zone. */
export function clockTime(at: Date): string {
  return at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** "18:30" today, otherwise "14 Oct 18:30", in the local time zone. */
export function activityTime(iso: string, now: Date): string {
  const at = new Date(iso);
  const time = clockTime(at);
  if (at.toDateString() === now.toDateString()) return time;
  return `${at.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} ${time}`;
}

/** "Resets 18:30" today, otherwise "Resets Mon 09:00". */
export function resetLabel(iso: string | null, now: Date): string {
  if (iso === null) return "Reset time unknown";
  const at = new Date(iso);
  const time = clockTime(at);
  if (at.toDateString() === now.toDateString()) return `Resets ${time}`;
  const day = at.toLocaleDateString("en-GB", { weekday: "short" });
  return `Resets ${day} ${time}`;
}

/** "in 45 s", "in 12 min", "in 1 h 12 min", or "any moment now" once `ms` ran out. */
export function countdown(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  if (seconds <= 0) return "any moment now";
  if (seconds < 60) return `in ${String(seconds)} s`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `in ${String(minutes)} min`;
  const rest = minutes % 60;
  const hours = `in ${String(Math.floor(minutes / 60))} h`;
  return rest === 0 ? hours : `${hours} ${String(rest)} min`;
}

/** A release's day (YYYY-MM-DD) as "29 November" or "29 Nov", with the year if not this one. */
export function releaseDay(day: string, now: Date, month: "long" | "short"): string {
  const [year = 0, monthNumber = 1, dayNumber = 1] = day.split("-").map(Number);
  return new Date(year, monthNumber - 1, dayNumber).toLocaleDateString("en-GB", {
    day: "numeric",
    month,
    ...(year === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

/** "October" for 10. */
export function monthName(month: number): string {
  return new Date(2000, month - 1, 1).toLocaleDateString("en-GB", { month: "long" });
}

/** Up to two initials for a project badge: "todo-ui" reads "TU". */
export function initials(name: string): string {
  const words = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const first = words[0]?.[0] ?? "?";
  const second = words[1]?.[0] ?? "";
  return (first + second).toUpperCase();
}

/** "#7" from a pull request URL, or "PR" when it has no number. */
export function prLabel(url: string): string {
  const number = /\/pull\/(\d+)/.exec(url)?.[1];
  return number === undefined ? "PR" : `#${number}`;
}

/** "820 MB", "1.4 GB", "12 KB". */
export function sizeText(bytes: number): string {
  let value = bytes;
  for (const unit of ["bytes", "KB", "MB", "GB"]) {
    if (value < 1000) return shown(value, unit);
    value /= 1000;
  }
  return shown(value, "TB");
}

/** Whole numbers, with one decimal below 10 (except bytes). */
function shown(value: number, unit: string): string {
  const rounded = unit === "bytes" || value >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${String(rounded)} ${unit}`;
}

/** "2026-10-17" for a local date. */
export function isoDay(at: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${String(at.getFullYear())}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}
