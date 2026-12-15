import { useEffect, useState } from "react";
import { shortPath } from "../../../screens/settings/configText.ts";
import { CLAUDE } from "../../../store/catalog.ts";
import { useStore } from "../../../store/context.ts";
import { Fireflies } from "../../../ui/Fireflies.tsx";
import { Confirm } from "../../sheets/Alert.tsx";
import { Button } from "../../ui/controls.tsx";
import { Failure } from "../rows.tsx";

/** The Claude Code that Nest brings, and putting it in the terminal too while it is not there. */
export function ClaudeCodeRow() {
  const { state, actions } = useStore();
  const [asking, setAsking] = useState(false);
  const { configuration, install } = state.settings;
  const claude = configuration?.engines.find((engine) => engine.id === CLAUDE);
  const missing = configuration === null;
  useEffect(() => {
    if (missing) void actions.loadConfiguration();
  }, [actions, missing]);
  if (claude === undefined) return null;
  const found = claude.standalone;
  return (
    <>
      <div className="dka-r wide">
        <span className="dka-name sub">
          Claude Code
          {claude.bundled_version !== null && <small>{claude.bundled_version}</small>}
        </span>
        <span className="dka-text">
          {found === null
            ? "Comes with Nest"
            : `Comes with Nest, also at ${shortPath(found.path)}${found.version === null ? "" : ` ${found.version}`}`}
        </span>
        <span className="dka-end">
          {install?.state === "running" ? (
            <>
              <Fireflies />
              {install.message ?? "Installing"}
            </>
          ) : (
            found === null && (
              <Button
                onClick={() => {
                  setAsking(true);
                }}
              >
                Install for the terminal
              </Button>
            )
          )}
        </span>
      </div>
      {install?.state === "failed" && (
        <Failure text={`Installing failed: ${install.message ?? "no reason given"}`} />
      )}
      {asking && (
        <Confirm
          title="Install Claude Code?"
          message="Nest runs Anthropic's installer from claude.ai/install.sh, so claude also works in a terminal."
          action="Install"
          onConfirm={() => void actions.installClaudeCode()}
          onClose={() => {
            setAsking(false);
          }}
        />
      )}
    </>
  );
}
