// The pickers of a pixie's details (PixieDetails.swift's PixieSettings, PixieModelPicker):
// Thinking and Permissions follow the model's engine, with no Default entries (B94). Model
// itself is the composer's list (PixieDetails.tsx).
import type { Effort, Pixie, UpdatePixieBody } from "../../api/types.ts";
import {
  COMPACT_AT,
  COMPACT_AT_TITLE,
  compactAtChoice,
  compactAtLabel,
  effortLabel,
  PERMISSIONS,
  pixieSandboxChoice,
  pixieSandboxLabel,
  pixieSandboxOptions,
  pixieSandboxPick,
  SANDBOX_TITLE,
} from "../../screens/chat/options.ts";
import { supportsAuto, thinkingLevels } from "../../store/catalog.ts";
import { catalogFor, supportsFeature } from "../../store/selectors.ts";
import type { State } from "../../store/state.ts";
import type { MenuEntry } from "../ui/menuItems.ts";
import { AUTONOMY, PROJECT_ACCESS } from "./words.ts";

type Save = (body: UpdatePixieBody) => void;

export interface PixieRow {
  title: string;
  value: string;
  enabled: boolean;
  items: () => MenuEntry[];
}

/**
 * Thinking, Compact at (where the engine takes it), Permissions, Project files and
 * Autonomy, each a value opening its choices.
 */
export function settingsRows(state: State, pixie: Pixie, save: Save): PixieRow[] {
  const catalog = catalogFor(state, pixie.provider);
  // The model its runs ask for: its own, or its engine's default (B94).
  const runs = pixie.model ?? catalog.defaultModel;
  const levels = thinkingLevels(catalog, runs);
  const auto = supportsAuto(catalog, runs);
  const permission = PERMISSIONS.find((o) => o.value === pixie.permission_mode);
  return [
    {
      title: "Thinking",
      value:
        levels.length === 0
          ? "Not available"
          : pixie.effort === null
            ? "-"
            : effortLabel(pixie.effort),
      enabled: levels.length > 0,
      items: () => [
        { type: "section", title: "Thinking" },
        ...levels.map((level: Effort) => ({
          title: effortLabel(level),
          checked: pixie.effort === level,
          onSelect: () => {
            save({ effort: level });
          },
        })),
      ],
    },
    ...(supportsFeature(state, "compact_window", pixie.provider)
      ? [
          {
            title: COMPACT_AT_TITLE,
            value: compactAtLabel(pixie.compact_at),
            enabled: true,
            items: (): MenuEntry[] => [
              { type: "section", title: COMPACT_AT_TITLE },
              ...COMPACT_AT.map((option) => ({
                title: option.label,
                checked: pixie.compact_at === option.value,
                onSelect: () => {
                  save({ compact_at: compactAtChoice(option.value) });
                },
              })),
            ],
          },
        ]
      : []),
    {
      title: "Permissions",
      value: permission?.label ?? pixie.permission_mode,
      enabled: true,
      // Auto only where the model offers it, as in any chat.
      items: () => [
        { type: "section", title: "Permission mode" },
        ...PERMISSIONS.filter((o) => auto || o.value !== "auto").map((option) => ({
          title: option.label,
          detail: option.hint ?? "",
          checked: pixie.permission_mode === option.value,
          onSelect: () => {
            save({ permission_mode: option.value });
          },
        })),
      ],
    },
    ...(supportsFeature(state, "sandbox", pixie.provider)
      ? [
          {
            title: SANDBOX_TITLE,
            value: pixieSandboxLabel(pixie.sandbox, state.agentDefaults?.sandbox),
            enabled: true,
            items: (): MenuEntry[] => [
              { type: "section", title: SANDBOX_TITLE },
              ...pixieSandboxOptions(state.agentDefaults?.sandbox).map((option) => ({
                title: option.label,
                checked: pixieSandboxPick(pixie.sandbox) === option.value,
                onSelect: () => {
                  save({ sandbox: pixieSandboxChoice(option.value) });
                },
              })),
            ],
          },
        ]
      : []),
    {
      title: "Project files",
      value: PROJECT_ACCESS.find((c) => c.value === pixie.project_access)?.label ?? "Unknown",
      enabled: true,
      items: () => [
        { type: "section", title: "Project files" },
        ...PROJECT_ACCESS.map((choice) => ({
          title: choice.label,
          detail: choice.summary,
          checked: pixie.project_access === choice.value,
          onSelect: () => {
            save({ project_access: choice.value });
          },
        })),
      ],
    },
    {
      title: "Autonomy",
      value: AUTONOMY.find((c) => c.value === pixie.autonomy)?.label ?? "Unknown",
      enabled: true,
      items: () => [
        { type: "section", title: "Autonomy" },
        ...AUTONOMY.map((choice) => ({
          title: choice.label,
          detail: choice.summary,
          checked: pixie.autonomy === choice.value,
          onSelect: () => {
            save({ autonomy: choice.value });
          },
        })),
      ],
    },
  ];
}
