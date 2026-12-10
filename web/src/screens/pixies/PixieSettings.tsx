import { useEffect, useState } from "react";
import type {
  Autonomy,
  Effort,
  PermissionMode,
  Pixie,
  ProjectAccess,
  UpdatePixieBody,
} from "../../api/types.ts";
import { CLAUDE, supportsAuto, thinkingLevels } from "../../store/catalog.ts";
import { useStore } from "../../store/context.ts";
import {
  catalogFor,
  modelSections,
  modelTitle,
  pixieCanRunOn,
  supportsFeature,
} from "../../store/selectors.ts";
import { Icon } from "../../ui/Icon.tsx";
import {
  COMPACT_AT_PICKS,
  COMPACT_AT_TITLE,
  compactAtChoice,
  compactAtLabel,
  compactAtPick,
  effortLabel,
  NO_THINKING,
  PERMISSIONS,
  pickedCompactAt,
  pixieSandboxChoice,
  pixieSandboxLabel,
  pixieSandboxOptions,
  pixieSandboxPick,
  SANDBOX_TITLE,
  type Option,
} from "../chat/options.ts";
import { ModelSheet } from "../chat/ModelSheet.tsx";
import { PickerSheet } from "../chat/PickerSheet.tsx";
import { AUTONOMY, optionsOf, PROJECT_ACCESS } from "./options.ts";

// Thinking while the pixie has none chosen, as the Mac's row shows it.
const NO_EFFORT = "-";

interface Row {
  title: string;
  value: string;
  disabled?: boolean;
  options: Option<string>[];
  checked: string | null;
  pick: (value: string | null) => UpdatePixieBody;
}

interface Props {
  pixie: Pixie;
  save: (body: UpdatePixieBody) => void;
}

/**
 * Model, thinking, compact at (where the engine takes it), permissions, project files and
 * autonomy: a value on the right that opens a picker sheet. The model menu has a section
 * per engine and choosing a model chooses its engine (B91); thinking and permissions follow
 * that engine's models, with no Default entries (B94), as NestKit's PixieModelPicker.
 */
export function PixieSettings({ pixie, save }: Props) {
  const { state, actions } = useStore();
  const [open, setOpen] = useState<Row | "model" | null>(null);
  const unknownModels = state.modelLists[CLAUDE] === undefined;
  useEffect(() => {
    if (unknownModels) void actions.loadChoices();
  }, [unknownModels, actions]);

  const catalog = catalogFor(state, pixie.provider);
  // The model its runs ask for: its own, or its engine's default (B94).
  const runs = pixie.model ?? catalog.defaultModel;
  const levels = thinkingLevels(catalog, runs);
  const auto = supportsAuto(catalog, runs);
  const model = modelTitle(state, pixie.model, pixie.provider);
  const rows: Row[] = [
    {
      title: "Thinking",
      value:
        levels.length === 0
          ? NO_THINKING
          : pixie.effort === null
            ? NO_EFFORT
            : effortLabel(pixie.effort),
      disabled: levels.length === 0,
      options: levels.map((level) => ({ value: level, label: effortLabel(level) })),
      checked: pixie.effort,
      pick: (effort) => ({ effort: effort as Effort }),
    },
    ...(supportsFeature(state, "compact_window", pixie.provider)
      ? [
          {
            title: COMPACT_AT_TITLE,
            value: compactAtLabel(pixie.compact_at),
            options: COMPACT_AT_PICKS,
            checked: compactAtPick(pixie.compact_at),
            pick: (size: string | null): UpdatePixieBody => ({
              compact_at: compactAtChoice(size === null ? null : pickedCompactAt(size)),
            }),
          },
        ]
      : []),
    {
      title: "Permissions",
      value:
        PERMISSIONS.find((o) => o.value === pixie.permission_mode)?.label ?? pixie.permission_mode,
      options: PERMISSIONS.filter((o) => auto || o.value !== "auto"),
      checked: pixie.permission_mode,
      pick: (mode) => ({ permission_mode: mode as PermissionMode }),
    },
    ...(supportsFeature(state, "sandbox", pixie.provider)
      ? [
          {
            title: SANDBOX_TITLE,
            value: pixieSandboxLabel(pixie.sandbox, state.agentDefaults?.sandbox),
            options: pixieSandboxOptions(state.agentDefaults?.sandbox),
            checked: pixieSandboxPick(pixie.sandbox),
            pick: (pick: string | null): UpdatePixieBody => ({
              sandbox: pixieSandboxChoice(pick),
            }),
          },
        ]
      : []),
    {
      title: "Project files",
      value: PROJECT_ACCESS[pixie.project_access].label,
      options: optionsOf(PROJECT_ACCESS),
      checked: pixie.project_access,
      pick: (access) => ({ project_access: access as ProjectAccess }),
    },
    {
      title: "Autonomy",
      value: AUTONOMY[pixie.autonomy].label,
      options: optionsOf(AUTONOMY),
      checked: pixie.autonomy,
      pick: (autonomy) => ({ autonomy: autonomy as Autonomy }),
    },
  ];
  const close = () => {
    setOpen(null);
  };

  return (
    <div className="lgrp pxgap">
      <button
        className="srow pxset"
        aria-haspopup="dialog"
        aria-label={`Model: ${model}`}
        onClick={() => {
          setOpen("model");
        }}
      >
        <span>Model</span>
        <span className="pxv">
          {model}
          <Icon name="chevr" className="chv" />
        </span>
      </button>
      {rows.map((row) => (
        <button
          key={row.title}
          className="srow pxset"
          aria-haspopup="dialog"
          aria-label={`${row.title}: ${row.value}`}
          disabled={row.disabled === true}
          onClick={() => {
            setOpen(row);
          }}
        >
          <span>{row.title}</span>
          <span className="pxv">
            {row.value}
            <Icon name="chevr" className="chv" />
          </span>
        </button>
      ))}
      {open === "model" && (
        <ModelSheet
          sections={modelSections(state, pixie.provider, true)}
          provider={pixie.provider}
          model={pixie.model}
          canRunOn={(engine) => pixieCanRunOn(state, engine)}
          onPick={(value, provider) => {
            save(provider === pixie.provider ? { model: value } : { provider, model: value });
          }}
          onClose={close}
        />
      )}
      {open !== null && open !== "model" && (
        <PickerSheet
          title={open.title}
          options={open.options}
          value={open.checked}
          onPick={(value) => {
            save(open.pick(value));
          }}
          onClose={close}
        />
      )}
    </div>
  );
}
