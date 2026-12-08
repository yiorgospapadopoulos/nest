import { useEffect, type ReactNode } from "react";
import type { FileDiff, SessionDiff } from "../../api/types.ts";
import { DiffStats } from "../../ui/bits.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import { COMMIT_TITLE, formatPeerNames, sharedOwnerOptions, type Review } from "./hooks.ts";

interface Props {
  review: Review;
  onClose: () => void;
  // The review actions.
  footer: ReactNode;
}

/** The session's work as a full-screen unified diff, loaded again each time it opens. */
export function DiffSheet({ review, onClose, footer }: Props) {
  const { diff, loadDiff } = review;

  useEffect(() => {
    loadDiff();
  }, [loadDiff]);

  return (
    <Sheet title={review.title} onClose={onClose} full footer={footer}>
      {diff === null &&
        (review.diffFailed ? (
          <p className="note">The changes could not be loaded.</p>
        ) : (
          <p className="note">Loading changes...</p>
        ))}
      {diff !== null && (
        <>
          <ReviewHead diff={diff} commitOnly={review.commitOnly} />
          <div className="dsum">
            <DiffStats {...diff.stats} />
          </div>
          {diff.files.length === 0 && <p className="note">No changes against the base.</p>}
          {diff.files.map((file) => (
            <FileView key={file.path} file={file} review={review} />
          ))}
        </>
      )}
    </Sheet>
  );
}

/** On a review card: where approving goes, once loaded. */
export function ReviewSummary({ review }: { review: Review }) {
  if (review.diff !== null) {
    return (
      <>
        <ReviewHead diff={review.diff} commitOnly={review.commitOnly} />
        {review.heldBackFiles.length > 0 && (
          <p className="note">
            {review.heldBackFiles.length === 1
              ? "1 shared file is held back. Open View changes to pick which chat takes it."
              : `${String(review.heldBackFiles.length)} shared files are held back. Open View changes to pick which chat takes each.`}
          </p>
        )}
      </>
    );
  }
  if (!review.diffFailed) return null;
  return (
    <p className="note">
      The changes could not be loaded.{" "}
      <button className="lnk" onClick={review.loadDiff}>
        Try again
      </button>
    </p>
  );
}

/**
 * Approve, and beside "Approve and push to #N" the plain "Approve and commit" that only
 * commits (B101).
 */
export function ApproveButtons({
  review,
  message,
  primary = "b-pri",
}: {
  review: Review;
  message: string;
  primary?: string;
}) {
  const disabled = review.busy || !review.ready || !review.hasCommittable;
  return (
    <>
      <button
        className={`b ${primary}`}
        disabled={disabled}
        onClick={() => void review.approve(message)}
      >
        {review.approveLabel}
      </button>
      {review.offersCommitOnly && (
        <button
          className="b"
          disabled={disabled}
          onClick={() => void review.approveCommitOnly(message)}
        >
          {COMMIT_TITLE}
        </button>
      )}
    </>
  );
}

/** Where approving pushes or only commits. */
export function ReviewHead({ diff, commitOnly }: { diff: SessionDiff; commitOnly: boolean }) {
  if (diff.head.branch === null) return null;
  return (
    <p className="dpush">
      <Icon name="branch" />
      {commitOnly ? `Commits to ${diff.head.branch}, not pushed` : `Pushes to ${diff.head.branch}`}
    </p>
  );
}

function FileView({ file, review }: { file: FileDiff; review: Review }) {
  const name = file.old_path === null ? file.path : `${file.old_path} → ${file.path}`;
  const shared = file.shared ?? null;
  const options = sharedOwnerOptions(file, review.sessionId, review.title);
  return (
    <section className="dfile" aria-label={file.path}>
      <div className="dfh">
        <Icon name="file" />
        <span>{name}</span>
        {shared !== null && (
          <span className={shared.held_back ? "dshared held" : "dshared"}>
            {shared.held_back ? "Shared · Held back" : "Shared · This chat"}
          </span>
        )}
      </div>
      {shared !== null && (
        <div className="dsharedbar">
          <span>Also edited by {formatPeerNames(shared.others)}.</span>
          <select
            aria-label={`Chat to take ${file.path}`}
            value={shared.taken_by ?? ""}
            disabled={review.claiming === file.path}
            onChange={(event) => {
              const value = event.target.value;
              void review.claimSharedFile(
                file.path,
                value === "" ? null : value,
                shared.content_oid,
              );
            }}
          >
            {options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      )}
      {file.binary && <div className="dnote">Binary file</div>}
      {file.nested_repository && <div className="dnote">Nested repository, not committed</div>}
      {file.hunks.map((hunk) => (
        <div key={`${String(hunk.old_start)}-${String(hunk.new_start)}`}>
          <div className="dhh">
            @@ -{hunk.old_start},{hunk.old_lines} +{hunk.new_start},{hunk.new_lines} @@{" "}
            {hunk.header}
          </div>
          {hunk.lines.map((line, i) => {
            const kind = line.kind === "add" ? "a" : line.kind === "delete" ? "d" : "";
            const sign = line.kind === "add" ? "+" : line.kind === "delete" ? "-" : " ";
            return (
              <div key={i} className={`dl ${kind}`}>
                <span>{line.new_line ?? line.old_line}</span>
                <b>{sign}</b>
                <code>{line.text}</code>
              </div>
            );
          })}
        </div>
      ))}
      {file.truncated && <div className="dnote">More lines on the Mac</div>}
    </section>
  );
}
