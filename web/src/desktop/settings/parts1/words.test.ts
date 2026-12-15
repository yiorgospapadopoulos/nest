// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { StorageUsage, StoredAttachment } from "../../../api/types.ts";
import {
  ARCHIVE_CHOICES,
  WARN_CHOICES,
  archiveLabel,
  attachmentSource,
  bytes,
  flowBands,
  linePath,
  movedBy,
  refreshInterval,
  runPlace,
  shareText,
  storageParts,
  stuckChoices,
  STUCK_THRESHOLDS,
  warnLevel,
} from "./words.ts";

const usage = (
  total: number,
  chats: number,
  attachments: number,
  artifacts: number,
  other: number,
  { engines = 0, backups = 0, logs = 0 } = {},
): StorageUsage => ({
  total_bytes: total,
  chats_bytes: chats,
  attachments_bytes: attachments,
  artifacts_bytes: artifacts,
  engines_bytes: engines,
  backups_bytes: backups,
  logs_bytes: logs,
  app_bytes: 0,
  other_bytes: other,
});

// Ported from NestKitTests' SettingsTests.
describe("storage words", () => {
  it("reads bytes as Finder counts them", () => {
    expect([540, 12_400, 820_000_000, 1_420_000_000].map(bytes)).toEqual([
      "540 bytes",
      "12 KB",
      "820 MB",
      "1.4 GB",
    ]);
  });

  it("lists every part, the largest first, with its share of the total", () => {
    const parts = storageParts(
      usage(1_000_000_000, 400_000_000, 200_000_000, 0, 100_000_000, { engines: 300_000_000 }),
    );
    expect(parts.slice(0, 4).map((p) => [p.part, p.share])).toEqual([
      ["chats", 0.4],
      ["engines", 0.3],
      ["attachments", 0.2],
      ["other", 0.1],
    ]);
    expect(parts).toHaveLength(8);
    expect(storageParts(usage(0, 0, 0, 0, 0)).every((p) => p.share === 0)).toBe(true);
    expect([0, 0.0004, 0.01, 0.746].map(shareText)).toEqual(["0%", "under 1%", "1%", "75%"]);
  });

  it("words archiving and where an attachment came from", () => {
    expect(ARCHIVE_CHOICES.map(archiveLabel)).toEqual([
      "Never",
      "1 day",
      "2 days",
      "3 days",
      "7 days",
      "30 days",
      "90 days",
    ]);
    const attachment = (session_id: string | null, session_title: string | null) =>
      ({ session_id, session_title }) as StoredAttachment;
    expect(attachmentSource(attachment("s1", "Fix it"))).toBe("Fix it");
    expect(attachmentSource(attachment("s1", null))).toBe("Untitled chat");
    expect(attachmentSource(attachment(null, null))).toBe("No chat");
  });
});

describe("usage settings words", () => {
  it("offers the warning levels and refresh intervals as the Mac does", () => {
    expect(WARN_CHOICES.map(warnLevel)).toEqual(["70%", "80%", "90%", "Off"]);
    expect([null, 0, 1, 3].map(refreshInterval)).toEqual([
      "-",
      "Off",
      "Every minute",
      "Every 3 minutes",
    ]);
  });

  it("moves a top bar account by one, not past either end", () => {
    expect(movedBy(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(movedBy(["a", "b", "c"], "b", 1)).toEqual(["a", "c", "b"]);
    expect(movedBy(["a", "b", "c"], "a", -1)).toEqual(["a", "b", "c"]);
  });
});

describe("performance drawings", () => {
  it("draws nothing it cannot scale, and keeps a run far off on the track", () => {
    expect(flowBands([0, 0], 396)).toEqual({ height: 0, bands: [] });
    expect(linePath([0, 0], { left: 0, right: 10, top: 0, bottom: 20 })).toBe("M0 20L10 20");
    expect(runPlace(5, null)).toBeNull();
    expect(runPlace(0, 0)).toBe(0.5);
    expect(runPlace(3, 0)).toBe(0.94);
    expect(runPlace(1000, 10)).toBe(0.94);
    expect(runPlace(90, 100)).toBeCloseTo(0.39);
  });
});

describe("other words", () => {
  it("keeps a stuck threshold set elsewhere among the choices", () => {
    const [waiting] = STUCK_THRESHOLDS;
    if (waiting === undefined) throw new Error("no thresholds");
    expect(stuckChoices(waiting, 15)).toEqual(waiting.base);
    expect(stuckChoices(waiting, 25)).toEqual([0, 5, 10, 15, 20, 25, 30, 45, 60]);
  });
});
