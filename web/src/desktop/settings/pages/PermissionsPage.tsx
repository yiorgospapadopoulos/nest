import type { AgentDefaults, ArtifactSettings, LimitSettings } from "../../../api/types.ts";
import {
  SANDBOX_DEFAULTS,
  SANDBOX_HELP,
  SANDBOX_TITLE,
  sandboxDefaultLabel,
} from "../../../screens/chat/options.ts";
import {
  CHATS_SWITCH,
  KINDS,
  PERMISSIONS,
  PIXIES_SWITCH,
  useComputerPage,
} from "../../../screens/chat/useComputer.ts";
import {
  STARTED_CHATS_CHOICES,
  STARTED_CHATS_HELP,
  STARTED_CHATS_TITLE,
  startedChatsLabel,
  withCurrent,
} from "../../../screens/settings/choices.ts";
import { CLAUDE, modelLabel } from "../../../store/catalog.ts";
import { useActions, useStore } from "../../../store/context.ts";
import { catalogFor, engineName } from "../../../store/selectors.ts";
import { Button, Toggle } from "../../ui/controls.tsx";
import { ModelDropdown } from "../ModelDropdown.tsx";
import { choiceItems } from "../parts1/choices.ts";
import { Dropdown, SettingsRow, SettingsSection, SwitchRow, Value, WarningLine } from "../rows.tsx";
import "./plots.css";

/** What chats, pixies and artifact pages may do on their own. */
export function PermissionsPage() {
  const { state } = useStore();
  const { limits, artifacts } = state.settings;
  return (
    <>
      <PushSection limits={limits} />
      <AppsSection />
      <SettingsSection title="Limits">
        <SandboxRow defaults={state.agentDefaults} />
        <StartedChatsRow limits={limits} />
        <ArtifactAskRow settings={artifacts} />
      </SettingsSection>
    </>
  );
}

const PUSH_TITLE = "Push and open pull requests on their own";

/** Whether work that runs alone may publish code (D160). */
function PushSection({ limits }: { limits: LimitSettings | null }) {
  const actions = useActions();
  return (
    <SettingsSection title="Git">
      <SettingsRow
        label={
          <span className="dksp-risk">
            {PUSH_TITLE}
            <WarningLine text="Pixies, subagents and Autopilot could publish code without asking you" />
          </span>
        }
      >
        <Toggle
          label={PUSH_TITLE}
          checked={limits?.can_push ?? false}
          disabled={limits === null}
          onChange={(can_push) => {
            if (limits !== null)
              void actions.saveSection("limits", { ...limits, can_push }, limits);
          }}
        />
      </SettingsRow>
    </SettingsSection>
  );
}

/**
 * Computer use (B150): the switches, the Mac's permissions as they really are, and the
 * simulators and the shared browser.
 */
function AppsSection() {
  const { settings, status, save, ask } = useComputerPage();
  const disabled = settings === null;
  const onMac =
    status !== null && (status.accessibility !== null || status.screen_recording !== null);
  return (
    <SettingsSection title="Apps on this computer">
      <SwitchRow
        label={CHATS_SWITCH}
        on={settings?.enabled ?? false}
        disabled={disabled}
        onChange={(enabled) => {
          save({ enabled });
        }}
      />
      <SwitchRow
        label={PIXIES_SWITCH}
        on={settings?.pixies ?? false}
        disabled={disabled}
        onChange={(pixies) => {
          save({ pixies });
        }}
      />
      {onMac &&
        PERMISSIONS.map(([name, label]) => (
          <SettingsRow key={name} label={label}>
            {status[name] === true ? (
              <Ready text="Allowed" />
            ) : (
              <>
                <span className="dks-val fail">Not allowed yet</span>
                <Button
                  aria-label={`Open ${label} in System Settings`}
                  onClick={() => void ask(name)}
                >
                  Open System Settings
                </Button>
              </>
            )}
          </SettingsRow>
        ))}
      {status !== null &&
        KINDS.map(({ kind, label, get, help }) => {
          const found = status.kinds.find((k) => k.kind === kind);
          if (found === undefined) return null;
          return (
            <SettingsRow key={kind} label={label} help={help}>
              {found.ready ? (
                <Ready text="Ready" />
              ) : (
                <>
                  <Value text={found.reason ?? "Not available"} />
                  {found.link !== null && (
                    <a className="dks-cu-link" href={found.link} target="_blank" rel="noreferrer">
                      {get}
                    </a>
                  )}
                </>
              )}
            </SettingsRow>
          );
        })}
    </SettingsSection>
  );
}

