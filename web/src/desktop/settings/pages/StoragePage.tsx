import { useEffect, useState } from "react";
import type { StorageUsage, StoredAttachment } from "../../../api/types.ts";
import { useActions } from "../../../store/context.ts";
import { Alert } from "../../sheets/Alert.tsx";
import { Button } from "../../ui/controls.tsx";
import {
  attachmentSource,
  bytes,
  PART_HELP,
  PART_NAMES,
  shareText,
  storageParts,
} from "../parts1/words.ts";
import { SettingsListRow, SettingsRow, SettingsSection, Value } from "../rows.tsx";
import "../parts1/parts1.css";

/** The space Nest uses by part (B86), and the large attachments to clean up. */
export function StoragePage() {
  const actions = useActions();
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  useEffect(() => {
    let live = true;
    void actions.storage().then((found) => {
      if (live) setUsage(found);
    });
    return () => {
      live = false;
    };
  }, [actions]);
  return (
    <>
      <SettingsSection bare>
        {usage === null ? (
          <div className="dks-rows">
            <SettingsRow label="Space used">
              <Value text="-" />
            </SettingsRow>
          </div>
        ) : (
          <SpaceUsed usage={usage} />
        )}
      </SettingsSection>
      <CleanUp usage={usage} />
    </>
  );
}

const width = (share: number) => `${String(100 * share)}%`;

/** The total and its parts side by side, then a row for each with its own bar. */
function SpaceUsed({ usage }: { usage: StorageUsage }) {
  const parts = storageParts(usage);
  const largest = parts[0]?.bytes ?? 0;
  return (
    <>
      <div className="dkst-total">
        <b aria-label="Space used">{bytes(usage.total_bytes)}</b>
        <span className="dkst-all" aria-hidden="true">
          {parts
            .filter((part) => part.bytes > 0)
            .map(({ part, share }) => (
              <i key={part} className={`p-${part}`} style={{ flexGrow: share }} />
            ))}
        </span>
      </div>
      <div className="dks-rows">
        {parts.map(({ part, bytes: size, share }) => (
          <SettingsRow
            key={part}
            label={PART_NAMES[part]}
            help={PART_HELP[part]}
            caption={shareText(share)}
            mid={
              size > 0 && (
                <i
                  className={`dkst-bar p-${part}`}
                  style={{ width: width(size / largest) }}
                  aria-hidden="true"
                />
              )
            }
          >
            <span className="dkst-size">{bytes(size)}</span>
          </SettingsRow>
        ))}
      </div>
    </>
  );
}

/** The largest attachments, listed on Review to delete the ones no longer needed. */
function CleanUp({ usage }: { usage: StorageUsage | null }) {
  const actions = useActions();
  const [attachments, setAttachments] = useState<StoredAttachment[] | null>(null);
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<StoredAttachment | null>(null);
  const [busy, setBusy] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    void actions.largeAttachments().then((found) => {
      if (live) setAttachments(found);
    });
    return () => {
      live = false;
    };
  }, [actions]);

  const review = async () => {
    setOpen(true);
    const found = await actions.largeAttachments();
    if (found !== null) setAttachments(found);
  };

  const remove = async (attachment: StoredAttachment) => {
    setBusy((ids) => [...ids, attachment.id]);
    const done = await actions.deleteAttachment(attachment);
    setBusy((ids) => ids.filter((id) => id !== attachment.id));
    if (done) setAttachments((list) => list?.filter((a) => a.id !== attachment.id) ?? null);
  };

  const count = attachments?.length ?? 0;
  return (
    <SettingsSection title="Clean up">
      <SettingsRow
        label="Large attachments"
        {...(count > 0 && {
          caption: count === 1 ? "1 file" : `${String(count)} files`,
          mid: <Large attachments={attachments ?? []} usage={usage} />,
        })}
      >
        {open ? (
          <Button
            onClick={() => {
              setOpen(false);
            }}
          >
            Done
          </Button>
        ) : (
          <Button onClick={() => void review()}>Review</Button>
        )}
      </SettingsRow>
      {open && attachments !== null && (
        <div className="dkst-files">
          {count === 0 && <p>No attachments</p>}
          {attachments.map((attachment) => (
            <SettingsListRow
              key={attachment.id}
              title={attachment.name}
              detail={`${bytes(attachment.bytes)} · ${attachmentSource(attachment)}`}
              trailing={
                <Button
                  kind="danger"
                  aria-label={`Delete ${attachment.name}`}
                  disabled={busy.includes(attachment.id)}
                  onClick={() => {
                    setDeleting(attachment);
                  }}
                >
                  Delete
                </Button>
              }
            />
          ))}
        </div>
      )}
      {deleting !== null && (
        <Alert
          title={`Delete ${deleting.name}?`}
          message="It is deleted for good. Its chat shows that it is gone."
          actions={[
            { title: "Delete", kind: "destructive", onSelect: () => void remove(deleting) },
          ]}
          onClose={() => {
            setDeleting(null);
          }}
        />
      )}
    </SettingsSection>
  );
}

/** How much of the space attachments take is these files, on the scale of the bars above. */
function Large({
  attachments,
  usage,
}: {
  attachments: StoredAttachment[];
  usage: StorageUsage | null;
}) {
  const size = attachments.reduce((sum, attachment) => sum + attachment.bytes, 0);
  const all = Math.max(size, usage?.attachments_bytes ?? 0);
  const largest = usage === null ? all : Math.max(all, storageParts(usage)[0]?.bytes ?? 0);
  return (
    <span className="dkst-large">
      <span style={{ width: width((0.6 * all) / largest) }} aria-hidden="true">
        <i style={{ width: width(size / all) }} />
      </span>
      {bytes(size)} of {bytes(all)}
    </span>
  );
}
