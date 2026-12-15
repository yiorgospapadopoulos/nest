import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { AccountProvider, EngineAccount, PairingCode, SetupCheck } from "../../api/types.ts";
import { useActions, useStore } from "../../store/context.ts";
import type { DraftModel } from "../layout/project.ts";
import { otherEngines } from "../settings/accounts/engineSetup.ts";
import { AddLocalSheet } from "../settings/accounts/AddLocalSheet.tsx";
import { OtherEngineRows } from "../settings/accounts/OtherEngines.tsx";
import { useSignIn } from "../settings/accounts/signIn.ts";
import { FoldChevron } from "../settings/config/parts.tsx";
import { PairingCodeView } from "../settings/parts3/PairingCodeView.tsx";
import { useApi, useBridge } from "../context.ts";
import { Fireflies } from "../../ui/Fireflies.tsx";
import { Button, Toggle } from "../ui/controls.tsx";
import { CheckAgain, FixAction, StepMark, TestNotification } from "./parts.tsx";
import { reachable, tailscaleStage, type Mark } from "./steps.ts";

const ENGINES: { provider: AccountProvider; title: string }[] = [
  { provider: "claude", title: "Claude Code" },
  { provider: "codex", title: "Codex" },
];

function EngineRow({
  provider,
  title,
  account,
}: {
  provider: AccountProvider;
  title: string;
  account: EngineAccount | undefined;
}) {
  const { add, signIn } = useSignIn();
  const bridge = useBridge();
  // Once a sign-in started: a browser can open behind Nest (GNOME does), so the row says
  // where it goes on, and can bring the page back or start again (B136). Claude Code's own
  // login runs in a terminal and opens its own page, so for it there is no address (B162).
  const [started, setStarted] = useState(false);
  const [page, setPage] = useState<string | null>(null);
  const start = () => {
    const opened = (url: string | null) => {
      setStarted(true);
      setPage(url);
    };
    if (account === undefined) add(provider, opened);
    else signIn(account.id, opened);
  };
  if (account?.signed_in === true) {
    return (
      <div className="su-row">
        <b>{title}</b>
        <StepMark mark="ok" />
      </div>
    );
  }
  return (
    <div className="su-row">
      <b>{title}</b>
      {started && (
        <span className="su-quiet">
          {provider === "claude"
            ? "Finish signing in in the terminal."
            : "Finish signing in in your browser."}
        </span>
      )}
      {page !== null ? (
        <Button onClick={() => void bridge.openExternal(page)}>Open again</Button>
      ) : (
        <Button onClick={start}>{started ? "Sign in again" : "Sign in"}</Button>
      )}
    </div>
  );
}

/**
 * Claude Code, Codex or local models, through the same actions as Settings > Accounts, and
 * every other engine under Other engines, opened here: the guide never leaves for Settings.
 * Add local model opens Settings' own sheet over the guide (B174); one added model passes
 * the step, with or without a sign-in.
 */
export function EnginePage({ onChanged }: { onChanged: () => void }) {
  const { state, actions } = useStore();
  const [more, setMore] = useState(false);
  const [addingLocal, setAddingLocal] = useState(false);
  const others = otherEngines(state.providers ?? []);
  const accounts = state.settings.accounts ?? [];
  const local = state.local.list;
  // An install that chose local models only before B174 keeps its tick.
  const hasLocal = local !== null && (local.models.length > 0 || local.local_only);
  const signedIn = accounts.filter((account) => account.signed_in === true).length;
  useEffect(() => {
    void actions.loadAccounts();
    void actions.loadLocalModels();
  }, [actions]);
  // A sign-in ends in the browser or terminal; its `accounts.changed` makes the check worth
  // asking again.
  useEffect(() => {
    if (signedIn > 0) onChanged();
  }, [signedIn, onChanged]);
  return (
    <div className="su-rows">
      {ENGINES.map(({ provider, title }) => (
        <EngineRow
          key={provider}
          provider={provider}
          title={title}
          account={accounts.find((a) => a.provider === provider)}
        />
      ))}
      <div className="su-row">
        <b>Local models</b>
        {hasLocal && <StepMark mark="ok" />}
        <Button
          onClick={() => {
            setAddingLocal(true);
          }}
        >
          Add local model
        </Button>
      </div>
      {others.length > 0 && (
        <div className="su-row">
          <b>Other engines</b>
          {others.some((setup) => setup.ready) && <StepMark mark="ok" />}
          <Button
            aria-expanded={more}
            onClick={() => {
              setMore(!more);
            }}
          >
            {more ? "Hide" : "Show"}
            <FoldChevron open={more} />
          </Button>
        </div>
      )}
      {more && others.length > 0 && <OtherEngineRows setups={others} week={null} />}
      {addingLocal && (
        <AddLocalSheet
          onClose={() => {
            setAddingLocal(false);
            // The sheet read the list after adding; the check is worth asking again.
            onChanged();
          }}
        />
      )}
    </div>
  );
}

