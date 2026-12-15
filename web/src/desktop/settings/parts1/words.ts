// The words and the geometry of several Settings pages: usage's refresh and warning choices,
// the stuck thresholds, storage, performance and quiet hours. Pure, so the rules are tested without a DOM.
import type { StorageUsage, StoredAttachment, StuckSettings } from "../../../api/types.ts";

// MARK: Usage

/** The refresh intervals offered, in minutes; 0 is off. */
export const REFRESH_CHOICES = [0, 1, 3, 5, 10, 15];

/** "Off", "Every minute", "Every 3 minutes"; "-" before the setting loaded. */
export function refreshInterval(minutes: number | null): string {
  if (minutes === null) return "-";
  if (minutes === 0) return "Off";
  return minutes === 1 ? "Every minute" : `Every ${String(minutes)} minutes`;
}

/** The warning levels offered, in percent; null is off. */
export const WARN_CHOICES: (number | null)[] = [70, 80, 90, null];

/** "80%", or "Off". */
export function warnLevel(percent: number | null): string {
  return percent === null ? "Off" : `${String(percent)}%`;
}

const two = (n: number) => String(n).padStart(2, "0");

/** The ids with `id` moved up (-1) or down (1) by one, as Alt and the arrow keys move it. */
export function movedBy(ids: string[], id: string, by: -1 | 1): string[] {
  const from = ids.indexOf(id);
  const to = from + by;
  if (from === -1 || to < 0 || to >= ids.length) return ids;
  const next = [...ids];
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}

/** Where a dragged row lands: its start moved by whole rows, inside the list. */
export function dragTarget(from: number, translation: number, step: number, count: number) {
  if (step <= 0) return from;
  return Math.max(0, Math.min(count - 1, from + Math.round(translation / step)));
}

/** How far a row slides while another is dragged from `from` to `to`. */
export function dragOffset(index: number, from: number, to: number, step: number): number {
  if (from < index && index <= to) return -step;
  if (to <= index && index < from) return step;
  return 0;
}

// MARK: Stuck chats

export interface StuckThreshold {
  key: keyof StuckSettings;
  title: string;
  base: number[];
}

/** When the daemon flags a running chat as stuck (D036), in the Mac's order and words. */
export const STUCK_THRESHOLDS: StuckThreshold[] = [
  { key: "waiting_minutes", title: "Waiting on a prompt", base: [0, 5, 10, 15, 20, 30, 45, 60] },
  { key: "silent_minutes", title: "No new output", base: [0, 5, 10, 15, 20, 30, 45, 60] },
  { key: "repeated_calls", title: "Same call repeated", base: [0, 3, 4, 5, 6, 8, 10] },
];

/** The menu's values, with the current one added in order when it is not among them. */
export function stuckChoices(threshold: StuckThreshold, current: number): number[] {
  const { base } = threshold;
  return base.includes(current) ? base : [...base, current].sort((a, b) => a - b);
}

/** "Off", "15 minutes", "1 hour 30 minutes" or "More than 4 times". */
export function stuckLabel(threshold: StuckThreshold, value: number): string {
  if (value <= 0) return "Off";
  if (threshold.key === "repeated_calls") return `More than ${String(value)} times`;
  const hours = Math.floor(value / 60);
  const minutes = value % 60;
  const hourText = hours === 1 ? "1 hour" : `${String(hours)} hours`;
  const minuteText = minutes === 1 ? "1 minute" : `${String(minutes)} minutes`;
  if (hours === 0) return minuteText;
  return minutes === 0 ? hourText : `${hourText} ${minuteText}`;
}

// MARK: Storage

/** "540 bytes", "12 KB", "820 MB", "1.4 GB"; in thousands, as Finder counts. */
export function bytes(count: number): string {
  if (count < 1_000) return `${String(count)} bytes`;
  if (count < 1_000_000) return `${String(Math.round(count / 1_000))} KB`;
  if (count < 1_000_000_000) return `${String(Math.round(count / 1_000_000))} MB`;
  return `${(count / 1_000_000_000).toFixed(1)} GB`;
}

export type StoragePart =
  "chats" | "attachments" | "artifacts" | "engines" | "backups" | "logs" | "app" | "other";

export const PART_NAMES: Record<StoragePart, string> = {
  chats: "Chats",
  attachments: "Attachments",
  artifacts: "Artifacts",
  engines: "Engines",
  backups: "Backups",
  logs: "Logs",
  app: "Nest itself",
  other: "Other",
};

/** The parts a name alone does not explain, said while the pointer rests on it (B173). */
export const PART_HELP: Partial<Record<StoragePart, string>> = {
  app: "The background service and the Python it runs on. Nest needs it to run.",
  other: "The shared browser's profile, your pixies' files and the General chats' folder.",
};

/** Each part with its size and share of the total, the largest first, even those at zero. */
export function storageParts(
  usage: StorageUsage,
): { part: StoragePart; bytes: number; share: number }[] {
  const parts: [StoragePart, number][] = [
    ["chats", usage.chats_bytes],
    ["attachments", usage.attachments_bytes],
    ["artifacts", usage.artifacts_bytes],
    ["engines", usage.engines_bytes],
    ["backups", usage.backups_bytes],
    ["logs", usage.logs_bytes],
    ["app", usage.app_bytes],
    ["other", usage.other_bytes],
  ];
  const total = usage.total_bytes;
  return parts
    .map(([part, size]) => ({ part, bytes: size, share: total > 0 ? size / total : 0 }))
    .sort((x, y) => y.bytes - x.bytes);
}

