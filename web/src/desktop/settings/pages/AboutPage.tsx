import { useEffect, useMemo, useState } from "react";
import type { SetupCheck, SetupReport } from "../../../api/types.ts";
import { releaseDay } from "../../../format.ts";
import { useActions, useStore } from "../../../store/context.ts";
import { page } from "../../../store/page.ts";
import {
  engineChange,
  readyUpdate,
  restartQuestion,
  useUpdateRestart,
  type ReadyUpdate,
} from "../../../store/updates.ts";
import { Fireflies } from "../../../ui/Fireflies.tsx";
import { useApi, useBridge } from "../../context.ts";
import { useNotified } from "../../setup/useNotified.ts";
import { Alert } from "../../sheets/Alert.tsx";
import { SheetFrame } from "../../sheets/SheetFrame.tsx";
import { useShell } from "../../shell/context.ts";
import { useRelaunch } from "../../shell/useRelaunch.ts";
import { Button, Toggle } from "../../ui/controls.tsx";
import { Failure, SettingsRow, SettingsSection, WarningLine } from "../rows.tsx";
import { appAnswers } from "./appAnswers.ts";
import { BugReportSheet } from "./BugReportSheet.tsx";
import { CheckNestSheet } from "./CheckNestSheet.tsx";
import { ReleaseNotesList } from "./ReleaseNotesList.tsx";
import "../parts1/parts1.css";

/** The installed version and its updates, what is new, and what helps when Nest misbehaves. */
export function AboutPage() {
  return (
    <>
      <SettingsSection bare>
        <div className="dks-rows dkab-version">
          <VersionRow />
          <UndoUpdateRow />
          <WhatsNewRow />
          <ReportRow />
        </div>
      </SettingsSection>
      <SettingsSection title="When something is wrong">
        <RestartRow />
        <SearchIndexRow />
        <SetupRow />
        <PerformanceRow />
      </SettingsSection>
      <UninstallRow />
    </>
  );
}

/** "0.1.4 is ready", then a line for each engine with a new version. */
const readyText = ({ app, engines }: ReadyUpdate) =>
  [...(app === null ? [] : [`${app.version} is ready`]), ...engines.map(engineChange)].join("\n");

/** The version, with the strip's update and button whether or not the strip was hidden. */
function VersionRow() {
  const { state, actions } = useStore();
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
  const relaunch = useRelaunch();
  const ready = readyUpdate(state.updates, "app");
  const question = relaunch.asking === null ? null : restartQuestion("relaunch", relaunch.asking);
  return (
    <>
      <SettingsRow label={version === null ? "Nest" : `Nest ${version}`}>
        {ready !== null && (
          <>
            <span className="dks-val lines">{readyText(ready)}</span>
            <Button
              kind="primary"
              disabled={ready.relaunching}
              onClick={() => void relaunch.start()}
            >
              {ready.relaunching ? "Relaunching..." : "Relaunch to update"}
            </Button>
          </>
        )}
      </SettingsRow>
      {question !== null && (
        <Alert
          title={question.title}
          message={question.about}
          actions={[{ title: question.action, onSelect: relaunch.confirm }]}
          onClose={relaunch.cancel}
        />
      )}
    </>
  );
}

/** Back to the version before the last update, while there is one to go back to. */
function UndoUpdateRow() {
  const { state } = useStore();
  const undo = useUpdateRestart("undo");
  const undoing = undo.restarting === "undo";
  if (state.updates.status?.can_undo !== true && !undoing) return null;
  const before = state.updates.status?.undo_version ?? null;
  const question = undo.asking === null ? null : restartQuestion("undo", undo.asking, before);
  return (
    <>
      <SettingsRow label="Undo update">
        {undoing && <Fireflies />}
        <Button disabled={undo.restarting !== null} onClick={() => void undo.start()}>
          {before === null ? "Undo" : `Go back to ${before}`}
        </Button>
      </SettingsRow>
      {question !== null && (
        <Alert
          title={question.title}
          message={question.about}
          actions={[{ title: question.action, onSelect: undo.confirm }]}
          onClose={undo.cancel}
        />
      )}
    </>
  );
}

// How many of the newest version's changes the row lists; All versions has every one.
const FIRST_CHANGES = 4;

/** The newest version's changes, and every version's in a sheet (B175). */
function WhatsNewRow() {
  const { state } = useStore();
  const [open, setOpen] = useState(false);
  const release = state.settings.releaseNotes?.releases[0];
  if (release === undefined) return null;
  const more = release.changes.length - FIRST_CHANGES;
  return (
    <>
      <SettingsRow
        label="What's new"
        caption={releaseDay(release.date, new Date(), "short")}
        mid={
          <ul className="dkab-new">
            {release.changes.slice(0, FIRST_CHANGES).map((change) => (
              <li key={change}>{change}</li>
            ))}
            {more > 0 && <li className="more">and {more} more</li>}
          </ul>
        }
      >
        <Button
          onClick={() => {
            setOpen(true);
          }}
        >
          All versions
        </Button>
      </SettingsRow>
      {open && (
        <SheetFrame
          title="What's new"
          onClose={() => {
            setOpen(false);
          }}
        >
          <ReleaseNotesList />
        </SheetFrame>
      )}
    </>
  );
}

/** A bug report, read in full before anything else. */
function ReportRow() {
  const actions = useActions();
  const api = useApi();
  const bridge = useBridge();
  const [reporting, setReporting] = useState(false);
  const [report, setReport] = useState<SetupReport | null>(null);
  const makeReport = () => {
    setReporting(true);
    appAnswers(bridge)
      .then((answers) => api.setupReport(answers))
      .then(setReport, (error: unknown) => {
        actions.toast(error instanceof Error ? error.message : String(error), "error");
      })
      .finally(() => {
        setReporting(false);
      });
  };
  return (
    <>
      <SettingsRow label="Report a bug">
        {reporting && <Fireflies />}
        <Button disabled={reporting} onClick={makeReport}>
          Write a report
        </Button>
      </SettingsRow>
      {report !== null && (
        <BugReportSheet
          report={report}
          onClose={() => {
            setReport(null);
          }}
        />
      )}
    </>
  );
}

