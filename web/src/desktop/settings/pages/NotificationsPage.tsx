import { useEffect, useState } from "react";
import type {
  NotificationSettings,
  NotifyKind,
  QuietHours,
  ReportSeverity,
  UsageSettings,
} from "../../../api/types.ts";
import { useStore } from "../../../store/context.ts";
import { deviceStorage } from "../../../store/legacyKeys.ts";
import { useApi, useBridge } from "../../context.ts";
import {
  loadPreferences,
  loadSound,
  NOTIFY_TOGGLES,
  savePreferences,
  saveSound,
  type NotificationPreferences,
} from "../../notifications.ts";
import { useTestNotification } from "../../setup/useTestNotification.ts";
import { Button, Toggle } from "../../ui/controls.tsx";
import { StatusLabel } from "../config/parts.tsx";
import { NtfySection } from "../NtfySection.tsx";
import { choiceItems } from "../parts1/choices.ts";
import { WARN_CHOICES, warnLevel } from "../parts1/words.ts";
import { Dropdown, SettingsRow, SettingsSection, SwitchRow } from "../rows.tsx";
import "../parts1/parts1.css";

const NEEDS_YOU: NotifyKind[] = ["needs_approval", "question", "pixie_waiting", "stuck", "failed"];
const PROGRESS: NotifyKind[] = [
  "review_ready",
  "finished",
  "ci_failed",
  "ready_to_merge",
  "usage_limit",
];

// The least severe pixie report that reaches the phone, in the Mac's words (B85).
const LEVELS: { value: ReportSeverity; label: string }[] = [
  { value: "info", label: "Info" },
  { value: "warn", label: "Warnings" },
  { value: "action", label: "Action" },
];

/**
 * What reaches this computer as a notification, then what reaches the phone and ntfy; the
 * phone keeps its own choices of the first, except which pixie reports it gets.
 */
export function NotificationsPage() {
  const storage = deviceStorage();
  const bridge = useBridge();
  const [preferences, setPreferences] = useState<NotificationPreferences>(() =>
    loadPreferences(storage),
  );
  const [sound, setSound] = useState(() => loadSound(storage));
  const kindRow = (kind: NotifyKind) => (
    <SwitchRow
      key={kind}
      label={NOTIFY_TOGGLES.find((toggle) => toggle.kind === kind)?.title ?? kind}
      on={preferences[kind]}
      onChange={(on) => {
        const next = { ...preferences, [kind]: on };
        savePreferences(storage, next);
        setPreferences(next);
      }}
    />
  );
  return (
    <>
      <div className="dks-cols">
        <SettingsSection title="Needs you">{NEEDS_YOU.map(kindRow)}</SettingsSection>
        <SettingsSection title="Progress">{PROGRESS.map(kindRow)}</SettingsSection>
      </div>
      <SettingsSection title="Pixie reports">
        {kindRow("pixie_report")}
        <ReportLevelRow />
      </SettingsSection>
      <UsageLimitsSection />
      <SettingsSection title="Phone">
        <PushRow />
        <QuietHoursRow />
        {/* Only the app can send one: a browser tab has no notifications of Nest's. */}
        {bridge.native && <TestRow />}
      </SettingsSection>
      <SettingsSection title="On this computer">
        <SwitchRow
          label="Sound"
          on={sound}
          onChange={(on) => {
            saveSound(storage, on);
            setSound(on);
          }}
        />
      </SettingsSection>
      <NtfySection />
    </>
  );
}

/** Which pixie reports reach the phone, one level for every pixie (B85). */
function ReportLevelRow() {
  const { state, actions } = useStore();
  const rules = state.notifications;
  useEffect(() => {
    void actions.loadNotifications();
  }, [actions]);
  const level = rules?.pixie_report_level ?? "action";
  const label = "Reports that reach the phone";
  return (
    <SettingsRow label={label}>
      <Dropdown
        label={label}
        title={rules === null ? "-" : (LEVELS.find((l) => l.value === level)?.label ?? "-")}
        disabled={rules === null}
        items={() =>
          LEVELS.map((choice) => ({
            title: choice.label,
            checked: choice.value === level,
            onSelect: () => {
              if (rules !== null) {
                void actions.saveNotifications(
                  { ...rules, pixie_report_level: choice.value },
                  rules,
                );
              }
            },
          }))
        }
      />
    </SettingsRow>
  );
}

