import { useId } from "react";
import type { ArtifactSettings } from "../../api/types.ts";
import { CLAUDE, modelLabel } from "../../store/catalog.ts";
import { useStore } from "../../store/context.ts";
import { catalogFor } from "../../store/selectors.ts";
import { SANDBOX_DEFAULTS, SANDBOX_TITLE } from "../chat/options.ts";
import {
  BLOCKED,
  CHATS_SWITCH,
  KINDS,
  PERMISSIONS,
  PIXIES_SWITCH,
  useComputerPage,
} from "../chat/useComputer.ts";
import {
  STARTED_CHATS_CHOICES,
  STARTED_CHATS_TITLE,
  startedChatsLabel,
  withCurrent,
} from "./choices.ts";
import { Section, SelectRow, Status, SwitchRow } from "./rows.tsx";

/** What chats, pixies and artifact pages may do on their own (B177.8.9). */
export function PermissionsPage() {
  return (
    <>
      <Section title="Git">
        <PushRow />
      </Section>
      <AppsSection />
      <Section title="Limits">
        <SandboxRow />
        <StartedChatsRow />
        <ArtifactAskRows />
      </Section>
    </>
  );
}

/** Whether work that runs alone may publish code (D160). */
function PushRow() {
  const { state, actions } = useStore();
  const limits = state.settings.limits;
  return (
    <SwitchRow
      label="Push and open pull requests on their own"
      warning="Pixies, subagents and Autopilot could publish code without asking you"
      on={limits?.can_push ?? false}
      disabled={limits === null}
      onToggle={() => {
        if (limits !== null) {
          void actions.saveSection("limits", { ...limits, can_push: !limits.can_push }, limits);
        }
      }}
    />
  );
}

/**
 * Computer use (B150), as on the Mac: the switches, the Mac's permissions as they really
 * are, and the simulators and browser.
 */
function AppsSection() {
  const { settings, status, save, ask } = useComputerPage();
  const disabled = settings === null;
  const onMac =
    status !== null && (status.accessibility !== null || status.screen_recording !== null);
  return (
    <Section title="Apps on this computer">
      <SwitchRow
        label={CHATS_SWITCH}
        on={settings?.enabled ?? false}
        disabled={disabled}
        onToggle={() => {
          if (settings !== null) save({ enabled: !settings.enabled });
        }}
      />
      <SwitchRow
        label={PIXIES_SWITCH}
        on={settings?.pixies ?? false}
        disabled={disabled}
        onToggle={() => {
          if (settings !== null) save({ pixies: !settings.pixies });
        }}
      />
      {onMac &&
        PERMISSIONS.map(([name, label]) => (
          <PermissionRow
            key={name}
            label={label}
            granted={status[name]}
            onAsk={() => void ask(name)}
          />
        ))}
      {status !== null &&
        KINDS.map(({ kind, label, get }) => {
          const found = status.kinds.find((k) => k.kind === kind);
          if (found === undefined) return null;
          return (
            <div key={kind} className="srow">
              <span className="slab">
                {label}
                {!found.ready && found.link !== null && (
                  <a className="cu-get" href={found.link} target="_blank" rel="noreferrer">
                    {get}
                  </a>
                )}
              </span>
              {found.ready ? (
                <Status tone="ok" label="Ready" />
              ) : (
                <span className="hint">{found.reason ?? "Not available"}</span>
              )}
            </div>
          );
        })}
    </Section>
  );
}

/** A permission's switch as it really is; while blocked, a red line with Open on Mac. */
function PermissionRow({
  label,
  granted,
  onAsk,
}: {
  label: string;
  granted: boolean | null;
  onAsk: () => void;
}) {
  const id = useId();
  return (
    <div className="srow">
      <span className="slab">
        <span id={id}>{label}</span>
        {granted === false && (
          <span className="cu-fail">
            {BLOCKED}
            <button onClick={onAsk}>Open on Mac</button>
          </span>
        )}
      </span>
      <button
        className="sw"
        role="switch"
        aria-checked={granted === true}
        aria-labelledby={id}
        onClick={onAsk}
      />
    </div>
  );
}

/** Which new chats run in their engine's own sandbox (B177.2). */
function SandboxRow() {
  const { state, actions } = useStore();
  const defaults = state.agentDefaults;
  return (
    <SelectRow
      label={SANDBOX_TITLE}
      value={defaults?.sandbox ?? "alone"}
      choices={SANDBOX_DEFAULTS}
      disabled={defaults === null}
      onChange={(sandbox) => {
        if (defaults !== null) void actions.saveAgentDefaults({ ...defaults, sandbox }, defaults);
      }}
    />
  );
}

/** How many chats one chat may have working at once (B177.8.1); 0 is off. */
function StartedChatsRow() {
  const { state, actions } = useStore();
  const limits = state.settings.limits;
  const value = limits?.max_spawned_chats ?? 0;
  return (
    <SelectRow
      label={STARTED_CHATS_TITLE}
      value={value}
      disabled={limits === null}
      choices={withCurrent(STARTED_CHATS_CHOICES, value).map((count) => ({
        value: count,
        label: startedChatsLabel(count),
      }))}
      onChange={(count) => {
        if (limits !== null) {
          void actions.saveSection("limits", { ...limits, max_spawned_chats: count }, limits);
        }
      }}
    />
  );
}

/** Whether a saved page can ask Claude small questions (B88), and on which model. */
function ArtifactAskRows() {
  const { state, actions } = useStore();
  const settings = state.settings.artifacts;
  const catalog = catalogFor(state, CLAUDE);
  const save = (change: Partial<ArtifactSettings>) => {
    if (settings !== null) {
      void actions.saveSection("artifacts", { ...settings, ...change }, settings);
    }
  };
  const model = settings?.ask_model ?? "";
  return (
    <>
      <SwitchRow
        label="Artifact pages may ask Claude"
        on={settings?.ask ?? false}
        disabled={settings === null}
        onToggle={() => {
          save({ ask: settings?.ask !== true });
        }}
      />
      {settings?.ask === true && (
        <SelectRow
          label="Model artifact pages ask"
          value={model}
          choices={[
            ...catalog.models.map((m) => ({ value: m.value, label: m.display_name })),
            ...(catalog.models.some((m) => m.value === model)
              ? []
              : [{ value: model, label: modelLabel(catalog, model) }]),
          ]}
          onChange={(ask_model) => {
            save({ ask_model });
          }}
        />
      )}
    </>
  );
}