interface CheckedProps {
  check: SetupCheck | undefined;
  checking: boolean;
  onCheck: () => void;
}

/** A check's message, its fix and Check again. GitHub's page is a Download. */
export function GenericPage({ check, checking, onCheck }: CheckedProps) {
  const line = check === undefined ? null : check.message || check.detail;
  return (
    <>
      {line != null && line !== "" && <p className="su-line">{line}</p>}
      {check?.fix != null && (
        <FixAction fix={check.fix} open={check.id === "github" ? "Download" : "Open"} />
      )}
      <CheckAgain checking={checking} onCheck={onCheck} />
    </>
  );
}

function Line({ mark, children }: { mark: Mark; children: string }) {
  return (
    <p className="su-step">
      <StepMark mark={mark} />
      {children}
    </p>
  );
}

/** Sharing Nest on the tailnet, which the daemon runs itself: no Terminal (B130). */
function ShareButton({ onShared }: { onShared: (check: SetupCheck) => void }) {
  const actions = useActions();
  const api = useApi();
  const [sharing, setSharing] = useState(false);
  const share = () => {
    setSharing(true);
    api
      .shareTailscale()
      .then(onShared, (error: unknown) => {
        actions.toast(error instanceof Error ? error.message : String(error), "error");
      })
      .finally(() => {
        setSharing(false);
      });
  };
  return (
    <div className="su-again">
      <Button kind="primary" disabled={sharing} onClick={share}>
        Share with my devices
      </Button>
      {sharing && <Fireflies />}
    </div>
  );
}

export const PAIRED_POLL_MS = 2000;

/**
 * Tailscale step by step, as far as the check says it has come: installed, signed in,
 * shared, then the pairing code in place, never before Nest is reachable.
 */
export function TailscalePage({ check, checking, onCheck }: CheckedProps) {
  const actions = useActions();
  // The share's own answer, which can carry Tailscale's link to turn HTTPS on; a newer
  // check from the guide replaces it.
  const [shared, setShared] = useState<{ after: SetupCheck | undefined; answer: SetupCheck }>();
  const shown = shared !== undefined && shared.after === check ? shared.answer : check;
  const stage = tailscaleStage(shown);
  const pairing = reachable(stage) && shown?.state !== "ok";
  const [code, setCode] = useState<PairingCode | null>(null);
  const newCode = useCallback(() => {
    void actions.pairingCode().then((created) => {
      if (created !== null) setCode(created);
    });
  }, [actions]);
  useEffect(() => {
    if (pairing) newCode();
  }, [pairing, newCode]);
  // The phone pairs on the phone: while the code shows the devices are asked, and a paired
  // one has the checks asked again, which ends the step (B170).
  useEffect(() => {
    if (!pairing) return undefined;
    const timer = setInterval(() => {
      void actions.devices().then((found) => {
        if (found?.some((device) => !device.is_local && device.revoked_at === null) !== true) {
          return;
        }
        clearInterval(timer);
        onCheck();
      });
    }, PAIRED_POLL_MS);
    return () => {
      clearInterval(timer);
    };
  }, [pairing, actions, onCheck]);
  if (shown === undefined) return <CheckAgain checking={checking} onCheck={onCheck} />;
  // The share's own answer says why Nest is not shared yet: Tailscale's link to turn HTTPS
  // on, or its words when it failed (B170).
  const answered = shown === shared?.answer;
  const onShared = (answer: SetupCheck) => {
    setShared({ after: check, answer });
    if (answer.stage !== "share") onCheck();
  };
  return (
    <>
      {stage === "install" || stage === "connect" ? (
        <Line mark="now">{shown.message}</Line>
      ) : (
        <Line mark="ok">Tailscale is running</Line>
      )}
      {stage === "install" && shown.fix !== null && <FixAction fix={shown.fix} />}
      {stage === "share" && answered && (
        <>
          <Line mark="now">{shown.message}</Line>
          {shown.fix !== null && <FixAction fix={shown.fix} />}
        </>
      )}
      {stage === "share" && <ShareButton onShared={onShared} />}
      {reachable(stage) && (
        <Line mark="ok">{`Shared with your devices at ${shown.detail ?? ""}`}</Line>
      )}
      {shown.state === "ok" && <Line mark="ok">Your phone is paired</Line>}
      {pairing && <Line mark="now">Open that address on your phone and enter this code</Line>}
      {pairing && code !== null && (
        <PairingCodeView code={code} className="su-code" onNewCode={newCode} />
      )}
      {!pairing && stage !== "share" && <CheckAgain checking={checking} onCheck={onCheck} />}
    </>
  );
}

