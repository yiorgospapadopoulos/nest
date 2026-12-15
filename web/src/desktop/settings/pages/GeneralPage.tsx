import { useEffect, useState } from "react";
import type { LimitSettings } from "../../../api/types.ts";
import {
  modelChoices,
  useVoiceSettings,
  voiceStateLabel,
} from "../../../screens/chat/voice/useVoiceSettings.ts";
import { KEEP_AWAKE_TITLE } from "../../../screens/settings/choices.ts";
import { useActions, useStore } from "../../../store/context.ts";
import { Fireflies } from "../../../ui/Fireflies.tsx";
import type { LinuxSettings } from "../../bridge.ts";
import { useBridge } from "../../context.ts";
import { Confirm } from "../../sheets/Alert.tsx";
import { useShell } from "../../shell/context.ts";
import { Button } from "../../ui/controls.tsx";
import { choiceItems } from "../parts1/choices.ts";
import { Dropdown, Failure, SettingsRow, SettingsSection, SwitchRow } from "../rows.tsx";

/** What Nest does on this computer: staying awake, the editor, the mic and starting up. */
export function GeneralPage() {
  const { state } = useStore();
  return (
    <SettingsSection>
      <KeepAwakeRow limits={state.settings.limits} />
      <EditorRow />
      <VoiceRow />
      <StartAtLoginRow />
    </SettingsSection>
  );
}

/** Whether the computer stays awake while any chat works (B177.1). */
function KeepAwakeRow({ limits }: { limits: LimitSettings | null }) {
  const actions = useActions();
  return (
    <SwitchRow
      label={KEEP_AWAKE_TITLE}
      on={limits?.keep_awake ?? true}
      disabled={limits === null}
      onChange={(keep_awake) => {
        if (limits !== null) void actions.saveSection("limits", { ...limits, keep_awake }, limits);
      }}
    />
  );
}

/** The editor Open in's shortcut opens (B152), while any editor is installed. */
function EditorRow() {
  const actions = useActions();
  const { editors, setDefaultEditor } = useShell();
  if (editors === null || editors.installed.length === 0) return null;
  const current = editors.installed.find((editor) => editor.id === editors.default);
  return (
    <SettingsRow label="Default editor">
      <Dropdown
        label="Default editor"
        title={current?.name ?? editors.installed[0]?.name ?? ""}
        items={() =>
          editors.installed.map((editor) => ({
            title: editor.name,
            checked: editor.id === editors.default,
            onSelect: () => {
              setDefaultEditor(editor.id).catch(() => {
                actions.toast("Could not save the default editor", "error");
              });
            },
          }))
        }
      />
    </SettingsRow>
  );
}

/** The mic's model (B154) and its download on this computer. */
function VoiceRow() {
  const { status, choose, download, remove } = useVoiceSettings();
  const [confirm, setConfirm] = useState(false);
  if (status === null) return null;
  const choices = modelChoices(status);
  const installing = status.state === "installing";
  const label = (id: string) => choices.find((c) => c.value === id)?.label ?? id;
  return (
    <>
      <SettingsRow
        label="Voice input"
        help="Bigger catches more words but is slower. English only, run on this computer."
      >
        {installing && (
          <>
            <Fireflies />
            <span className="dks-val">{voiceStateLabel(status).label}</span>
          </>
        )}
        <Dropdown
          label="Speech model"
          title={status.models.find((m) => m.id === status.model)?.label ?? status.model}
          disabled={installing}
          items={() =>
            choiceItems(
              choices.map((c) => c.value),
              status.model,
              label,
              choose,
            )
          }
        />
        {status.state === "ready" ? (
          <Button
            onClick={() => {
              setConfirm(true);
            }}
          >
            Remove download
          </Button>
        ) : (
          <Button disabled={installing} onClick={download}>
            {status.state === "install_failed" ? "Try again" : "Download"}
          </Button>
        )}
      </SettingsRow>
      {status.detail !== null && <Failure text={status.detail} />}
      {confirm && (
        <Confirm
          title="Remove voice input?"
          message="The mic asks to download it again the next time."
          action="Remove"
          destructive
          onConfirm={remove}
          onClose={() => {
            setConfirm(false);
          }}
        />
      )}
    </>
  );
}

/** The Linux app's own switch, kept by the Tauri side. */
function StartAtLoginRow() {
  const bridge = useBridge();
  const [settings, setSettings] = useState<LinuxSettings | null>(null);
  useEffect(() => {
    let live = true;
    void bridge.settings().then((found) => {
      if (live) setSettings(found);
    });
    return () => {
      live = false;
    };
  }, [bridge]);
  if (settings === null) return null;
  return (
    <SwitchRow
      label="Open the Nest window when I log in"
      on={settings.startAtLogin}
      onChange={(startAtLogin) => {
        setSettings({ ...settings, startAtLogin });
        void bridge.setSettings({ startAtLogin }).then(setSettings);
      }}
    />
  );
}
