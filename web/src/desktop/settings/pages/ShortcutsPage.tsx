import { Fragment, useEffect, useState, useSyncExternalStore } from "react";
import {
  changeMessage,
  SHORTCUT_GROUPS,
  SHORTCUTS,
  shortcuts as deviceShortcuts,
  shortcutText,
  type ShortcutAction,
  type ShortcutsStore,
} from "../../layout/shortcuts.ts";
import { Button } from "../../ui/controls.tsx";
import { HeaderTools } from "../header.tsx";
import { SettingsRow, SettingsSection } from "../rows.tsx";
import "../parts1/parts1.css";

// The window's commands are about as many as all the others.
const COLUMNS = [
  SHORTCUT_GROUPS.filter((group) => group.title === "Window"),
  SHORTCUT_GROUPS.filter((group) => group.title !== "Window"),
];

/**
 * Every command's keys by group (B81): a click on the keys records the next ones pressed in
 * the window for that command, refused keys say why on the row, and Restore defaults puts
 * every command back. The choices are kept on this device.
 */
export function ShortcutsPage({ store = deviceShortcuts }: { store?: ShortcutsStore }) {
  useSyncExternalStore(store.subscribe, () => store.version);
  const [recording, setRecording] = useState<ShortcutAction | null>(null);
  const [refusal, setRefusal] = useState<{ action: ShortcutAction; message: string } | null>(null);

  // The next key press goes to the recorder before the window's shortcuts can act on it.
  useEffect(() => {
    if (recording === null) return;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const result = store.record(event, recording);
      if (result === null) return;
      const message = changeMessage(result.change, result.shortcut);
      if (message === null) setRecording(null);
      else setRefusal({ action: recording, message });
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
    };
  }, [recording, store]);

  return (
    <>
      <HeaderTools>
        <Button
          className="dks-restore"
          disabled={!store.hasChanges}
          onClick={() => {
            setRecording(null);
            setRefusal(null);
            store.restoreDefaults();
          }}
        >
          Restore defaults
        </Button>
      </HeaderTools>
      <div className="dks-cols">
        {COLUMNS.map((groups, index) => (
          <div key={index}>
            {groups.map((group) => (
              <SettingsSection key={group.title} title={group.title}>
                {group.actions.map((action) => {
                  const on = recording === action;
                  return (
                    <SettingsRow key={action} label={SHORTCUTS[action].title}>
                      {refusal?.action === action && (
                        <span className="dks-refused">{refusal.message}</span>
                      )}
                      <button
                        type="button"
                        className={on ? "dks-keys recording" : "dks-keys"}
                        aria-label={on ? "Cancel" : `Change ${SHORTCUTS[action].title}`}
                        onClick={() => {
                          setRefusal(null);
                          setRecording(on ? null : action);
                        }}
                      >
                        {on ? (
                          "Press the new keys"
                        ) : (
                          <Keys text={shortcutText(store.shortcut(action))} />
                        )}
                      </button>
                    </SettingsRow>
                  );
                })}
              </SettingsSection>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

/** "Ctrl+Shift+T" as a cap for each key; a run of digits as its two ends. */
function Keys({ text }: { text: string }) {
  return text.split(" … ").map((part, index) => (
    <Fragment key={part}>
      {index > 0 && <span>to</span>}
      <span>
        {part.split("+").map((key) => (
          <kbd key={key}>{key}</kbd>
        ))}
      </span>
    </Fragment>
  ));
}