/** A share as a whole percent: "under 1%" above zero but below 1%, "0%" at zero. */
export function shareText(share: number): string {
  if (share > 0 && share < 0.01) return "under 1%";
  return `${String(Math.round(share * 100))}%`;
}

/** Archive chats idle for: Never, 1, 2, 3, 7, 30 or 90 days. */
export const ARCHIVE_CHOICES: (number | null)[] = [null, 1, 2, 3, 7, 30, 90];

/** "Never", "1 day", "30 days". */
export function archiveLabel(days: number | null): string {
  if (days === null) return "Never";
  return days === 1 ? "1 day" : `${String(days)} days`;
}

/** Where an attachment came from: its chat, or none any more. */
export function attachmentSource(attachment: StoredAttachment): string {
  return attachment.session_title ?? (attachment.session_id === null ? "No chat" : "Untitled chat");
}

// MARK: Performance

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "today 10:58", "yesterday 18:02", "12 Oct 09:30". */
export function perfTime(at: Date, now: Date): string {
  const clock = `${two(at.getHours())}:${two(at.getMinutes())}`;
  if (at.toDateString() === now.toDateString()) return `today ${clock}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (at.toDateString() === yesterday.toDateString()) return `yesterday ${clock}`;
  return `${String(at.getDate())} ${String(MONTHS[at.getMonth()])} ${clock}`;
}

/** "1 min 42 s", "42 s", "0.8 s", "1 h 3 min". */
export function perfDuration(ms: number): string {
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)} s`;
  const total = Math.round(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0)
    return minutes > 0 ? `${String(hours)} h ${String(minutes)} min` : `${String(hours)} h`;
  if (minutes > 0) {
    return seconds > 0 ? `${String(minutes)} min ${String(seconds)} s` : `${String(minutes)} min`;
  }
  return `${String(seconds)} s`;
}

/** "Last run today 10:58, 1 min 42 s", "Running since 10:58" or "Not run yet". */
export function perfHeader(
  view: {
    running: { started_at: string } | null;
    last_run: { finished_at: string; duration_ms: number } | null;
  } | null,
  now: Date,
): string {
  if (view?.running != null) {
    return `Running since ${perfTime(new Date(view.running.started_at), now)}`;
  }
  const last = view?.last_run;
  if (last == null) return "Not run yet";
  return `Last run ${perfTime(new Date(last.finished_at), now)}, ${perfDuration(last.duration_ms)}`;
}

/** The path of a line through `values`, the largest at the box's top and zero at its bottom. */
export function linePath(
  values: number[],
  box: { left: number; right: number; top: number; bottom: number },
): string {
  return linePoints(values, box)
    .map(({ x, y }, index) => `${index === 0 ? "M" : "L"}${String(x)} ${String(y)}`)
    .join("");
}

/** Where each of the line's values is in the box. */
export function linePoints(
  values: number[],
  box: { left: number; right: number; top: number; bottom: number },
): { x: number; y: number }[] {
  const peak = Math.max(0, ...values);
  const step = (box.right - box.left) / Math.max(1, values.length - 1);
  const round = (n: number) => Math.round(n * 10) / 10;
  return values.map((value, index) => ({
    x: round(box.left + index * step),
    y: round(box.bottom - (peak > 0 ? value / peak : 0) * (box.bottom - box.top)),
  }));
}

// The flow's bands are this tall together, and each has room for its line of text.
const FLOW_HEIGHT = 118;
const FLOW_SLOT = 16;
const FLOW_GAP = 11;

/**
 * Bands from one block on the left that spread out to a line of text each on the right,
 * every band as thick as its share, in a drawing `width` wide that ends straight.
 */
export function flowBands(
  values: number[],
  width: number,
): { height: number; bands: { path: string; middle: number }[] } {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return { height: 0, bands: [] };
  const n = (value: number) => String(Math.round(value * 10) / 10);
  const sizes = values.map((value) => (value / total) * FLOW_HEIGHT);
  const height = sizes.reduce((sum, size) => sum + Math.max(size, FLOW_SLOT) + FLOW_GAP, -FLOW_GAP);
  const bend = width * 0.44;
  const straight = width * 0.88;
  let left = (height - FLOW_HEIGHT) / 2;
  let slot = 0;
  const bands = sizes.map((size) => {
    const room = Math.max(size, FLOW_SLOT);
    const right = slot + (room - size) / 2;
    const path =
      `M0 ${n(left)}C${n(bend)} ${n(left)} ${n(bend)} ${n(right)} ${n(straight)} ${n(right)}` +
      `H${n(width)}V${n(right + size)}H${n(straight)}` +
      `C${n(bend)} ${n(right + size)} ${n(bend)} ${n(left + size)} 0 ${n(left + size)}Z`;
    left += size;
    slot += room + FLOW_GAP;
    return { path, middle: right + size / 2 };
  });
  return { height, bands };
}

/**
 * Where this run is on a track from 0 to 1 with the previous run in the middle: a little
 * over its change, kept inside the track. Null without both values.
 */
export function runPlace(value: number | null, previous: number | null): number | null {
  if (value === null || previous === null) return null;
  if (previous === 0) return value === 0 ? 0.5 : 0.94;
  return Math.min(0.94, Math.max(0.06, 0.5 + (1.1 * (value - previous)) / previous));
}

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

/** "Mo" for an ISO day. */
export function weekday(day: string): string {
  return WEEKDAYS[new Date(`${day}T12:00:00`).getDay()] ?? "";
}
