import type { Autonomy, PixieDefaults, ProjectAccess } from "../../api/types.ts";
import { CLAUDE, modelLabel } from "../../store/catalog.ts";
import { useStore } from "../../store/context.ts";
import { catalogFor } from "../../store/selectors.ts";
import { AUTONOMY, HABIT_USAGE_LABEL, PROJECT_ACCESS } from "../pixies/options.ts";
import { withCurrent } from "./choices.ts";
import { Loading, Section, SegRow, SelectRow, SwitchRow, type Choice } from "./rows.tsx";

const RUNNING = [1, 2, 3, 5];
const PER_DAY = [3, 5, 10, 20];
const HABIT_PERCENT = [70, 80, 90];

const pick = <T extends string>(choices: Record<T, { label: string }>): Choice<T>[] =>
  (Object.entries(choices) as [T, { label: string }][]).map(([value, { label }]) => ({
    value,
    label,
  }));

/** The habits' switch, what new pixies start with, and the limits every pixie has (B81). */
export function PixiesPage() {
  const { state } = useStore();
  const settings = state.settings.pixies;
  return settings === null ? (
    <Loading title="New pixies start with" />
  ) : (
    <Rows settings={settings} />
  );
}

function Rows({ settings }: { settings: PixieDefaults }) {
  const { state, actions } = useStore();
  const save = (change: Partial<PixieDefaults>) =>
    void actions.saveSection("pixies", { ...settings, ...change }, settings);
  // Claude's real models: new pixies run on Claude, and none reads as its default (B94).
  const catalog = catalogFor(state, CLAUDE);
  const model = settings.model ?? catalog.defaultModel;
  const listed = catalog.models.some((m) => m.value === model);
  const modelChoices: Choice<string | null>[] = [
    ...catalog.models.map((m) => ({ value: m.value, label: m.display_name })),
    ...(listed ? [] : [{ value: model, label: modelLabel(catalog, model) }]),
  ];
  return (
    <>
      <Section title="Habits">
        <SwitchRow
          label="Pause all habits"
          on={settings.habits_paused}
          onToggle={() => {
            save({ habits_paused: !settings.habits_paused });
          }}
        />
      </Section>
      <Section title="New pixies start with">
        <SelectRow
          label="Model"
          value={model}
          choices={modelChoices}
          onChange={(model) => {
            save({ model });
          }}
        />
        <SelectRow<Autonomy>
          label="Autonomy"
          value={settings.autonomy}
          choices={pick(AUTONOMY)}
          onChange={(autonomy) => {
            save({ autonomy });
          }}
        />
        <SegRow<ProjectAccess>
          label="Project files"
          value={settings.project_access}
          choices={pick(PROJECT_ACCESS)}
          onChange={(project_access) => {
            save({ project_access });
          }}
        />
      </Section>
      <Section title="Limits">
        <SelectRow
          label={HABIT_USAGE_LABEL}
          value={settings.habit_usage_percent}
          choices={withCurrent(HABIT_PERCENT, settings.habit_usage_percent).map((n) => ({
            value: n,
            label: `${String(n)}%`,
          }))}
          onChange={(habit_usage_percent) => {
            save({ habit_usage_percent });
          }}
        />
        <SelectRow
          label="Chats running at once"
          value={settings.max_running}
          choices={withCurrent(RUNNING, settings.max_running).map((n) => ({
            value: n,
            label: String(n),
          }))}
          onChange={(max_running) => {
            save({ max_running });
          }}
        />
        <SelectRow
          label="Chats started per day"
          value={settings.max_per_day}
          choices={withCurrent(PER_DAY, settings.max_per_day).map((n) => ({
            value: n,
            label: String(n),
          }))}
          onChange={(max_per_day) => {
            save({ max_per_day });
          }}
        />
      </Section>
    </>
  );
}