/** When to warn before a limit is reached (D031). */
function UsageLimitsSection() {
  const { state, actions } = useStore();
  const settings = state.settings.usage;
  const save = (change: Partial<UsageSettings>) => {
    if (settings !== null) void actions.saveSection("usage", { ...settings, ...change }, settings);
  };
  const warn = settings?.warn_percent ?? null;
  return (
    <SettingsSection title="Usage limits">
      <SettingsRow label="Warn me at">
        <Dropdown
          label="Warn me at"
          title={settings === null ? "-" : warnLevel(warn)}
          disabled={settings === null}
          items={() =>
            choiceItems(WARN_CHOICES, warn, warnLevel, (warn_percent) => {
              save({ warn_percent });
            })
          }
        />
      </SettingsRow>
      <SettingsRow label="Also as a notification">
        <Toggle
          label="Usage warning as a notification"
          checked={settings?.warn_notify ?? false}
          disabled={settings === null || warn === null}
          onChange={(warn_notify) => {
            save({ warn_notify });
          }}
        />
      </SettingsRow>
    </SettingsSection>
  );
}

/** One real notification on this computer, to see that they arrive (B173). */
function TestRow() {
  const { send, sent, failure } = useTestNotification();
  return (
    <SettingsRow label="Test notification">
      {sent && <span className="dks-val">Sent</span>}
      {failure !== null && <span className="dks-val fail">{failure}</span>}
      <Button onClick={send}>Send</Button>
    </SettingsRow>
  );
}

/** How many phones get push notifications from this daemon, read when the page opens. */
function PushRow() {
  const api = useApi();
  const [devices, setDevices] = useState<number | null>(null);
  useEffect(() => {
    let current = true;
    api.pushStatus().then(
      (status) => {
        if (current) setDevices(status.devices);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [api]);
  const on = (devices ?? 0) > 0;
  return (
    <SettingsRow
      label="Phone push"
      caption={on ? (devices === 1 ? "1 device" : `${String(devices)} devices`) : undefined}
    >
      <StatusLabel
        tone={on ? "review" : "done"}
        label={devices === null ? "-" : on ? "On" : "Off"}
        hollow={!on}
      />
    </SettingsRow>
  );
}

const DEFAULT_QUIET: QuietHours = { start: "22:00", end: "07:00" };

/** The hours, by this computer's clock, when no phone gets a notification. */
function QuietHoursRow() {
  const { state, actions } = useStore();
  const rules = state.notifications;
  const quiet = rules?.quiet_hours ?? null;
  const save = (change: Partial<NotificationSettings>) => {
    if (rules !== null) void actions.saveNotifications({ ...rules, ...change }, rules);
  };
  const set = (field: keyof QuietHours, value: string) => {
    if (quiet === null) return;
    const next = { ...quiet, [field]: value };
    // The daemon refuses an empty or zero-length window; keep the last good one.
    if (value !== "" && next.start !== next.end) save({ quiet_hours: next });
  };
  return (
    <SettingsRow label="Quiet hours">
      {quiet !== null && (
        <span className="dksn-hours">
          <input
            type="time"
            aria-label="Quiet hours from"
            value={quiet.start}
            onChange={(event) => {
              set("start", event.target.value);
            }}
          />
          to
          <input
            type="time"
            aria-label="Quiet hours until"
            value={quiet.end}
            onChange={(event) => {
              set("end", event.target.value);
            }}
          />
        </span>
      )}
      <Toggle
        label="Quiet hours"
        checked={quiet !== null}
        disabled={rules === null}
        onChange={(on) => {
          save({ quiet_hours: on ? DEFAULT_QUIET : null });
        }}
      />
    </SettingsRow>
  );
}