function Ready({ text }: { text: string }) {
  return (
    <span className="dksp-ready">
      <i aria-hidden="true" />
      {text}
    </span>
  );
}

/** Which new chats run in their engine's own sandbox (B177.2). */
function SandboxRow({ defaults }: { defaults: AgentDefaults | null }) {
  const actions = useActions();
  const sandbox = defaults?.sandbox ?? "alone";
  return (
    <SettingsRow label={SANDBOX_TITLE} help={SANDBOX_HELP}>
      <Dropdown
        label={SANDBOX_TITLE}
        title={defaults === null ? "-" : sandboxDefaultLabel(sandbox)}
        disabled={defaults === null}
        items={() => [
          { type: "section", title: SANDBOX_TITLE },
          ...SANDBOX_DEFAULTS.map((option) => ({
            title: option.label,
            ...(option.hint === undefined ? {} : { detail: option.hint }),
            checked: option.value === sandbox,
            onSelect: () => {
              if (defaults !== null) {
                void actions.saveAgentDefaults({ ...defaults, sandbox: option.value }, defaults);
              }
            },
          })),
        ]}
      />
    </SettingsRow>
  );
}

/** How many chats one chat may have working at once (B177.8.1); 0 is off. */
function StartedChatsRow({ limits }: { limits: LimitSettings | null }) {
  const actions = useActions();
  const value = limits?.max_spawned_chats ?? 0;
  return (
    <SettingsRow label={STARTED_CHATS_TITLE} help={STARTED_CHATS_HELP}>
      <Dropdown
        label={STARTED_CHATS_TITLE}
        title={limits === null ? "-" : startedChatsLabel(value)}
        disabled={limits === null}
        items={() =>
          choiceItems(
            withCurrent(STARTED_CHATS_CHOICES, value),
            value,
            startedChatsLabel,
            (count) => {
              if (limits !== null) {
                void actions.saveSection("limits", { ...limits, max_spawned_chats: count }, limits);
              }
            },
          )
        }
      />
    </SettingsRow>
  );
}

const ASK_TITLE = "Artifact pages may ask Claude";

/** Whether a saved page can ask Claude small questions (B88), and on which model. */
function ArtifactAskRow({ settings }: { settings: ArtifactSettings | null }) {
  const { state, actions } = useStore();
  const catalog = catalogFor(state, CLAUDE);
  const save = (change: Partial<ArtifactSettings>) => {
    if (settings !== null) {
      void actions.saveSection("artifacts", { ...settings, ...change }, settings);
    }
  };
  return (
    <SettingsRow label={ASK_TITLE}>
      {settings?.ask === true && (
        <ModelDropdown
          title={modelLabel(catalog, settings.ask_model)}
          provider={CLAUDE}
          model={settings.ask_model}
          sections={() => [
            {
              provider: CLAUDE,
              title: engineName(state, CLAUDE),
              detail: "",
              catalog,
              available: true,
            },
          ]}
          disabled={false}
          onPick={(ask_model) => {
            save({ ask_model });
          }}
        />
      )}
      <Toggle
        label={ASK_TITLE}
        checked={settings?.ask ?? false}
        disabled={settings === null}
        onChange={(ask) => {
          save({ ask });
        }}
      />
    </SettingsRow>
  );
}
