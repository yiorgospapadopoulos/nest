import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { BankedCredit, EngineAccount, UsagePeriod } from "../../../api/types.ts";
import {
  accountDetail,
  bankedTitle,
  creditExpiry,
  creditTitle,
  finishSignIn,
  LIMIT_RESET,
  limitLine,
  limitResetTitle,
  ownWindows,
  used,
} from "../../../screens/settings/accountText.ts";
import { nearlyFull } from "../../../screens/settings/limitTimeline.ts";
import { engineColor } from "../../../screens/settings/usageSplit.ts";
import { accountTokens } from "../../../screens/settings/weekTokens.ts";
import { useActions, useStore } from "../../../store/context.ts";
import { engineTitle } from "../../../store/usageMeter.ts";
import { EngineMark } from "../../../ui/EngineMark.tsx";
import { Fireflies } from "../../../ui/Fireflies.tsx";
import { Level } from "../../../ui/plots/Plots.tsx";
import { useApi } from "../../context.ts";
import { Confirm } from "../../sheets/Alert.tsx";
import { Button } from "../../ui/controls.tsx";
import type { MenuEntry } from "../../ui/menuItems.ts";
import { Popover } from "../../ui/Popover.tsx";
import { RenameField } from "../../ui/RenameField.tsx";
import { FoldChevron } from "../config/parts.tsx";
import { useSettingsChange } from "../config/util.ts";
import {
  AddButton,
  Failure,
  Helped,
  RadioMark,
  SettingsListRow,
  SettingsSection,
} from "../rows.tsx";
import { ClaudeCodeRow } from "./ClaudeCodeRow.tsx";
import { EngineSetupRow } from "./OtherEngines.tsx";
import { AccountsSection, RowMenu, WeekTokens } from "./parts.tsx";
import { useSignIn } from "./signIn.ts";

/**
 * An engine's accounts as a radio group (B98): the round mark is on the one turns run on,
 * and a click on another signed-in row moves it.
 */
export function EngineAccounts({
  provider,
  optional,
  week,
  columns = false,
}: {
  provider: "claude" | "codex" | "antigravity";
  // With local models, signing in is a choice, not a need (B106).
  optional: boolean;
  week: UsagePeriod | null;
  columns?: boolean;
}) {
  const { state } = useStore();
  const { add } = useSignIn();
  const engine = engineTitle(provider);
  const accounts = (state.settings.accounts ?? []).filter((a) => a.provider === provider);

  return (
    <AccountsSection
      title={engine}
      help="Chats run on the selected account. Pick another to switch."
      columns={columns}
      tools={
        <>
          {/* Claude Code keeps no banked resets. */}
          {provider === "codex" && <BankedResetsButton accounts={accounts} />}
          <AddButton
            title={`Add ${engine} account`}
            onClick={() => {
              add(provider);
            }}
          />
        </>
      }
    >
      <div role="radiogroup" aria-label={`${engine} account in use`}>
        {accounts.map((account) => (
          <div key={account.id}>
            <AccountRow account={account} accounts={accounts} optional={optional} week={week} />
            {account.error !== null && <Failure text={`Signing in failed: ${account.error}`} />}
          </div>
        ))}
      </div>
      {provider === "claude" && <ClaudeCodeRow />}
      {provider === "antigravity" && <EngineSetupRow name={provider} />}
    </AccountsSection>
  );
}

