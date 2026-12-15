import { useEffect, useState } from "react";
import type {
  NotificationSettings,
  NotifyKind,
  QuietHours,
  ReportSeverity,
  UsageSettings,
} from "../../api/types.ts";
import { browserPushEnv, pushStatus, type PushStatus } from "../../pwa/push.ts";
import { useActions, useStore } from "../../store/context.ts";
import { withCurrent } from "./choices.ts";
import { KINDS } from "./notifyKinds.ts";
import { Loading, Section, SelectRow, Status, SwitchRow } from "./rows.tsx";

const DEFAULT_QUIET: QuietHours = { start: "22:00", end: "07:00" };

const HINTS: Partial<Record<PushStatus, string>> = {
  install: "Add Nest to the home screen first",
  unsupported: "Not available in this browser",
  denied: "Blocked in the phone's settings",
};

/** The daemon's rules shared by every phone, the usage warning, then this device's push. */
export function NotificationsPage() {
  const { state, actions } = useStore();
  const [env] = useState(() => browserPushEnv(window));
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const settings = state.notifications;

  useEffect(() => {
    let live = true;
    void pushStatus(env).then((found) => {
      if (live) setStatus(found);
    });
    return () => {
      live = false;
    };
  }, [env]);

  useEffect(() => {
    void actions.loadNotifications();
  }, [actions]);

  const run = async (work: () => Promise<PushStatus | null>) => {
    setBusy(true);
    const next = await work();
    setBusy(false);
    if (next !== null) setStatus(next);
  };

  return (
    <>
      {settings === null ? <Loading title="Needs you" /> : <Kinds settings={settings} />}
      <UsageLimits />
      <Section title="Phone">
        <div className="srow">
          <span>Phone push</span>
          {status === null && <span className="sval">Checking...</span>}
          {status !== null && status in HINTS && <span className="sval">{HINTS[status]}</span>}
          {status === "off" && (
            <button
              className="b b-pri"
              disabled={busy}
              onClick={() => void run(() => actions.enablePush(env))}
            >
              Enable notifications
            </button>
          )}
          {status === "on" && <Status tone="ok" label="On" />}
        </div>
        {status === "on" && (
          <div className="srow">
            <button className="b" disabled={busy} onClick={() => void actions.testPush()}>
              Send test
            </button>
            <button
              className="b"
              disabled={busy}
              onClick={() => void run(() => actions.disablePush(env))}
            >
              Turn off
            </button>
          </div>
        )}
        {settings !== null && <Quiet settings={settings} />}
      </Section>
    </>
  );
}

// The least severe pixie report that reaches the phone, in the Mac's short words (B85).
const LEVELS: { value: ReportSeverity; label: string }[] = [
  { value: "info", label: "Info" },
  { value: "warn", label: "Warnings" },
  { value: "action", label: "Action" },
];

const NEEDS_YOU: NotifyKind[] = ["needs_approval", "question", "pixie_waiting", "stuck", "failed"];
const PROGRESS: NotifyKind[] = [
  "review_ready",
  "finished",
  "ci_failed",
  "ready_to_merge",
  "usage_limit",
];

/**
 * Which kinds reach the phone, and under Pixie reports the least severe one that does, for
 * every pixie (B85); saved to the Mac at once.
 */
function Kinds({ settings }: { settings: NotificationSettings }) {
  const actions = useActions();
  const save = (change: Partial<NotificationSettings>) => {
    void actions.saveNotifications({ ...settings, ...change }, settings);
  };
  const row = (kind: NotifyKind) => (
    <SwitchRow
      key={kind}
      label={KINDS.find((k) => k.kind === kind)?.label ?? kind}
      on={settings.kinds[kind]}
      onToggle={() => {
        save({ kinds: { ...settings.kinds, [kind]: !settings.kinds[kind] } });
      }}
    />
  );
  return (
    <>
      <Section title="Needs you">{NEEDS_YOU.map(row)}</Section>
      <Section title="Progress">{PROGRESS.map(row)}</Section>
      <Section title="Pixie reports">
        {row("pixie_report")}
        <SelectRow<ReportSeverity>
          label="Reports that reach the phone"
          value={settings.pixie_report_level}
          choices={LEVELS}
          disabled={!settings.kinds.pixie_report}
          onChange={(pixie_report_level) => {
            save({ pixie_report_level });
          }}
        />
      </Section>
    </>
  );
}

// Warn at this share of a limit; null is off (D104).
const WARN = [70, 80, 90];

/** When to warn before a limit is reached. */
function UsageLimits() {
  const { state, actions } = useStore();
  const settings = state.settings.usage;
  if (settings === null) return <Loading title="Usage limits" />;
  const save = (change: Partial<UsageSettings>) =>
    void actions.saveSection("usage", { ...settings, ...change }, settings);
  const warn = settings.warn_percent;
  return (
    <Section title="Usage limits">
      <SelectRow<number | null>
        label="Warn me at"
        value={warn}
        choices={[
          ...(warn === null ? WARN : withCurrent(WARN, warn)).map((p) => ({
            value: p,
            label: `${String(p)}%`,
          })),
          { value: null, label: "Off" },
        ]}
        onChange={(warn_percent) => {
          save({ warn_percent });
        }}
      />
      <SwitchRow
        label="Also as a notification"
        on={settings.warn_notify}
        disabled={warn === null}
        onToggle={() => {
          save({ warn_notify: !settings.warn_notify });
        }}
      />
    </Section>
  );
}

/** Quiet hours, by the Mac's clock. */
function Quiet({ settings }: { settings: NotificationSettings }) {
  const actions = useActions();
  const save = (change: Partial<NotificationSettings>) => {
    void actions.saveNotifications({ ...settings, ...change }, settings);
  };
  return (
    <>
      <SwitchRow
        label="Quiet hours"
        on={settings.quiet_hours !== null}
        onToggle={() => {
          save({ quiet_hours: settings.quiet_hours === null ? DEFAULT_QUIET : null });
        }}
      />
      {settings.quiet_hours !== null && (
        <QuietHoursRow
          quiet={settings.quiet_hours}
          onChange={(quiet_hours) => {
            save({ quiet_hours });
          }}
        />
      )}
    </>
  );
}

function QuietHoursRow({
  quiet,
  onChange,
}: {
  quiet: QuietHours;
  onChange: (quiet: QuietHours) => void;
}) {
  const set = (field: keyof QuietHours, value: string) => {
    const next = { ...quiet, [field]: value };
    // An empty or zero-length window is refused by the Mac; keep the last good one.
    if (value !== "" && next.start !== next.end) onChange(next);
  };
  return (
    <div className="srow qh">
      <label>
        From
        <input
          type="time"
          value={quiet.start}
          onChange={(event) => {
            set("start", event.target.value);
          }}
        />
      </label>
      <label>
        Until
        <input
          type="time"
          value={quiet.end}
          onChange={(event) => {
            set("end", event.target.value);
          }}
        />
      </label>
    </div>
  );
}
