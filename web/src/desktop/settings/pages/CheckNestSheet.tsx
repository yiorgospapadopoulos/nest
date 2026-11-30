import { useMemo } from "react";
import type { SetupCheck } from "../../../api/types.ts";
import { Fireflies } from "../../../ui/Fireflies.tsx";
import { SheetFrame } from "../../sheets/SheetFrame.tsx";
import { FixAction, StepMark, TestNotification } from "../../setup/parts.tsx";
import { useNotified } from "../../setup/useNotified.ts";
import type { Mark } from "../../setup/steps.ts";
import { useChecks } from "../../setup/useChecks.ts";
import { useShell } from "../../shell/context.ts";
import { Button } from "../../ui/controls.tsx";
import { Note } from "../rows.tsx";

const MARKS: Record<SetupCheck["state"], Mark> = {
  ok: "ok",
  missing: "now",
  warning: "now",
  not_applicable: "todo",
};

/** A check with nothing to say, such as Dictation on Linux, does not apply here at all. */
const shown = (check: SetupCheck) =>
  check.state !== "not_applicable" || check.message !== "" || check.detail !== null;

function CheckRow({
  check,
  onOpenNotifications,
}: {
  check: SetupCheck;
  onOpenNotifications: () => void;
}) {
  // The daemon cannot tell whether a notification reaches this desktop; the app can.
  const appAnswers = check.id === "notifications";
  // ntfy is optional and set up in Settings, so its row leads there (B173).
  const ntfy = check.id === "ntfy" && check.state !== "ok";
  const message = appAnswers ? "" : check.message;
  const [notified, markNotified] = useNotified();
  return (
    <div className="su-check">
      <StepMark mark={appAnswers && notified ? "ok" : MARKS[check.state]} />
      <div className="su-check-head">
        {check.title}
        {check.detail !== null && <span>{check.detail}</span>}
      </div>
      {(message !== "" || check.fix !== null || appAnswers || ntfy) && (
        <div className="su-check-more">
          {message !== "" && <p className="su-line">{message}</p>}
          {check.fix !== null && <FixAction fix={check.fix} />}
          {appAnswers && <TestNotification onSent={markNotified} />}
          {ntfy && (
            <div>
              <Button onClick={onOpenNotifications}>Open Notifications</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** One list, what matters most on top: missing, then warnings, the optional, what is fine. */
const ranked = (checks: readonly SetupCheck[]) =>
  checks.filter(shown).sort((a, b) => a.rank - b.rank);

/** Every check with its message and fix, the same list `nest doctor` prints. */
export function CheckNestSheet({ onClose }: { onClose: () => void }) {
  const shell = useShell();
  const { checks, checking, refresh } = useChecks();
  const list = useMemo(() => (checks === null ? null : ranked(checks)), [checks]);
  return (
    <SheetFrame
      title="Set up Nest"
      onClose={onClose}
      footer={
        <>
          {checking && <Fireflies />}
          <Button size="large" disabled={checking} onClick={refresh}>
            Check again
          </Button>
        </>
      }
    >
      {list === null ? (
        !checking && <Note>The checks could not run.</Note>
      ) : (
        <div className="su-checks">
          {list.map((check) => (
            <CheckRow
              key={check.id}
              check={check}
              onOpenNotifications={() => {
                onClose();
                shell.openSettings({ page: "notifications" });
              }}
            />
          ))}
        </div>
      )}
    </SheetFrame>
  );
}
