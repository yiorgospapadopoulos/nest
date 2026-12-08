import { useEffect, useState } from "react";
import type { Restore, RewindPreview, SharedRewindFile } from "../../api/types.ts";
import { formatPeerNames } from "../approvals/hooks.ts";
import { useStore } from "../../store/context.ts";
import { ActionSheet } from "../../ui/Sheet.tsx";
import { changes, changesFiles } from "./rewind.ts";

interface Props {
  sessionId: string;
  // The user message to rewind to before.
  eventId: number;
  onClose: () => void;
  onRestore: (restore: Restore, confirmShared?: boolean) => void;
}

// Loading (undefined), failed (null) or loaded.
type Loaded = RewindPreview | null | undefined;

function codeLine(preview: Loaded): string {
  if (preview === undefined) return "Loading...";
  if (preview === null) return "What would change could not be loaded.";
  return preview.can_rewind
    ? changes(preview)
    : (preview.error ?? "The files cannot be restored to before this message.");
}

/**
 * Rewinds to before a message, like Claude Code's Esc Esc (B59): the conversation (the
 * message and everything after it leave the chat, and the message goes back in the
 * composer), the code (files as they were), or both. Each choice is offered only when its
 * preview says it can be done.
 */
export function RewindSheet({ sessionId, eventId, onClose, onRestore }: Props) {
  const { actions } = useStore();
  const [code, setCode] = useState<Loaded>(undefined);
  const [talk, setTalk] = useState<Loaded>(undefined);
  const [pendingShared, setPendingShared] = useState<Restore | null>(null);

  useEffect(() => {
    let live = true;
    void actions.rewindPreview(sessionId, eventId, "code").then((found) => {
      if (live) setCode(found);
    });
    void actions.rewindPreview(sessionId, eventId, "conversation").then((found) => {
      if (live) setTalk(found);
    });
    return () => {
      live = false;
    };
  }, [actions, sessionId, eventId]);

  const files = changesFiles(code);
  const conversation = talk?.can_rewind === true;
  const sharedFiles = code?.shared_files ?? [];
  if (pendingShared !== null && sharedFiles.length > 0) {
    return (
      <SharedRewindConfirm
        sharedFiles={sharedFiles}
        onClose={onClose}
        onConfirm={() => {
          onClose();
          onRestore(pendingShared, true);
        }}
      />
    );
  }
  const choice = (restore: Restore, label: string, enabled: boolean) => (
    <button
      className="asi mid"
      disabled={!enabled}
      onClick={() => {
        if (restore !== "conversation" && sharedFiles.length > 0) {
          setPendingShared(restore);
          return;
        }
        onClose();
        onRestore(restore);
      }}
    >
      {label}
    </button>
  );

  return (
    <ActionSheet
      label="Rewind?"
      role="alertdialog"
      onClose={onClose}
      title={
        <>
          <b>Rewind?</b>
          <span className="rwp">{codeLine(code)}</span>
          {talk?.can_rewind === false && (
            <span className="rwp">
              {talk.error ?? "The conversation cannot be rewound to before this message."}
            </span>
          )}
          Restoring the conversation takes this message and everything after it out of the chat, and
          puts the message back in the composer.
        </>
      }
    >
      {choice("conversation", "Restore conversation", conversation)}
      {choice("code", "Restore code", files)}
      {choice("both", "Restore conversation and code", conversation && files)}
    </ActionSheet>
  );
}

function SharedRewindConfirm({
  sharedFiles,
  onClose,
  onConfirm,
}: {
  sharedFiles: SharedRewindFile[];
  onClose: () => void;
  onConfirm: () => void;
}) {
  const peers = Array.from(
    new Map(
      sharedFiles.flatMap((f) => f.others).map((peer) => [peer.session_id ?? "__you__", peer]),
    ).values(),
  );
  return (
    <ActionSheet
      label="Undo another chat's edits?"
      role="alertdialog"
      onClose={onClose}
      title={
        <>
          <b>Undo edits from {formatPeerNames(peers)}?</b>
          {sharedFiles.map((item) => (
            <span key={item.path} className="rwp">
              {item.path} ({formatPeerNames(item.others)})
            </span>
          ))}
          Restoring these files will undo those edits too.
        </>
      }
    >
      <button className="asi bad" onClick={onConfirm}>
        Restore anyway
      </button>
    </ActionSheet>
  );
}

interface EditProps {
  // The code preview that found changed files.
  preview: RewindPreview;
  onClose: () => void;
  onEdit: (restore: Restore, confirmShared?: boolean) => void;
}

/** Editing a message after files changed since it: restore them too, or keep them. */
export function EditSheet({ preview, onClose, onEdit }: EditProps) {
  const [confirming, setConfirming] = useState(false);
  const sharedFiles = preview.shared_files ?? [];
  if (confirming && sharedFiles.length > 0) {
    return (
      <SharedRewindConfirm
        sharedFiles={sharedFiles}
        onClose={onClose}
        onConfirm={() => {
          onClose();
          onEdit("both", true);
        }}
      />
    );
  }
  const pick = (restore: Restore) => () => {
    if (restore !== "conversation" && sharedFiles.length > 0) {
      setConfirming(true);
      return;
    }
    onClose();
    onEdit(restore);
  };
  return (
    <ActionSheet
      label="Files changed since this message"
      role="alertdialog"
      onClose={onClose}
      title={
        <>
          <b>Files changed since this message</b>
          <span className="rwp">{changes(preview)}</span>
          Editing takes this message and everything after it out of the chat.
        </>
      }
    >
      <button className="asi" onClick={pick("both")}>
        Edit and restore code
      </button>
      <button className="asi" onClick={pick("conversation")}>
        Edit message only
      </button>
    </ActionSheet>
  );
}
