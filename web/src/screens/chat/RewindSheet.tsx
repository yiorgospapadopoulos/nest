import { useEffect, useState } from "react";
import type { Restore, RewindPreview, SharedRewindFile } from "../../api/types.ts";
import { useActions } from "../../store/context.ts";
import { ActionSheet } from "../../ui/Sheet.tsx";
import { rewindWarning } from "../approvals/shared.ts";
import { changes, changesFiles, type RestoreOutcome } from "./rewind.ts";

interface Props {
  sessionId: string;
  // The user message to rewind to before.
  eventId: number;
  onClose: () => void;
  onRestore: (restore: Restore, confirmShared?: boolean) => Promise<RestoreOutcome>;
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
  const actions = useActions();
  const [code, setCode] = useState<Loaded>(undefined);
  const [talk, setTalk] = useState<Loaded>(undefined);
  const asking = useSharedAsk(onRestore, onClose);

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
  if (asking.confirm !== null) return asking.confirm;
  const choice = (restore: Restore, label: string, enabled: boolean) => (
    <button
      className="asi mid"
      disabled={!enabled || asking.restoring}
      onClick={() => {
        asking.pick(restore, restore === "conversation" ? [] : sharedFiles);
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

/**
 * The rewind's answer, waited for with the sheet open: a refusal for someone else's later
 * edits turns the sheet into the question, which the preview may already have asked.
 */
function useSharedAsk(
  onRestore: (restore: Restore, confirmShared?: boolean) => Promise<RestoreOutcome>,
  onClose: () => void,
) {
  const [restoring, setRestoring] = useState(false);
  const [asked, setAsked] = useState<{ restore: Restore; files: SharedRewindFile[] } | null>(null);
  const send = (restore: Restore, confirmShared: boolean) => {
    setRestoring(true);
    void onRestore(restore, confirmShared).then((outcome) => {
      if (Array.isArray(outcome)) {
        setAsked({ restore, files: outcome });
        setRestoring(false);
      } else onClose();
    });
  };
  const confirm =
    asked === null ? null : (
      <SharedRewindConfirm
        sharedFiles={asked.files}
        restoring={restoring}
        onClose={onClose}
        onConfirm={() => {
          send(asked.restore, true);
        }}
      />
    );
  return {
    restoring,
    confirm,
    // Asks first when the preview already found someone else's edits.
    pick: (restore: Restore, shared: SharedRewindFile[]) => {
      if (shared.length > 0) setAsked({ restore, files: shared });
      else send(restore, false);
    },
  };
}

function SharedRewindConfirm({
  sharedFiles,
  restoring,
  onClose,
  onConfirm,
}: {
  sharedFiles: SharedRewindFile[];
  restoring: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const warning = rewindWarning(sharedFiles);
  return (
    <ActionSheet
      label={warning.text}
      role="alertdialog"
      onClose={onClose}
      title={
        <>
          {warning.text}
          {warning.files.map((line) => (
            <span key={line} className="rwp">
              {line}
            </span>
          ))}
        </>
      }
    >
      <button className="asi bad" disabled={restoring} onClick={onConfirm}>
        Restore anyway
      </button>
    </ActionSheet>
  );
}

interface EditProps {
  // The code preview that found changed files.
  preview: RewindPreview;
  onClose: () => void;
  onEdit: (restore: Restore, confirmShared?: boolean) => Promise<RestoreOutcome>;
}

/** Editing a message after files changed since it: restore them too, or keep them. */
export function EditSheet({ preview, onClose, onEdit }: EditProps) {
  const asking = useSharedAsk(onEdit, onClose);
  if (asking.confirm !== null) return asking.confirm;
  const sharedFiles = preview.shared_files ?? [];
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
      <button
        className="asi"
        disabled={asking.restoring}
        onClick={() => {
          asking.pick("both", sharedFiles);
        }}
      >
        Edit and restore code
      </button>
      <button
        className="asi"
        disabled={asking.restoring}
        onClick={() => {
          asking.pick("conversation", []);
        }}
      >
        Edit message only
      </button>
    </ActionSheet>
  );
}