function AccountRow({
  account,
  accounts,
  optional,
  week,
}: {
  account: EngineAccount;
  accounts: EngineAccount[];
  optional: boolean;
  week: UsagePeriod | null;
}) {
  const actions = useActions();
  const [renaming, setRenaming] = useState(false);
  const engine = engineTitle(account.provider);
  const activate = (id: string) => void actions.activateAccount(id);

  // Up and Down move the check to the signed-in account above or below.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === " ") {
      event.preventDefault();
      activate(account.id);
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    const choices = accounts.filter((a) => a.signed_in === true || a.id === account.id);
    const next =
      choices[choices.findIndex((a) => a.id === account.id) + (event.key === "ArrowUp" ? -1 : 1)];
    if (next === undefined) return;
    event.preventDefault();
    activate(next.id);
    event.currentTarget
      .closest("[role=radiogroup]")
      ?.querySelector<HTMLElement>(`[data-account="${CSS.escape(next.id)}"]`)
      ?.focus();
  };

  return (
    <div
      data-account={account.id}
      className="dka-r tall"
      role="radio"
      aria-checked={account.active}
      aria-label={`Use ${account.title} for ${engine}`}
      tabIndex={account.active ? 0 : -1}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("button, input") === null) activate(account.id);
      }}
      onKeyDown={onKeyDown}
    >
      <span className="dka-name">
        <RadioMark on={account.active} />
        <EngineMark provider={account.provider} size={16} />
        {renaming ? (
          <RenameField
            value={account.name ?? account.title}
            label="Name"
            className="dks-lrename"
            onCommit={(name) => {
              setRenaming(false);
              void actions.renameAccount(account.id, name);
            }}
            onCancel={() => {
              setRenaming(false);
            }}
          />
        ) : (
          <>
            <span className="dka-title">
              <Helped help={accountDetail(account) ?? undefined}>{account.title}</Helped>
            </span>
            {account.plan !== null && <small>{account.plan}</small>}
          </>
        )}
      </span>
      <WeekTokens count={week === null ? null : accountTokens(week, account, accounts)} />
      <AccountLimits account={account} optional={optional} />
      <span className="dka-end">
        <AccountControls
          account={account}
          optional={optional}
          onRename={() => {
            setRenaming(true);
          }}
        />
      </span>
    </div>
  );
}

/** The account's 5 hour and weekly limits side by side; every one while the pointer rests on them. */
export function AccountLimits({
  account,
  optional,
}: {
  account: EngineAccount;
  optional: boolean;
}) {
  if (account.signing_in) return <span className="dka-lim">{finishSignIn(account.provider)}</span>;
  if (account.signed_in !== true) {
    const state =
      account.signed_in === null
        ? "Not checked"
        : optional
          ? "Not signed in, optional"
          : "Signed out";
    return <span className="dka-lim">{state}</span>;
  }
  const windows = ownWindows(account);
  if (windows.length === 0) return <span className="dka-lim">Limits not reported</span>;
  const now = new Date();
  const every = account.limits.map((window) => limitLine(window, now)).join(", ");
  return (
    <span className="dka-lims">
      {windows.map((window) => {
        const full = nearlyFull(window);
        return (
          <span key={window.label} className="dka-lim">
            <Helped help={every}>
              <span className={full ? "num full" : "num"}>{used(window)}%</span> {window.label}
            </Helped>
            <Level
              value={used(window)}
              color={full ? "var(--engine-nearly-full)" : engineColor(account.provider)}
            />
          </span>
        );
      })}
    </span>
  );
}

