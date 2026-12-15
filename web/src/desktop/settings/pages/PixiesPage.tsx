import type { Autonomy, PixieDefaults, ProjectAccess } from "../../../api/types.ts";
import {
  AUTONOMY,
  HABIT_USAGE_LABEL,
  PIXIE_HELP,
  PROJECT_ACCESS,
} from "../../../screens/pixies/options.ts";
import { CLAUDE, modelLabel } from "../../../store/catalog.ts";
import { useStore } from "../../../store/context.ts";
import { catalogFor, engineName } from "../../../store/selectors.ts";
import { ModelDropdown } from "../ModelDropdown.tsx";
import {
  HABIT_USAGE_CHOICES,
  MAX_PER_DAY_CHOICES,
  MAX_RUNNING_CHOICES,
  choicesWith,
} from "../parts3/pixieChoices.ts";
import { Dropdown, SettingsRow, SettingsSection, SwitchRow } from "../rows.tsx";

// What the page shows until the daemon's settings are read, as PixieSettings().
const UNLOADED: PixieDefaults = {
  model: null,
  autonomy: "observe",
  project_access: "edit",
  max_running: 2,
  max_per_day: 5,
  habits_paused: false,
  habit_usage_percent: 80,
};

const entries = <T extends string>(choices: Record<T, { label: string; hint: string }>) =>
  Object.entries(choices) as [T, { label: string; hint: string }][];

/** The habits' switch, what new pixies start with, and the limits every pixie has (B81). */
export function PixiesPage() {
  const { state, actions } = useStore();
  const loaded = state.settings.pixies;
  const settings = loaded ?? UNLOADED;
  const disabled = loaded === null;
  const change = (next: Partial<PixieDefaults>) => {
    if (loaded !== null) void actions.saveSection("pixies", { ...loaded, ...next }, loaded);
  };
  // Claude's models: new pixies run on Claude, with no default entry (B94).
  const catalog = catalogFor(state, CLAUDE);
  const numbers = (
    label: string,
    help: string,
    value: number,
    base: readonly number[],
    pick: (value: number) => void,
  ) => (
    <SettingsRow label={label} help={help}>
      <Dropdown
        label={label}
        title={String(value)}
        disabled={disabled}
        items={() =>
          choicesWith(base, value).map((choice) => ({
            title: String(choice),
            onSelect: () => {
              pick(choice);
            },
          }))
        }
      />
    </SettingsRow>
  );
  return (
    <>
      <SettingsSection title="Habits">
        <SwitchRow
          label="Pause all habits"
          on={settings.habits_paused}
          disabled={disabled}
          onChange={(habits_paused) => {
            change({ habits_paused });
          }}
        />
      </SettingsSection>
      <SettingsSection title="New pixies start with">
        <SettingsRow label="Model" help={PIXIE_HELP.model}>
          <ModelDropdown
            title={modelLabel(catalog, settings.model)}
            provider={CLAUDE}
            model={settings.model}
            sections={() => [
              {
                provider: CLAUDE,
                title: engineName(state, CLAUDE),
                detail: "",
                catalog,
                available: true,
              },
            ]}
            disabled={disabled}
            onPick={(model) => {
              change({ model });
            }}
          />
        </SettingsRow>
        <SettingsRow label="Autonomy" help={PIXIE_HELP.autonomy}>
          <Dropdown
            label="Autonomy"
            title={AUTONOMY[settings.autonomy].label}
            disabled={disabled}
            items={() =>
              entries<Autonomy>(AUTONOMY).map(([autonomy, { label, hint }]) => ({
                title: label,
                detail: hint,
                checked: autonomy === settings.autonomy,
                onSelect: () => {
                  change({ autonomy });
                },
              }))
            }
          />
        </SettingsRow>
        <SettingsRow label="Project files" help={PIXIE_HELP.projectFiles}>
          <Dropdown
            label="Project files"
            title={PROJECT_ACCESS[settings.project_access].label}
            disabled={disabled}
            items={() =>
              entries<ProjectAccess>(PROJECT_ACCESS).map(([project_access, { label, hint }]) => ({
                title: label,
                detail: hint,
                checked: project_access === settings.project_access,
                onSelect: () => {
                  change({ project_access });
                },
              }))
            }
          />
        </SettingsRow>
      </SettingsSection>
      <SettingsSection title="Limits">
        <HabitUsageRow
          percent={settings.habit_usage_percent}
          disabled={disabled}
          onChange={(habit_usage_percent) => {
            change({ habit_usage_percent });
          }}
        />
        {numbers(
          "Chats running at once",
          PIXIE_HELP.running,
          settings.max_running,
          MAX_RUNNING_CHOICES,
          (n) => {
            change({ max_running: n });
          },
        )}
        {numbers(
          "Chats started per day",
          PIXIE_HELP.perDay,
          settings.max_per_day,
          MAX_PER_DAY_CHOICES,
          (n) => {
            change({ max_per_day: n });
          },
        )}
      </SettingsSection>
    </>
  );
}

/** Above how much of Claude's limits habits wait. */
function HabitUsageRow({
  percent,
  disabled,
  onChange,
}: {
  percent: number;
  disabled: boolean;
  onChange: (percent: number) => void;
}) {
  return (
    <SettingsRow label={HABIT_USAGE_LABEL} help={PIXIE_HELP.habitUsage}>
      <Dropdown
        label={HABIT_USAGE_LABEL}
        title={`${String(percent)}%`}
        disabled={disabled}
        items={() =>
          choicesWith(HABIT_USAGE_CHOICES, percent).map((choice) => ({
            title: `${String(choice)}%`,
            onSelect: () => {
              onChange(choice);
            },
          }))
        }
      />
    </SettingsRow>
  );
}
