// Shared files in in-place reviews and rewinds (B177.3, B177.3.1): which files wait for a
// pick, what can be committed, and the words every app uses for them. Pure, as NestKit's.
import type {
  FileDiff,
  SessionDiff,
  SharedFileInfo,
  SharedFilePeer,
  SharedRewindFile,
} from "../../api/types.ts";

/** Files in `seen` this chat can commit now; `fallback` when none is shared. */
export function committableFiles(seen: SessionDiff, fallback?: string[]): string[] {
  const hasShared = seen.files.some((f) => f.shared != null);
  if (!hasShared && fallback !== undefined) return fallback;
  return seen.files.filter((f) => f.shared?.held_back !== true).map((f) => f.path);
}

/** Files in `diff` marked shared with someone else. */
export function sharedFilesOf(diff: SessionDiff | null): FileDiff[] {
  return diff === null ? [] : diff.files.filter((f) => f.shared != null);
}

/** Shared files that wait for the user to pick a chat. */
export function waitingFilesOf(diff: SessionDiff | null): FileDiff[] {
  return sharedFilesOf(diff).filter((f) => waits(f.shared ?? null));
}

export function waits(shared: SharedFileInfo | null): boolean {
  return shared !== null && shared.held_back && shared.taken_by === null;
}

/** "Chat B", "Chat B and you", "Chat B, Chat C and someone else". */
export function peerNames(others: readonly SharedFilePeer[]): string {
  const names = others.map((peer) =>
    peer.kind === "chat" ? peer.title : peer.title.toLowerCase(),
  );
  if (names.length <= 1) return names[0] ?? "another chat";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1] ?? ""}`;
}

/** "Also edited by Chat B." under a shared file. */
export function alsoEdited(shared: SharedFileInfo): string {
  return `Also edited by ${peerNames(shared.others)}.`;
}

/** The badge on a shared file's row. */
export function sharedBadge(shared: SharedFileInfo): string {
  if (!shared.held_back) return "Shared · This chat";
  return shared.taken_by_title === null
    ? "Shared · Held back"
    : `Shared · ${shared.taken_by_title}`;
}

/** "Chat B takes this file." once another chat took it; null otherwise. */
export function takenNote(shared: SharedFileInfo, sessionId: string): string | null {
  if (shared.taken_by === null || shared.taken_by === sessionId || shared.taken_by_title === null) {
    return null;
  }
  return `${shared.taken_by_title} takes this file.`;
}

/** "1 shared file held back until you pick a chat". */
export function waitingNote(count: number): string {
  return count === 1
    ? "1 shared file held back until you pick a chat"
    : `${String(count)} shared files held back until you pick a chat`;
}

export interface OwnerChoice {
  // The chat that takes the file; null holds it back.
  owner: string | null;
  title: string;
}

/** Who can take a shared file in `sessionId`'s review: none, this chat, the other chats. */
export function ownerChoices(shared: SharedFileInfo, sessionId: string): OwnerChoice[] {
  return [
    { owner: null, title: "Hold back" },
    { owner: sessionId, title: "This chat" },
    ...shared.others
      .filter((peer) => peer.kind === "chat" && peer.session_id !== null)
      .map((peer) => ({ owner: peer.session_id, title: peer.title })),
  ];
}

/** The picker's current title. */
export function ownerTitle(shared: SharedFileInfo, sessionId: string): string {
  return (
    ownerChoices(shared, sessionId).find((choice) => choice.owner === shared.taken_by)?.title ??
    "Hold back"
  );
}

export interface RewindWarning {
  // "Restoring also undoes later edits by Chat B:"
  text: string;
  // "notes.md · Chat B", one per file.
  files: string[];
}

/** The one warning before a rewind that undoes someone else's edits. */
export function rewindWarning(sharedFiles: readonly SharedRewindFile[]): RewindWarning {
  const peers = new Map<string, SharedFilePeer>();
  for (const peer of sharedFiles.flatMap((file) => file.others)) {
    peers.set(peer.session_id ?? peer.kind, peer);
  }
  return {
    text: `Restoring also undoes later edits by ${peerNames([...peers.values()])}:`,
    files: sharedFiles.map((file) => `${file.path} · ${peerNames(file.others)}`),
  };
}