/** Cancel while signing in; else Sign in when signed out, and the menu. */
function AccountControls({
  account,
  optional,
  onRename,
}: {
  account: EngineAccount;
  optional: boolean;
  onRename: () => void;
}) {
  const api = useApi();
  const actions = useActions();
  const { signIn } = useSignIn();
  const change = useSettingsChange();
  const [confirming, setConfirming] = useState<"signOut" | "remove" | "reset" | null>(null);
  const [busy, setBusy] = useState(false);

  if (account.signing_in) {
    return (
      <>
        <Fireflies />
        <Button
          onClick={() => {
            change("Could not cancel signing in", () => api.cancelAccountSignIn(account.id));
          }}
        >
          Cancel
        </Button>
      </>
    );
  }
  const signedIn = account.signed_in === true;
  const items = (): MenuEntry[] => [
    { title: "Rename…", onSelect: onRename },
    // Claude Code's limit reset (B161): it opens there after a question, and uses one if
    // the account has it.
    ...(account.limit_reset
      ? [
          {
            title: LIMIT_RESET.menu,
            onSelect: () => {
              setConfirming("reset");
            },
          },
        ]
      : []),
    ...(signedIn
      ? [
          {
            title: "Sign out",
            onSelect: () => {
              setConfirming("signOut");
            },
          },
        ]
      : []),
    ...(account.first
      ? []
      : [
          { type: "separator" as const },
          {
            title: "Remove",
            danger: true,
            onSelect: () => {
              setConfirming("remove");
            },
          },
        ]),
  ];
  const run = (call: () => Promise<void>) => {
    setBusy(true);
    void call().finally(() => {
      setBusy(false);
    });
  };
  // The first account is the engine's own login on this computer.
  const signOutNote = account.first && !optional ? firstSignOut(account.provider) : undefined;

  return (
    <>
      {!signedIn && (
        <Button
          kind={optional ? "soft" : "primary"}
          onClick={() => {
            signIn(account.id);
          }}
        >
          Sign in
        </Button>
      )}
      <RowMenu name={account.title} items={items} disabled={busy} />
      {confirming === "reset" && (
        <Confirm
          title={limitResetTitle(account)}
          message={LIMIT_RESET.message}
          action={LIMIT_RESET.action}
          onConfirm={() => void actions.openLimitReset(account.id)}
          onClose={() => {
            setConfirming(null);
          }}
        />
      )}
      {(confirming === "signOut" || confirming === "remove") && (
        <Confirm
          title={
            confirming === "remove" ? `Remove ${account.title}?` : `Sign out of ${account.title}?`
          }
          {...(confirming === "signOut" && signOutNote !== undefined
            ? { message: signOutNote }
            : {})}
          action={confirming === "remove" ? "Remove" : "Sign out"}
          destructive
          onConfirm={() => {
            run(() =>
              confirming === "remove"
                ? actions.removeAccount(account.id)
                : actions.signOutAccount(account.id),
            );
          }}
          onClose={() => {
            setConfirming(null);
          }}
        />
      )}
    </>
  );
}

/** What signing out of an engine's first account, its own login on this computer, also does. */
function firstSignOut(provider: string): string {
  if (provider === "claude") {
    return "Claude Code on this computer signs out too. Chats cannot run until you sign in again.";
  }
  const engine = engineTitle(provider);
  return `${engine} on this computer signs out too. ${engine} chats cannot run until you sign in again.`;
}

/** The banked resets: the count available on the button, each account's in a popover. */
function BankedResetsButton({ accounts }: { accounts: EngineAccount[] }) {
  const { state, actions } = useStore();
  const anchor = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [using, setUsing] = useState<{ account: EngineAccount; credit: BankedCredit } | null>(null);
  const available = accounts.reduce((sum, a) => sum + (a.banked_resets?.available ?? 0), 0);
  useEffect(() => {
    if (open) void actions.loadBankedResets("codex");
  }, [open, actions]);
  const signedIn = accounts.filter((a) => a.signed_in === true);
  return (
    <>
      <span ref={anchor} className="dka-anchor">
        <Button
          kind="plain"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
          }}
        >
          {bankedTitle(available)}
          <FoldChevron open />
        </Button>
      </span>
      {open && (
        <Popover
          anchor={anchor}
          label="Banked resets"
          onClose={() => {
            setOpen(false);
          }}
          className="dka-banked"
        >
          {signedIn.map((account) => {
            const credits = state.settings.bankedResets[account.id]?.credits ?? null;
            const none =
              (account.banked_resets?.available ?? 0) === 0 && (credits?.length ?? 0) === 0;
            return (
              <SettingsSection key={account.id} title={account.title} bare>
                {none ? (
                  <p className="dka-none">No banked resets</p>
                ) : credits === null ? (
                  <Fireflies />
                ) : (
                  <div className="dks-rows">
                    {credits.map((credit) => (
                      <SettingsListRow
                        key={credit.id}
                        title={creditTitle(credit)}
                        detail={creditExpiry(credit)}
                        trailing={
                          <Button
                            onClick={() => {
                              setOpen(false);
                              setUsing({ account, credit });
                            }}
                          >
                            Use
                          </Button>
                        }
                      />
                    ))}
                  </div>
                )}
              </SettingsSection>
            );
          })}
        </Popover>
      )}
      {using !== null && (
        <Confirm
          title={`Use a banked reset on ${using.account.title}?`}
          message="Its current Codex limits reset now."
          action="Use"
          onConfirm={() => void actions.useBankedReset(using.account.id, using.credit.id)}
          onClose={() => {
            setUsing(null);
          }}
        />
      )}
    </>
  );
}