/** `read` at once and again each time the window regains the focus; undefined until read. */
function useOnFocus<T>(read: () => Promise<T>): T | undefined {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    let live = true;
    const ask = () => {
      read().then(
        (found) => {
          if (live) setValue(() => found);
        },
        () => undefined,
      );
    };
    ask();
    window.addEventListener("focus", ask);
    return () => {
      live = false;
      window.removeEventListener("focus", ask);
    };
  }, [read]);
  return value;
}

/** A row of the group: its title, a line under it, and its switch. */
function SwitchGroupRow({
  title,
  line,
  children,
}: {
  title: string;
  line?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="su-srow">
      <span className="su-stitle">
        <b>{title}</b>
        {line}
      </span>
      {children}
    </div>
  );
}

/**
 * One switch per way a notification reaches the user, each showing its real state (design
 * C, as the Mac's): this computer's notification service and the phone's push. Both change
 * elsewhere, so their switches only show. ntfy is in Settings only (B130).
 */
export function NotificationsPage({ onSent }: { onSent: () => void }) {
  const bridge = useBridge();
  const api = useApi();
  const server = useOnFocus(useCallback(() => bridge.notificationServer(), [bridge]));
  const push = useOnFocus(useCallback(() => api.pushStatus(), [api]));
  return (
    <>
      <div className="su-switches">
        <SwitchGroupRow
          title="This computer"
          line={
            server === null && (
              <span className="su-sline su-fail">No notification service answers.</span>
            )
          }
        >
          <Toggle
            checked={server != null}
            onChange={() => undefined}
            label="This computer's notifications"
            disabled
          />
        </SwitchGroupRow>
        <SwitchGroupRow
          title="Phone"
          line={
            <span className="su-sline">Turn on in Settings &gt; Notifications on the phone</span>
          }
        >
          <Toggle
            checked={(push?.devices ?? 0) > 0}
            onChange={() => undefined}
            label="Phone notifications"
            disabled
          />
        </SwitchGroupRow>
      </div>
      <TestNotification onSent={onSent} />
    </>
  );
}

export function FirstChatPage({
  chat,
  disabled,
  onOpenChat,
  onAddProject,
}: {
  chat: DraftModel | null;
  disabled: boolean;
  onOpenChat: (chat: DraftModel | null) => void;
  onAddProject: () => void;
}) {
  return (
    <div className="su-again">
      <Button
        kind="primary"
        size="large"
        disabled={disabled}
        onClick={() => {
          onOpenChat(chat);
        }}
      >
        Open a chat
      </Button>
      <Button size="large" disabled={disabled} onClick={onAddProject}>
        Add a project
      </Button>
    </div>
  );
}
