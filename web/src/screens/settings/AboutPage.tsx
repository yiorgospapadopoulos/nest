import { useEffect, useState } from "react";
import { releaseDay } from "../../format.ts";
import { useActions, useStore } from "../../store/context.ts";
import { page } from "../../store/page.ts";
import {
  readyUpdate,
  restartQuestion,
  updateChanges,
  useUpdateRestart,
} from "../../store/updates.ts";
import { Sheet } from "../../ui/Sheet.tsx";
import { Confirm } from "../pixies/Confirm.tsx";
import { ReleaseNotesList } from "./ReleaseNotesList.tsx";
import { LinkRow, Row, Section, Warning } from "./rows.tsx";

/**
 * The installed version and its updates, what is new (B175), and what helps when Nest
 * misbehaves (B177.8.9).
 */
export function AboutPage({ onPerformance }: { onPerformance: () => void }) {
  const actions = useActions();
  return (
    <>
      <Section>
        <VersionRow />
        <UpdateRow />
        <UndoUpdateRow />
        <WhatsNewRow />
      </Section>
      <Section title="When something is wrong">
        <RestartRow />
        <Row label="Search index">
          <button className="b" onClick={() => void actions.rebuildSearch()}>
            Rebuild
          </button>
        </Row>
        <LinkRow icon={null} label="Performance" onOpen={onPerformance} />
      </Section>
    </>
  );
}

function VersionRow() {
  const actions = useActions();
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void actions.version().then((found) => {
      if (live) setVersion(found);
    });
    return () => {
      live = false;
    };
  }, [actions]);
  return (
    <Row label="Version">
      <span className="sval mono">{version ?? "..."}</span>
    </Row>
  );
}

// How many of the newest version's changes the row lists; All versions has every one.
const FIRST_CHANGES = 4;

/** The newest version's changes, and every version's in a sheet. */
function WhatsNewRow() {
  const { state } = useStore();
  const [open, setOpen] = useState(false);
  const release = state.settings.releaseNotes?.releases[0];
  if (release === undefined) return null;
  const more = release.changes.length - FIRST_CHANGES;
  return (
    <>
      <Row
        label={
          <>
            <span>What&apos;s new</span>
            <span className="hint">{releaseDay(release.date, new Date(), "short")}</span>
          </>
        }
      >
        <button
          className="b"
          onClick={() => {
            setOpen(true);
          }}
        >
          All versions
        </button>
      </Row>
      <ul className="srow rnotes ft-newest">
        {release.changes.slice(0, FIRST_CHANGES).map((change) => (
          <li key={change}>{change}</li>
        ))}
        {more > 0 && <li>and {more} more</li>}
      </ul>
      {open && (
        <Sheet
          title="What's new"
          onClose={() => {
            setOpen(false);
          }}
        >
          <div className="set">
            <ReleaseNotesList />
          </div>
        </Sheet>
      )}
    </>
  );
}

type Phase = "idle" | "confirm" | "restarting" | "failed";

/** The daemon restarts, then the page loads again. */
function RestartRow() {
  const { state, actions } = useStore();
  const [phase, setPhase] = useState<Phase>("idle");
  const restarting = phase === "restarting";
  const working = Object.values(state.sessions).filter(
    (s) => s.state === "running" || s.state === "starting",
  ).length;

  const restart = async () => {
    setPhase("restarting");
    const result = await actions.restartService();
    if (result === "back") page.reload();
    else setPhase(result === null ? "idle" : "failed");
  };

  return (
    <>
      <Row
        label={
          <>
            <span>Restart Nest</span>
            {working > 0 && (
              <Warning
                text={
                  working === 1
                    ? "Stops the chat working now"
                    : `Stops the ${String(working)} chats working now`
                }
              />
            )}
          </>
        }
      >
        <button
          className="b"
          disabled={restarting}
          onClick={() => {
            setPhase("confirm");
          }}
        >
          {restarting ? "Restarting..." : "Restart"}
        </button>
      </Row>
      {phase === "failed" && (
        <p className="srow note" role="alert">
          Nest did not come back. Check that the Mac is awake, then reload.
        </p>
      )}
      {phase === "confirm" && (
        <Confirm
          title="Restart Nest?"
          about="Running turns stop and carry on by themselves after the restart."
          action="Restart"
          onConfirm={() => void restart()}
          onClose={() => {
            setPhase("idle");
          }}
        />
      )}
    </>
  );
}

/** The strip's update and button, here whether or not the strip was hidden. */
function UpdateRow() {
  const { state } = useStore();
  const relaunch = useUpdateRestart("relaunch");
  const ready = readyUpdate(state.updates, "phone");
  if (ready === null) return null;
  return (
    <>
      <Row label="Update available">
        <span className="sval mono lines">{updateChanges(ready)}</span>
        <button className="b" disabled={ready.relaunching} onClick={() => void relaunch.start()}>
          {ready.relaunching ? "Relaunching..." : "Relaunch to update"}
        </button>
      </Row>
      {relaunch.asking !== null && (
        <Confirm
          {...restartQuestion("relaunch", relaunch.asking)}
          neutral
          onConfirm={relaunch.confirm}
          onClose={relaunch.cancel}
        />
      )}
    </>
  );
}

/** Back to the engines before the last update, while there are any to go back to. */
function UndoUpdateRow() {
  const { state } = useStore();
  const undo = useUpdateRestart("undo");
  const undoing = undo.restarting === "undo";
  if (state.updates.status?.can_undo !== true && !undoing) return null;
  return (
    <>
      <Row label="Undo update">
        <button className="b" disabled={undo.restarting !== null} onClick={() => void undo.start()}>
          {undoing ? "Undoing..." : "Undo"}
        </button>
      </Row>
      {undo.asking !== null && (
        <Confirm
          {...restartQuestion("undo", undo.asking, state.updates.status?.undo_version ?? null)}
          neutral
          onConfirm={undo.confirm}
          onClose={undo.cancel}
        />
      )}
    </>
  );
}
