import type {
  AgentDefaults,
  SessionMode,
  StorageSettings,
  StuckSettings,
} from "../../../api/types.ts";
import {
  COMPACT_AT,
  COMPACT_AT_TITLE,
  compactAtLabel,
  effortLabel,
  PERMISSIONS,
} from "../../../screens/chat/options.ts";
import {
  CLAUDE,
  effortAfterSwitching,
  modelLabel,
  supportsAuto,
  thinkingLevels,
} from "../../../store/catalog.ts";
import {
  SUGGESTED_REPLIES_HELP,
  SUGGESTED_REPLIES_TITLE,
} from "../../../screens/settings/choices.ts";
import { useActions, useStore } from "../../../store/context.ts";
import { catalogFor, modelSections } from "../../../store/selectors.ts";
import type { MenuEntry } from "../../ui/menuItems.ts";
import { ModelDropdown } from "../ModelDropdown.tsx";
import { choiceItems } from "../parts1/choices.ts";
import {
  ARCHIVE_CHOICES,
  archiveLabel,
  STUCK_THRESHOLDS,
  stuckChoices,
  stuckLabel,
} from "../parts1/words.ts";
import { Dropdown, SettingsRow, SettingsSection, SwitchRow, Value } from "../rows.tsx";
import { WorktreesSection } from "./WorktreesSection.tsx";

const MODES: { value: SessionMode; label: string }[] = [
  { value: "in_place", label: "Current branch" },
  { value: "worktree", label: "New worktree" },
];

/** What new chats start with, what the list shows, worktrees, and when a chat is stuck. */
export function ChatsPage() {
  const { state } = useStore();
  return (
    <>
      <NewChatsSection defaults={state.agentDefaults} />
      <MessageBoxSection defaults={state.agentDefaults} />
      <ChatListSection settings={state.settings.storage} />
      <WorktreesSection settings={state.settings.worktrees} />
      <StuckSection settings={state.settings.stuck} />
    </>
  );
}

/**
 * What new chats start with, kept on the daemon and shared with the iPhone (B94): the model
 * menu has a section per engine, and the model chosen picks the engine; Thinking and
 * Permission mode follow that model.
 */
function NewChatsSection({ defaults }: { defaults: AgentDefaults | null }) {
  const { state, actions } = useStore();
  const provider = defaults?.provider ?? CLAUDE;
  const catalog = catalogFor(state, provider);
  const model = defaults?.model ?? catalog.defaultModel;
  const levels = thinkingLevels(catalog, model);
  const permission = defaults?.permission_mode ?? "default";
  const mode = defaults?.mode ?? "in_place";
  const loaded = defaults !== null;

  const save = (change: Partial<AgentDefaults>) => {
    if (defaults !== null) void actions.saveAgentDefaults({ ...defaults, ...change }, defaults);
  };

  const pickModel = (picked: string, engine: string) => {
    const own = catalogFor(state, engine);
    save({
      provider: engine,
      model: picked,
      effort: effortAfterSwitching(own, defaults?.effort ?? null, picked),
      permission_mode: permission === "auto" && !supportsAuto(own, picked) ? "default" : permission,
    });
  };

  const modes = PERMISSIONS.filter((o) => o.value !== "auto" || supportsAuto(catalog, model));
  const permissionItems = (): MenuEntry[] => [
    { type: "section", title: "Permission mode" },
    ...modes.map((option) => ({
      title: option.label,
      ...(option.hint === undefined ? {} : { detail: option.hint }),
      checked: option.value === permission,
      onSelect: () => {
        save({ permission_mode: option.value });
      },
    })),
  ];

  const compactAt = defaults?.compact_at ?? null;
  const compactAtItems = (): MenuEntry[] => [
    { type: "section", title: COMPACT_AT_TITLE },
    ...COMPACT_AT.map((option) => ({
      title: option.label,
      checked: option.value === compactAt,
      onSelect: () => {
        save({ compact_at: option.value });
      },
    })),
  ];

  return (
    <SettingsSection title="New chats">
      <SettingsRow
        label="Model"
        help="Local models show in this menu once you add one in Accounts."
      >
        <ModelDropdown
          title={loaded ? modelLabel(catalog, model) : "-"}
          provider={provider}
          model={model}
          sections={() => modelSections(state, provider, true)}
          disabled={!loaded}
          onPick={pickModel}
        />
      </SettingsRow>
      <SettingsRow label="Thinking">
        {levels.length === 0 ? (
          <Value text="Not available" />
        ) : (
          <Dropdown
            label="Thinking"
            title={defaults?.effort == null ? "-" : effortLabel(defaults.effort)}
            disabled={!loaded}
            items={() =>
              levels.map((level) => ({
                title: effortLabel(level),
                checked: level === defaults?.effort,
                onSelect: () => {
                  save({ effort: level });
                },
              }))
            }
          />
        )}
      </SettingsRow>
      <SettingsRow label="Permission mode">
        <Dropdown
          label="Permission mode"
          title={PERMISSIONS.find((o) => o.value === permission)?.label ?? permission}
          items={permissionItems}
          disabled={!loaded}
        />
      </SettingsRow>
      <SettingsRow label="Work in">
        <Dropdown
          label="Work in"
          title={MODES.find((o) => o.value === mode)?.label ?? mode}
          disabled={!loaded}
          items={() =>
            MODES.map((option) => ({
              title: option.label,
              checked: option.value === mode,
              onSelect: () => {
                save({ mode: option.value });
              },
            }))
          }
        />
      </SettingsRow>
      <SettingsRow label={COMPACT_AT_TITLE}>
        <Dropdown
          label={COMPACT_AT_TITLE}
          title={loaded ? compactAtLabel(compactAt) : "-"}
          items={compactAtItems}
          disabled={!loaded}
        />
      </SettingsRow>
    </SettingsSection>
  );
}

