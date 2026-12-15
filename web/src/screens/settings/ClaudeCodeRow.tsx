import { useEffect, useState } from "react";
import { CLAUDE } from "../../store/catalog.ts";
import { useStore } from "../../store/context.ts";
import { Confirm } from "../pixies/Confirm.tsx";
import { shortPath } from "./configText.ts";
import { Row } from "./rows.tsx";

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
      <Row
        label={
          <>
            <span>{["Claude Code", claude.bundled_version ?? ""].join(" ").trim()}</span>
            <span className="hint">
              {found === null
                ? "Comes with Nest"
                : `Comes with Nest, also at ${shortPath(found.path)}${found.version === null ? "" : ` ${found.version}`}`}
            </span>
          </>
        }
      >
        {install?.state === "running" ? (
          <span className="sval">{install.message ?? "Installing"}</span>
        ) : (
          found === null && (
            <button
              className="b"
              onClick={() => {
                setAsking(true);
              }}
            >
              Install for the terminal
            </button>
          )
        )}
      </Row>
      {install?.state === "failed" && (
        <p className="srow note cfg-bad" role="alert">
          {`Installing failed: ${install.message ?? "no reason given"}`}
        </p>
      )}
      {asking && (
        <Confirm
          title="Install Claude Code?"
          about="Nest runs Anthropic's installer from claude.ai/install.sh, so claude also works in a terminal."
          action="Install"
          neutral
          onConfirm={() => void actions.installClaudeCode()}
          onClose={() => {
            setAsking(false);
          }}
        />
      )}
    </>
  );
}
