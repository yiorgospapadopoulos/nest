import type {
  AccountWindow,
  BankedCredit,
  CheckResult,
  DownloadedModel,
  EngineAccount,
  FoundModel,
  LocalModel,
  LocalServer,
  ModelKind,
} from "../../api/types.ts";
import { percent } from "../../format.ts";
import { contextLabel } from "../../store/local.ts";
import type { StatusTone } from "./rows.tsx";

// Settings > Accounts' and Usage's words for engine accounts (B98) and local models (B106),
// as the Mac's AccountText, UsageText and LocalModelText write them.

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_MS = 24 * 3600_000;

const two = (n: number) => String(n).padStart(2, "0");

/** "18:30" today, "Mon 09:00" within six days, else "14 Oct". */
export function resetTime(at: Date, now: Date): string {
  const time = `${two(at.getHours())}:${two(at.getMinutes())}`;
  if (at.toDateString() === now.toDateString()) return time;
  const ahead = at.getTime() - now.getTime();
  if (ahead > 0 && ahead < 6 * DAY_MS) return `${String(WEEKDAYS[at.getDay()])} ${time}`;
  return `${String(at.getDate())} ${String(MONTHS[at.getMonth()])}`;
}

/** The percent used; a window past its reset reads 0 until the next report. */
export function used(window: AccountWindow): number {
  return window.reset ? 0 : percent(window.utilization);
}

/** "5 hour 64% · 23:40"; a window past its reset, or without a reset time, has no time. */
export function limitLine(window: AccountWindow, now: Date): string {
  const line = `${window.label} ${String(used(window))}%`;
  if (window.reset || window.resets_at === null) return line;
  return `${line} · ${resetTime(new Date(window.resets_at), now)}`;
}

/** "Resets 18:30", "Reset" past its reset time, or "Reset time not reported". */
export function resetLine(window: AccountWindow, now: Date): string {
  if (window.reset) return "Reset";
  if (window.resets_at === null) return "Reset time not reported";
  return `Resets ${resetTime(new Date(window.resets_at), now)}`;
}

/** The row's line under the title: the plan, then the email unless it is the title. */
export function accountDetail(account: EngineAccount): string | null {
  const email = account.email === "" || account.email === account.title ? null : account.email;
  const parts = [account.plan, email].filter((part): part is string => part !== null);
  return parts.length === 0 ? null : parts.join(" · ");
}

/** Where a sign-in that started goes on: Claude Code's own login runs in a terminal
 * (B162), Codex's page in the browser. */
export function finishSignIn(provider: string): string {
  return provider === "codex" ? "Finish in the browser" : "Finish in the terminal";
}

/** The login in a word; signing in is optional while local models run chats (B106). */
export function accountState(
  account: EngineAccount,
  optional: boolean,
): { tone: StatusTone; label: string } {
  if (account.signing_in) return { tone: "run", label: finishSignIn(account.provider) };
  if (account.signed_in === true) return { tone: "ok", label: "Signed in" };
  if (account.signed_in === false) {
    return { tone: "wait", label: optional ? "Not signed in, optional" : "Signed out" };
  }
  return { tone: "idle", label: "Not checked" };
}

/** What the Mac says before signing out of an engine's first account. */
export function signOutNote(account: EngineAccount, optional: boolean): string {
  if (!account.first || optional) return "";
  if (account.provider === "claude") {
    return "Claude Code on this Mac signs out too. Chats cannot run until you sign in again.";
  }
  const engine = account.provider === "codex" ? "Codex" : "Antigravity";
  return `${engine} on this Mac signs out too. ${engine} chats cannot run until you sign in again.`;
}

// Claude Code's limit reset (B161), as the Mac's AccountText words it.
export const LIMIT_RESET = {
  action: "Reset in Terminal",
  // In an account's menu.
  menu: "Limit reset in Terminal…",
  message:
    "Claude Code opens in a terminal on your computer and runs /limit-reset, which uses this account's limit reset if it has one.",
};

export function limitResetTitle(account: EngineAccount): string {
  return `Use the limit reset on ${account.title}?`;
}