/**
 * Restart Nest (B60): after a confirmation the Nest service restarts and the window loads
 * again once it answers; when it does not come back, the page says so.
 */
function RestartRow() {
  const { state, actions } = useStore();
  const [confirming, setConfirming] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [failed, setFailed] = useState(false);
  const working = Object.values(state.sessions).filter(
    (s) => s.state === "running" || s.state === "starting",
  ).length;

  const restart = async () => {
    setRestarting(true);
    setFailed(false);
    const result = await actions.restartService();
    if (result === "back") {
      page.reload();
      return;
    }
    setRestarting(false);
    setFailed(result === "timeout");
  };

  return (
    <>
      <SettingsRow
        label="Restart Nest"
        mid={
          working > 0 ? (
            <WarningLine
              text={
                working === 1
                  ? "Stops the chat working now"
                  : `Stops the ${String(working)} chats working now`
              }
            />
          ) : undefined
        }
      >
        {restarting && <Fireflies />}
        <Button
          disabled={restarting}
          onClick={() => {
            setConfirming(true);
          }}
        >
          Restart
        </Button>
      </SettingsRow>
      {failed && <Failure text="Nest did not come back." />}
      {confirming && (
        <Alert
          title="Restart Nest?"
          message="Running turns stop and carry on by themselves after the restart."
          actions={[{ title: "Restart", onSelect: () => void restart() }]}
          onClose={() => {
            setConfirming(false);
          }}
        />
      )}
    </>
  );
}

function SearchIndexRow() {
  const actions = useActions();
  const [rebuilding, setRebuilding] = useState(false);
  const rebuild = async () => {
    setRebuilding(true);
    await actions.rebuildSearch();
    setRebuilding(false);
  };
  return (
    <SettingsRow label="Rebuild the search index">
      {rebuilding && <Fireflies />}
      <Button disabled={rebuilding} onClick={() => void rebuild()}>
        Rebuild
      </Button>
    </SettingsRow>
  );
}

/** Every check, what is done and what is missing; the guide itself shows only at first start. */
function SetupRow() {
  const api = useApi();
  const [open, setOpen] = useState(false);
  const [notified] = useNotified();
  const [checks, setChecks] = useState<SetupCheck[] | null>(null);
  // Read again when the sheet closes, as it fixes things.
  useEffect(() => {
    if (open) return undefined;
    let live = true;
    api.setupChecks().then(
      (found) => {
        if (live) setChecks(found.checks);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [api, open]);
  // The daemon cannot tell whether a notification reaches this desktop; the app can.
  const done = useMemo(
    () =>
      (checks ?? [])
        .filter((check) => check.state !== "not_applicable" || check.id === "notifications")
        .map((check) => (check.id === "notifications" ? notified : check.state === "ok"))
        .sort((a, b) => Number(b) - Number(a)),
    [checks, notified],
  );
  return (
    <>
      <SettingsRow
        label="Check setup"
        caption={
          done.length === 0
            ? undefined
            : `${String(done.filter(Boolean).length)} of ${String(done.length)} done`
        }
      >
        <Button
          aria-label="Open Check setup"
          onClick={() => {
            setOpen(true);
          }}
        >
          Open
        </Button>
      </SettingsRow>
      {open && (
        <CheckNestSheet
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function PerformanceRow() {
  const shell = useShell();
  return (
    <SettingsRow label="Performance">
      <Button
        aria-label="Open Performance"
        onClick={() => {
          shell.openSettings({ page: "performance" });
        }}
      >
        Open
      </Button>
    </SettingsRow>
  );
}

/**
 * Uninstall Nest, on a released install only (B130): `nest uninstall` runs on its own, so
 * it outlives the app and the service, and the app quits. Chats, settings and secrets stay
 * unless the user chooses to delete them too.
 */
function UninstallRow() {
  const actions = useActions();
  const bridge = useBridge();
  const [released, setReleased] = useState(false);
  const [asking, setAsking] = useState(false);
  const [deleteData, setDeleteData] = useState(false);
  useEffect(() => {
    let live = true;
    void bridge
      .installState()
      .then((found) => {
        if (live) setReleased(found?.released === true);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [bridge]);
  if (!released) return null;
  const uninstall = () => {
    bridge.uninstall(deleteData).catch((error: unknown) => {
      actions.toast(error instanceof Error ? error.message : String(error), "error");
    });
  };
  return (
    <div className="dks-apart">
      <SettingsRow label="Uninstall Nest">
        <Button
          kind="danger"
          onClick={() => {
            setDeleteData(false);
            setAsking(true);
          }}
        >
          Uninstall
        </Button>
      </SettingsRow>
      {asking && (
        <Alert
          title="Uninstall Nest?"
          message={
            deleteData
              ? "Nest, its background service, and your chats, settings and secrets are deleted."
              : "Nest and its background service are removed. Your chats, settings and secrets stay."
          }
          actions={[{ title: "Uninstall", kind: "destructive", onSelect: uninstall }]}
          onClose={() => {
            setAsking(false);
          }}
        >
          <div className="dks-alertopt">
            <span>Also delete chats, settings and secrets</span>
            <Toggle
              label="Also delete chats, settings and secrets"
              checked={deleteData}
              onChange={setDeleteData}
            />
          </div>
        </Alert>
      )}
    </div>
  );
}
