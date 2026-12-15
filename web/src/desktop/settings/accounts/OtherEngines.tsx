import { useEffect, useState } from "react";
import type { UsagePeriod } from "../../../api/types.ts";
import { engineTokens } from "../../../screens/settings/weekTokens.ts";
import { useActions, useStore } from "../../../store/context.ts";
import { EngineMark } from "../../../ui/EngineMark.tsx";
import { Fireflies } from "../../../ui/Fireflies.tsx";
import { Confirm } from "../../sheets/Alert.tsx";
import { Button, TextField } from "../../ui/controls.tsx";
import { useSettingsChange } from "../config/util.ts";
import { Helped, WarningLine } from "../rows.tsx";
import { engineSetup, quietState, type EngineAction, type EngineSetup } from "./engineSetup.ts";
import { AccountsSection, RowMenu, WeekTokens } from "./parts.tsx";

/** The engines past Claude and Codex (B107), one compact row each, as one section. */
export function OtherEnginesSection({ setups, week }: RowsProps) {
  return (
    <AccountsSection title="Other engines">
      <OtherEngineRows setups={setups} week={week} />
    </AccountsSection>
  );
}

/**
 * An engine's own line under its accounts, as Claude Code's under Claude's: its version, its
 * state while it cannot run, the git warning and its install or key action. Signing in is on
 * the account rows above.
 */
export function EngineSetupRow({ name }: { name: string }) {
  const { state } = useStore();
  const provider = state.providers?.find((p) => p.name === name);
  if (provider === undefined) return null;
  return <OtherEngineRow setup={engineSetup(provider)} week={null} sub />;
}

interface RowsProps {
  setups: EngineSetup[];
  week: UsagePeriod | null;
}

/** The rows themselves; the setup guide's Engine step shows them without a week. */
export function OtherEngineRows({ setups, week }: RowsProps) {
  const actions = useActions();
  // A sign-in in a terminal sends no event, so the engines are asked again on the way back.
  useEffect(() => {
    const back = () => {
      if (document.visibilityState === "visible") void actions.loadProviders(true);
    };
    window.addEventListener("focus", back);
    return () => {
      window.removeEventListener("focus", back);
    };
  }, [actions]);
  return (
    <div role="group" aria-label="Other engines">
      {setups.map((setup) => (
        <OtherEngineRow key={setup.name} setup={setup} week={week} />
      ))}
    </div>
  );
}

/** An engine's mark, name and version, its week once it runs, its state and its one action. */
function OtherEngineRow({
  setup,
  week,
  sub = false,
}: {
  setup: EngineSetup;
  week: UsagePeriod | null;
  // Under its accounts: no mark, week or limits, and no sign-in of its own.
  sub?: boolean;
}) {
  const actions = useActions();
  const change = useSettingsChange();
  const [addingKey, setAddingKey] = useState(false);
  const [key, setKey] = useState("");
  const [removingKey, setRemovingKey] = useState(false);

  // The key goes to the daemon only, which keeps it in the keyring; the field empties.
  const saveKey = () => {
    const typed = key.trim();
    if (typed === "") return;
    setKey("");
    setAddingKey(false);
    void actions.saveEngineKey(setup.name, typed);
  };
  const copy = (command: string) => {
    change("Could not copy the command", async () => {
      await navigator.clipboard.writeText(command);
      actions.toast("Copied");
    });
  };

  const action: EngineAction =
    sub && setup.action.kind === "signIn" ? { kind: "none" } : setup.action;
  const used = setup.ready && week !== null ? engineTokens(week, setup.name) : null;
  const state = sub && setup.ready ? null : quietState(setup);
  return (
    <div className={used === null ? "dka-r wide" : "dka-r"} role="group" aria-label={setup.title}>
      <span className={sub ? "dka-name sub" : "dka-name in"}>
        {!sub && <EngineMark provider={setup.name} size={14} />}
        <Helped help={setup.stateHelp ?? undefined}>{setup.title}</Helped>
        {setup.version !== null && <small>{setup.version}</small>}
      </span>
      {used !== null && (
        <>
          <WeekTokens count={used} />
          <span className="dka-lim">Limits not reported</span>
        </>
      )}
      {setup.failure !== null && <span className="dka-text">{setup.failure}</span>}
      <span className="dka-end">
        {setup.installing && <Fireflies />}
        {setup.gitWarning !== null && setup.ready ? (
          <Helped help={setup.gitWarning}>
            <WarningLine text="Nest cannot stop its git" />
          </Helped>
        ) : (
          state !== null && <span>{state}</span>
        )}
        {action.kind === "install" && (
          <Button
            onClick={() => {
              void actions.installEngine(setup.name);
            }}
          >
            {action.again ? "Install again" : "Install"}
          </Button>
        )}
        {/* This app cannot start a terminal running a command: the login is copied to run. */}
        {action.kind === "signIn" && (
          <Button
            onClick={() => {
              copy(action.command);
            }}
          >
            Copy sign-in command
          </Button>
        )}
        {action.kind === "addKey" &&
          (addingKey ? (
            <form
              className="dka-key"
              onSubmit={(event) => {
                event.preventDefault();
                saveKey();
              }}
            >
              <TextField
                type="password"
                label={`${setup.title} API key`}
                placeholder={action.placeholder}
                value={key}
                onChange={setKey}
                autoFocus
              />
              <Button type="submit" kind="primary" disabled={key.trim() === ""}>
                Save
              </Button>
            </form>
          ) : (
            <Button
              onClick={() => {
                setAddingKey(true);
              }}
            >
              Add key
            </Button>
          ))}
        {action.kind === "removeKey" && (
          <RowMenu
            name={setup.title}
            items={[
              {
                title: "Remove key",
                danger: true,
                onSelect: () => {
                  setRemovingKey(true);
                },
              },
            ]}
          />
        )}
      </span>
      {removingKey && (
        <Confirm
          title={`Remove the ${setup.title} key?`}
          message={`${setup.title} chats cannot run until you save a key again.`}
          action="Remove"
          destructive
          onConfirm={() => void actions.removeEngineKey(setup.name)}
          onClose={() => {
            setRemovingKey(false);
          }}
        />
      )}
    </div>
  );
}