/** "Banked resets", with the count available when there are any. */
export function bankedTitle(available: number): string {
  return available > 0 ? `Banked resets ${String(available)}` : "Banked resets";
}

export function creditTitle(credit: BankedCredit): string {
  return credit.title === null || credit.title === "" ? "Reset" : credit.title;
}

/** "expires 9 Nov"; null when Codex gives no date. */
export function creditExpiry(credit: BankedCredit): string | null {
  if (credit.expires_at === null) return null;
  const at = new Date(credit.expires_at);
  return `expires ${String(at.getDate())} ${String(MONTHS[at.getMonth()])}`;
}

// Local models.

/** A saved server by name: its app, else its address. */
export function serverTitle(server: LocalServer): string {
  return server.app ?? server.address;
}

/** "2 of 14 models added · key saved"; without the total for a server saved before it was kept. */
export function serverLine(server: LocalServer): string {
  const count =
    server.served === null
      ? `${String(server.added)} ${server.added === 1 ? "model" : "models"} added`
      : `${String(server.added)} of ${String(server.served)} models added`;
  return server.has_key ? `${count} · key saved` : count;
}

/** Whether the server answers, in Settings > Accounts. */
export function serverState(server: LocalServer): { tone: StatusTone; label: string } {
  return server.running
    ? { tone: "ok", label: "Answers" }
    : { tone: "wait", label: "Server not running" };
}

/** Whether a saved server answers, in the sheet's Find tab. */
export function savedState(server: LocalServer): { tone: StatusTone; label: string } {
  return server.running
    ? { tone: "ok", label: "Answers" }
    : { tone: "wait", label: "Not answering" };
}

/** What removing a server takes with it. */
export function removeServerMessage(server: LocalServer): string {
  const models =
    server.added === 0
      ? ""
      : server.added === 1
        ? "Its model goes with it. "
        : `Its ${String(server.added)} models go with it. `;
  const key = server.has_key ? "Its saved key is deleted. " : "";
  return `${models}${key}Chats on its models keep their history; choose another model to go on with them.`;
}

/** A model's line under its server: "128k context", or nothing when unknown. */
export function modelDetail(model: LocalModel): string | null {
  const context = contextLabel(model.context);
  return context === null ? null : `${context} context`;
}

/**
 * A model's state under its server: what stands against it as an agent first, then whether
 * the server has it loaded, where the server says. Nothing while its server is not running.
 */
export function modelState(model: LocalModel): { tone: StatusTone; label: string } | null {
  if (!model.running) return null;
  if (model.tools === "weak") return { tone: "wait", label: "Weak at tools" };
  if (model.tools === "none") return { tone: "bad", label: "Can't use tools" };
  if (model.loaded === true) return { tone: "ok", label: "Loaded" };
  return model.loaded === false ? { tone: "idle", label: "Not loaded" } : null;
}

/**
 * A found model's line: "LM Studio · localhost:1234 · 64k context · loaded". In one server's
 * own list the server is left out.
 */
