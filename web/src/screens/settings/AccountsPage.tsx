import { useEffect, useState } from "react";
import type {
  EngineState,
  GithubAccount,
  GithubState,
  ProviderInfo,
  UsagePeriod,
} from "../../api/types.ts";
import { tokens } from "../../format.ts";
import { useActions, useStore } from "../../store/context.ts";
import { EngineMark } from "../../ui/EngineMark.tsx";
import { EngineAccounts } from "./AccountRows.tsx";
import { LocalModels } from "./LocalModels.tsx";
import { Loading, Row, Section, Status, type StatusTone } from "./rows.tsx";
import { engineTokens } from "./weekTokens.ts";
import { useWeekUsage } from "./useWeekUsage.ts";

const GITHUB: Record<GithubState, { tone: StatusTone; label: string }> = {
  signed_in: { tone: "ok", label: "Signed in" },
  signed_out: { tone: "wait", label: "Signed out" },
  unavailable: { tone: "bad", label: "gh not installed" },
};

// Claude's, Codex's and Antigravity's accounts have sections of their own; every other engine
// is a row of Other engines.
const OWN_SECTIONS = new Set(["claude", "codex", "antigravity"]);

/**
 * Each engine's accounts (B98, D124), the other engines (B107), the local models (B106),
 * first when the user chose them only, and the GitHub login, each with the
 * week's tokens (B177.8.9). Adding an account and signing in happen on the Mac; Nest keeps only an engine's API key, in its
 * Keychain.
 */
export function AccountsPage() {
  const { state, actions } = useStore();
  const { github } = state.settings;
  const engines = (state.providers ?? []).filter((p) => !OWN_SECTIONS.has(p.name));
  const antigravity = state.providers?.find((p) => p.name === "antigravity");
  const local = state.local.list;
  // With local models, signing in to an engine is a choice, not a need (B106).
  const optional = local !== null && (local.local_only || local.models.length > 0);
  const localFirst = local?.local_only === true;
  const week = useWeekUsage();
  const localModels = <LocalModels week={week} />;

  useEffect(() => {
    void actions.loadAccounts();
    void actions.loadLocalModels();
  }, [actions]);

  return (
    <>
      {localFirst && localModels}
      <EngineAccounts provider="claude" optional={optional} week={week} />
      <EngineAccounts provider="codex" optional={optional} week={week} />
      {antigravity !== undefined && (
        <EngineAccounts provider="antigravity" optional={optional} week={week}>
          <Engine engine={antigravity} used={0} sub />
        </EngineAccounts>
      )}
      {engines.length > 0 && <OtherEngines engines={engines} week={week} />}
      {!localFirst && localModels}
      {github === null ? <Loading title="GitHub" /> : <GitHub account={github} />}
    </>
  );
}

const ENGINE_STATE: Record<EngineState, { tone: StatusTone; label: string }> = {
  ready: { tone: "ok", label: "Ready" },
  not_installed: { tone: "wait", label: "Nest's copy not installed" },
  installing: { tone: "run", label: "Installing" },
  install_failed: { tone: "bad", label: "Install failed" },
};

/** The state beside an engine: why it cannot run, else whether it is signed in. */
function engineStatus(engine: ProviderInfo): { tone: StatusTone; label: string } {
  // Nest does not fetch an engine the user installs themselves: it was not found on PATH.
  if (engine.state === "not_installed" && !engine.installable) {
    return { tone: "wait", label: "Not on PATH: install it yourself" };
  }
  if (engine.state !== "ready" || engine.signed_in === true) return ENGINE_STATE[engine.state];
  if (engine.sign_in === "api_key") return { tone: "wait", label: "No key" };
  return CODEX_STATE[String(engine.signed_in) as keyof typeof CODEX_STATE];
}

const GIT_WARNING =
  "Nest cannot block this engine's git commands, so it may commit or push on its own.";

/** The engines past Claude and Codex (B107), one compact row each, as one section. */
function OtherEngines({ engines, week }: { engines: ProviderInfo[]; week: UsagePeriod | null }) {
  return (
    <Section title="Other engines" className="acct">
      {engines.map((engine) => (
        <Engine key={engine.name} engine={engine} used={weekOf(week, engine)} />
      ))}
    </Section>
  );
}

function weekOf(week: UsagePeriod | null, engine: ProviderInfo): number {
  return week === null || engine.state !== "ready" ? 0 : engineTokens(week, engine.name);
}

/**
 * An engine Nest runs over ACP: its name, version and labels, a warning mark when Nest
 * cannot block its git commands, its state and its one action. Under its accounts (`sub`),
 * only what the account rows do not say: its version, whether it can run and the warning.
 */
