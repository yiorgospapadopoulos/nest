import { useState } from "react";
import { useStore } from "../../store/context.ts";
import { modelChoices, useVoiceSettings, voiceStateLabel } from "../chat/voice/useVoiceSettings.ts";
import { Confirm } from "../pixies/Confirm.tsx";
import { KEEP_AWAKE_TITLE } from "./choices.ts";
import { Row, Section, SelectRow, Status, SwitchRow } from "./rows.tsx";

/** What Nest does on the computer: staying awake, and the mic's model (B154). */
export function GeneralPage() {
  return (
    <>
      <Section>
        <KeepAwakeRow />
      </Section>
      <VoiceSection />
    </>
  );
}

/** Whether the computer stays awake while any chat works (B177.1). */
function KeepAwakeRow() {
  const { state, actions } = useStore();
  const limits = state.settings.limits;
  return (
    <SwitchRow
      label={KEEP_AWAKE_TITLE}
      on={limits?.keep_awake ?? true}
      disabled={limits === null}
      onToggle={() => {
        if (limits !== null) {
          void actions.saveSection("limits", { ...limits, keep_awake: !limits.keep_awake }, limits);
        }
      }}
    />
  );
}

/** The mic's model, downloaded on the computer Nest runs on (B154). */
function VoiceSection() {
  const { status, choose, download, remove } = useVoiceSettings();
  const [confirm, setConfirm] = useState(false);
  if (status === null) return null;
  const shown = voiceStateLabel(status);
  return (
    <Section title="Voice input">
      <SelectRow
        label="Model"
        value={status.model}
        choices={modelChoices(status)}
        disabled={status.state === "installing"}
        onChange={choose}
      />
      <Row label="State">
        <Status tone={shown.tone} label={shown.label} />
      </Row>
      {status.detail !== null && <p className="srow note">{status.detail}</p>}
      <Row label={status.state === "ready" ? "Remove the download" : "Download"}>
        {status.state === "ready" ? (
          <button
            className="b"
            onClick={() => {
              setConfirm(true);
            }}
          >
            Remove
          </button>
        ) : (
          <button className="b" disabled={status.state === "installing"} onClick={download}>
            {status.state === "install_failed" ? "Try again" : "Download"}
          </button>
        )}
      </Row>
      {confirm && (
        <Confirm
          title="Remove voice input?"
          about="The mic asks to download it again the next time."
          action="Remove"
          onConfirm={remove}
          onClose={() => {
            setConfirm(false);
          }}
        />
      )}
    </Section>
  );
}