export function foundPlace(model: FoundModel, withServer: boolean): string {
  const context = contextLabel(model.context);
  return [
    withServer ? model.app : null,
    withServer ? model.address : null,
    context === null ? null : `${context} context`,
    model.loaded === true ? "loaded" : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");
}

/** The quiet tag at a found model's end: added, or good at tools. */
export function foundTag(model: FoundModel): string | null {
  if (model.added) return "Added";
  return model.tools === "good" ? "Good at tools" : null;
}

/** What "Good at tools" means, at the foot of the sheet's list. */
export const TOOLS_NOTE =
  "Good at tools: the server does not rule tools out, the context is 64k or more and the model is 14B or larger.";

/** A model that cannot chat, by its kind. */
export const KIND_LABELS: Record<ModelKind, string> = {
  chat: "Chat",
  embedding: "Embedding",
  audio: "Audio",
  speech: "Speech",
  image: "Image",
  reranker: "Reranker",
};

/** The warnings under a found model that may fail as an agent or fill the Mac's memory. */
export function foundWarnings(model: FoundModel): string[] {
  const tools =
    model.tools === "weak"
      ? (model.weak_reason ?? "Likely too weak at tools: edits and commands may fail")
      : model.tools === "none"
        ? (model.weak_reason ?? "Can't use tools, so an agent can't edit files or run commands")
        : null;
  return [tools, model.memory_warning].filter((w): w is string => w !== null);
}

/** "Ollama · start Ollama to use it". */
export function downloadedLine(model: DownloadedModel): string {
  return `${model.source} · ${model.hint}`;
}

/** The sheet's add button. */
export function addTitle(count: number): string {
  if (count === 0) return "Add models";
  return count === 1 ? "Add 1 model" : `Add ${String(count)} models`;
}

/** The address field in the sheet. */
export const ADDRESS_LABEL = "Where the model provider runs";
export const ADDRESS_HINT =
  "The server's address. A path is kept, and a pasted /v1 or /v1/models is fine.";

/** The search field over the sheet's list. */
export function searchLabel(count: number): string {
  return count === 1 ? "Search 1 model" : `Search ${String(count)} models`;
}

/** Find on this computer with no server found; Enter address follows it as a link. */
export function noneFound(ports: readonly number[]): string {
  const tried =
    ports.length < 2
      ? ports.join("")
      : `${ports.slice(0, -1).join(", ")} and ${String(ports[ports.length - 1])}`;
  const where = ports.length === 0 ? "" : ` on the usual ports: ${tried}`;
  return `None found${where}. For another port or a server under a path, use`;
}

/**
 * The line under Check: what answered and which engines chats on it run on, or why no chat
 * could. A server none of whose chat APIs answers is never called usable.
 */
export function checkedLine(check: CheckResult, typed: string): { text: string; ok: boolean } {
  const server = check.server;
  const address = server?.address ?? typed;
  const engines =
    server === null
      ? []
      : [
          server.messages || server.chat ? "Claude Code" : null,
          server.responses || server.chat ? "Codex" : null,
        ].filter((e): e is string => e !== null);
  if (check.ok && server !== null && engines.length > 0) {
    const total = check.models.length + check.others.length;
    const count = total === 1 ? "1 model" : `${String(total)} models`;
    const runs =
      engines.length === 1
        ? `Chats on it run on ${String(engines[0])}.`
        : `Chats on it can run on ${engines.join(" or ")}.`;
    return {
      text: `${server.app ?? "A server"} answered at ${address} with ${count}. ${runs}`,
      ok: true,
    };
  }
  const text =
    check.error === "unreachable"
      ? `Nothing answered at ${address}. Start the app that serves your model, then Check again.`
      : check.error === "no_tools"
        ? `The server at ${address} answered, but it can't run tools, so an agent can't edit files or run commands on it.`
        : check.error === "no_models"
          ? check.others.length > 0
            ? `The server at ${address} answered, but none of its models can chat.`
            : `The server at ${address} answered, but it has no models loaded. Load one, then Check again.`
          : `The server at ${address} answered, but it has none of the chat APIs that Claude Code and Codex use, so chats can't run on it.`;
  return { text, ok: false };
}

/** "Claude Code" or "Codex", as the engine local chats run on. */
export function localEngineName(engine: string): string {
  return engine === "claude" ? "Claude Code" : "Codex";
}

/** The quiet note under the local models. */
export function localNote(engine: string): string {
  const other = engine === "claude" ? "codex" : "claude";
  return `Chats on a local model run on ${localEngineName(engine)}; to use ${localEngineName(other)}, change "Tools for local models from" in a model menu. No limits apply, so Usage shows token counts only.`;
}

/**
 * The account's own windows, shortest first: its 5 hour and weekly ones. The per-model
 * ones (B161) show only in the hover and in Usage.
 */
export function ownWindows(account: EngineAccount): AccountWindow[] {
  return account.limits
    .filter((window) => window.scope === null)
    .sort((a, b) => (a.minutes ?? Infinity) - (b.minutes ?? Infinity));
}
