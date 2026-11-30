import type { Release, ReleaseNotes } from "../api/types.ts";

/** The notes to show once now (B175): those of the version this device was updated to. */
export function noteAfterUpdate(notes: ReleaseNotes | null): Release | null {
  const version = notes?.after_update ?? null;
  if (version === null) return null;
  return notes?.releases.find((release) => release.version === version) ?? null;
}