function Engine({
  engine,
  used,
  sub = false,
}: {
  engine: ProviderInfo;
  used: number;
  sub?: boolean;
}) {
  const [addingKey, setAddingKey] = useState(false);
  const status = engineStatus(engine);
  const needsKey =
    engine.state === "ready" && engine.sign_in === "api_key" && engine.signed_in !== true;
  return (
    <>
      <Row
        label={
          <>
            <span className="eng-name">
              {!sub && <EngineMark provider={engine.name} size={16} />}
              <span>{engine.display_name}</span>
              {!engine.git_guard && (
                <span className="eng-warn" role="img" aria-label={GIT_WARNING} title={GIT_WARNING}>
                  ⚠
                </span>
              )}
            </span>
            {engine.version !== null && <span className="hint mono">{engine.version}</span>}
            {used > 0 && <span className="hint">{tokens(used)} this week</span>}
          </>
        }
      >
        {!(sub && engine.state === "ready") && <Status tone={status.tone} label={status.label} />}
        <EngineAction
          engine={engine}
          sub={sub}
          addingKey={addingKey}
          onAddKey={() => {
            setAddingKey(true);
          }}
        />
      </Row>
      {engine.state === "install_failed" && engine.state_detail !== null && (
        <p className="srow note">{engine.state_detail}</p>
      )}
      {needsKey && addingKey && <KeyField engine={engine} />}
    </>
  );
}

/** The row's one action: install, add or remove a key, or copy the sign-in command. */
function EngineAction({
  engine,
  addingKey,
  onAddKey,
  sub,
}: {
  engine: ProviderInfo;
  addingKey: boolean;
  onAddKey: () => void;
  // Under its accounts, whose rows sign in.
  sub: boolean;
}) {
  const actions = useActions();
  const [busy, setBusy] = useState(false);
  const name = engine.display_name;
  const run = (action: () => Promise<unknown>) => {
    setBusy(true);
    void action().finally(() => {
      setBusy(false);
    });
  };
  if (engine.state !== "ready") {
    const canInstall =
      engine.installable && (engine.state === "not_installed" || engine.state === "install_failed");
    if (!canInstall) return null;
    return (
      <button
        className="b"
        aria-label={`Install ${name}`}
        disabled={busy}
        onClick={() => {
          run(() => actions.installEngine(engine.name));
        }}
      >
        {engine.state === "install_failed" ? "Install again" : "Install"}
      </button>
    );
  }
  if (engine.sign_in === "api_key") {
    if (engine.signed_in === true) {
      return (
        <button
          className="b"
          aria-label={`Remove the ${name} API key`}
          disabled={busy}
          onClick={() => {
            run(() => actions.removeEngineKey(engine.name));
          }}
        >
          Remove key
        </button>
      );
    }
    return addingKey ? null : (
      <button className="b" aria-label={`Add a ${name} API key`} onClick={onAddKey}>
        Add key
      </button>
    );
  }
  if (
    !sub &&
    engine.sign_in === "terminal" &&
    engine.signed_in !== true &&
    engine.login_command !== null
  ) {
    return <CopyLogin command={engine.login_command} name={name} />;
  }
  return null;
}

/** A key pasted here goes to the Mac's Keychain. */
function KeyField({ engine }: { engine: ProviderInfo }) {
  const actions = useActions();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const name = engine.display_name;
  const save = () => {
    const typed = key.trim();
    if (typed === "") return;
    setBusy(true);
    void actions.saveEngineKey(engine.name, typed).then((saved) => {
      setBusy(false);
      if (saved) setKey("");
    });
  };
  return (
    <form
      className="srow"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <input
        className="cfg-search"
        type="password"
        autoComplete="off"
        aria-label={`${name} API key`}
        placeholder={`Paste your ${name} API key`}
        value={key}
        onChange={(event) => {
          setKey(event.target.value);
        }}
      />
      <button className="b b-pri" type="submit" disabled={busy || key.trim() === ""}>
        Save
      </button>
    </form>
  );
}

/** The phone cannot run Terminal: the engine's login command is copied, to run on the Mac. */
function CopyLogin({ command, name }: { command: string; name: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard.writeText(command).then(
      () => {
        setCopied(true);
      },
      () => {
        setCopied(false);
      },
    );
  };
  return (
    <button className="b" aria-label={`Copy the ${name} sign-in command`} onClick={copy}>
      {copied ? "Copied" : "Copy sign-in command"}
    </button>
  );
}

const CODEX_STATE = {
  true: { tone: "ok", label: "Signed in" },
  false: { tone: "wait", label: "Signed out" },
  null: { tone: "idle", label: "Not checked" },
} as const;

function GitHub({ account }: { account: GithubAccount }) {
  const actions = useActions();
  const [checking, setChecking] = useState(false);
  const status = GITHUB[account.state];
  return (
    <Section title="GitHub" className="acct">
      <Row
        label={
          <span className="eng-name">
            <EngineMark provider="copilot" size={16} />
            <span>{account.login ?? "GitHub"}</span>
          </span>
        }
      >
        <Status tone={status.tone} label={status.label} />
        <button
          className="b"
          disabled={checking}
          onClick={() => {
            setChecking(true);
            void actions.checkGithub().finally(() => {
              setChecking(false);
            });
          }}
        >
          {checking ? "Checking..." : "Check again"}
        </button>
      </Row>
    </Section>
  );
}