/** Suggested replies in the empty message box (B179), kept with the agent defaults. */
function MessageBoxSection({ defaults }: { defaults: AgentDefaults | null }) {
  const actions = useActions();
  return (
    <SettingsSection title="Message box">
      <SwitchRow
        label={SUGGESTED_REPLIES_TITLE}
        help={SUGGESTED_REPLIES_HELP}
        on={defaults?.suggest_replies ?? true}
        disabled={defaults === null}
        onChange={(suggest_replies) => {
          if (defaults !== null) {
            void actions.saveAgentDefaults({ ...defaults, suggest_replies }, defaults);
          }
        }}
      />
    </SettingsSection>
  );
}

/** Which chats the list keeps and shows. */
function ChatListSection({ settings }: { settings: StorageSettings | null }) {
  const { state, actions } = useStore();
  return (
    <SettingsSection title="Chat list">
      <ArchiveRow settings={settings} />
      <SwitchRow
        label="Show automated chats"
        help="Chats a program started through an Agent SDK, such as an automated review. They are hidden unless this is on."
        on={state.showAutomated}
        onChange={(on) => void actions.setShowAutomated(on)}
      />
    </SettingsSection>
  );
}

/** When idle chats are archived (D104). */
function ArchiveRow({ settings }: { settings: StorageSettings | null }) {
  const actions = useActions();
  const limit = settings?.archive_after_days ?? null;
  return (
    <SettingsRow label="Archive chats idle for">
      <Dropdown
        label="Archive chats idle for"
        title={archiveLabel(limit)}
        disabled={settings === null}
        items={() =>
          choiceItems(ARCHIVE_CHOICES, limit, archiveLabel, (days) => {
            if (settings !== null) {
              void actions.saveSection("storage", { archive_after_days: days }, settings);
            }
          })
        }
      />
    </SettingsRow>
  );
}

/** When the daemon flags a running chat as stuck (D036). */
function StuckSection({ settings }: { settings: StuckSettings | null }) {
  const actions = useActions();
  return (
    <SettingsSection title="Stuck chats">
      {STUCK_THRESHOLDS.map((threshold) => {
        const value = settings?.[threshold.key] ?? 0;
        return (
          <SettingsRow key={threshold.key} label={threshold.title}>
            <Dropdown
              label={threshold.title}
              title={settings === null ? "-" : stuckLabel(threshold, value)}
              disabled={settings === null}
              items={() =>
                choiceItems(
                  stuckChoices(threshold, value),
                  value,
                  (choice) => stuckLabel(threshold, choice),
                  (choice) => {
                    if (settings !== null) {
                      void actions.saveSection(
                        "stuck",
                        { ...settings, [threshold.key]: choice },
                        settings,
                      );
                    }
                  },
                )
              }
            />
          </SettingsRow>
        );
      })}
    </SettingsSection>
  );
}
