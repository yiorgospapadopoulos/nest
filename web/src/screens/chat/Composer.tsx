import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import type {
  Attachment,
  CreateSessionBody,
  Effort,
  MemoryScope,
  PermissionMode,
  Session,
} from "../../api/types.ts";
import {
  choosingModel,
  CLAUDE,
  modelLabel,
  supportsAuto,
  thinkingLevels,
  type NewChatChoices,
} from "../../store/catalog.ts";
import { useStore } from "../../store/context.ts";
import {
  catalogFor,
  chatModel,
  memberCall,
  memoryFile,
  newChatDefaults,
  signInHint,
  supportsFeature,
} from "../../store/selectors.ts";
import { draftKey, NO_DRAFT } from "../../store/state.ts";
import { Icon } from "../../ui/Icon.tsx";
import { ActionSheet } from "../../ui/Sheet.tsx";
import { AutopilotButton } from "./Autopilot.tsx";
import { useAutopilot, type AutopilotControl } from "./useAutopilot.ts";
import { sandboxByDefault, useSandbox } from "./useSandbox.ts";
import { ComputerStrip } from "./Computer.tsx";
import { ConnectorsSheet, ResumeSheet, type ChatNav } from "./CommandSheets.tsx";
import { ContextMeter } from "./ContextMeter.tsx";
import { prepareImage } from "./images.ts";
import { localCommand, namedModel, type LocalCommand } from "./localCommands.ts";
import { LocalAttachSheet, LocalFailureCard, WeakToolsBar } from "./LocalCards.tsx";
import { localModelOf, weakWarning } from "../../store/local.ts";
import { ModelSheet } from "./ModelSheet.tsx";
import {
  effortLabel,
  effortOptions,
  PERMISSIONS,
  PICKER_TITLES,
  SANDBOX_TITLE,
  shortChoiceLabel,
} from "./options.ts";
import { Pending } from "./Pending.tsx";
import { PickerSheet } from "./PickerSheet.tsx";
import { Suggestions, type Suggestion } from "./Suggestions.tsx";
import { dropThumbnail, keepThumbnail, useThumbnail } from "./thumbnails.ts";
import { useSuggestions } from "./useSuggestions.ts";
import { Confirm } from "../pixies/Confirm.tsx";
import { withSpoken } from "./voice/spoken.ts";
import { returnAddsLine } from "./returnKey.ts";
import { dictateTitle, spokenAt, useDictation } from "./voice/useDictation.ts";

const BUSY = new Set<Session["state"]>(["starting", "running", "waiting"]);
const BYPASS: PermissionMode = "bypassPermissions";

// The model, thinking and mode a chat runs, or a new chat will.
interface Choices {
  provider: string;
  model: string | null;
  effort: Effort | null;
  permission: PermissionMode;
}

type Picker = "model" | "effort" | "permission";

/**
 * What text starting with `!` or `#` is (B59), as in Claude Code: a shell command, a
 * memory, or (null) a message. `## ...` stays a Markdown heading.
 */
function modeOf(text: string, shell: boolean, memory: boolean): "bash" | "memory" | null {
  if (shell && text.startsWith("!")) return "bash";
  if (memory && text.startsWith("#") && !text.startsWith("##")) return "memory";
  return null;
}

// With `issue`, the GitHub issue is the first message, so it may go without text (B101).
export type NewChatPlace = Pick<CreateSessionBody, "mode" | "base" | "branch" | "issue">;

type Props =
  | {
      session: Session;
      // Where `/resume` opens a chat (B59).
      nav: ChatNav;
      // Where the chat works, next to the mic (B102).
      place?: ReactNode;
      repo?: undefined;
      onCreated?: undefined;
      workIn?: undefined;
      placeholder?: undefined;
      pixie?: undefined;
      chat?: undefined;
      autopilot?: undefined;
    }
  | {
      session?: undefined;
      nav: ChatNav;
      repo: string;
      onCreated: (session: Session) => void;
      // The choice of where the new chat works, next to the mic, and what it chose (B55).
      place?: ReactNode;
      workIn?: NewChatPlace;
      placeholder?: string;
      pixie?: undefined;
      chat?: undefined;
      // Kept by the new chat's screen, as where the chat works follows it.
      autopilot: AutopilotControl;
    }
  // A pixie's chat, if it has one yet: messages go through the pixie, which starts a new run
  // when needed. Its settings live on its page, so the selectors and suggestions stay out (D072).
  | {
      pixie: string;
      chat: Session | undefined;
      nav?: undefined;
      session?: undefined;
      repo?: undefined;
      onCreated?: undefined;
      place?: undefined;
      workIn?: undefined;
      placeholder?: undefined;
      autopilot?: undefined;
    };

/**
 * The message field with attachments and the quiet model, thinking and permission
 * selectors. In a new chat the first message creates the session with those choices.
 * While a turn runs, a message goes into it (B59) and waits above the composer until Claude
 * reads it at its next step, or for the turn to end when it cannot go in. Claude Code's
 * interactive commands (`/model`, `/permissions`, `/mcp`, `/resume`) open Nest's own
 * pickers and sheets instead of being sent (B59).
 */
export function Composer({
  session,
  nav,
  repo,
  onCreated,
  place,
  workIn,
  placeholder,
  pixie,
  chat,
  autopilot,
}: Props) {
  const { state, actions } = useStore();
  // The message lives in the store, per chat, so it waits there while another chat is open.
  const key = draftKey(
    pixie !== undefined ? { pixie } : session === undefined ? { repo } : { session: session.id },
  );
  // The chat that runs: an open chat, or the pixie's.
  const live = session ?? chat;
  const ownAutopilot = useAutopilot(live);
  const pilot = autopilot ?? ownAutopilot;
  const { text, files } = state.drafts[key] ?? NO_DRAFT;
  // Why the Mac refused the last message, until the text changes (B46).
  const [refused, setRefused] = useState<string | null>(null);
  const setText = (next: string) => {
    setRefused(null);
    actions.setDraftText(key, next);
  };
  const [uploads, setUploads] = useState(0);
  const [sending, setSending] = useState(false);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [sheet, setSheet] = useState<
    { kind: "mcp" } | { kind: "resume"; query: string } | { kind: "memory" } | null
  >(null);
  // Set when the last send was refused because Claude Code has the chat open.
  const [elsewhere, setElsewhere] = useState(false);
  // A local chat's + offers files and says what the model cannot take (B116).
  const [attachMenu, setAttachMenu] = useState(false);
  // A new chat's choices once the user changed one; until then the agent defaults (B102).
  const [draft, setDraft] = useState<NewChatChoices | null>(null);
  // A new chat's own sandbox choice; null: as the agent defaults say (B177.2).
  const [draftSandbox, setDraftSandbox] = useState<boolean | null>(null);
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  // The mic (B154): what was said goes into the draft as it is now.
  const spokenCaret = useRef<number | null>(null);
  const dictation = useDictation((spoken) => {
    const current = field.current?.value ?? text;
    const next = withSpoken(current, spokenAt(field.current, current), spoken);
    spokenCaret.current = next.caret;
    setText(next.text);
    setCaret(next.caret);
  }, key);
  // After the words, while the field has the keyboard; without it, the iPhone's keyboard
  // stays down.
  useLayoutEffect(() => {
    const at = spokenCaret.current;
    const el = field.current;
    spokenCaret.current = null;
    if (at !== null && el !== null && document.activeElement === el) el.setSelectionRange(at, at);
  }, [text]);
  const fileInput = useRef<HTMLInputElement>(null);
  // Where the caret goes once a completion is in the field.
  const caretAfter = useRef<number | null>(null);
  const project = session?.repo ?? repo ?? "";
  const suggest = useSuggestions({
    text,
    caret,
    focused,
    sessionId: live?.id,
    repo: project,
    filesOnly: pixie !== undefined,
  });

  useLayoutEffect(() => {
    const at = caretAfter.current;
    const el = field.current;
    if (at === null || el === null) return;
    caretAfter.current = null;
    el.focus();
    el.setSelectionRange(at, at);
  }, [text]);

  // The engines' models and the agent defaults, loaded once.
  const unknownChoices = state.modelLists[CLAUDE] === undefined || state.agentDefaults === null;
  useEffect(() => {
    if (unknownChoices) void actions.loadChoices();
  }, [unknownChoices, actions]);

  const busy = live !== undefined && BUSY.has(live.state);
  const closed = session?.state === "closed";
  // Null for a new chat until the agent defaults are known.
  const choices: Choices | null =
    session === undefined
      ? (draft ?? newChatDefaults(state))
      : {
          provider: session.provider,
          model: chatModel(state, session),
          effort: session.effort,
          permission: session.permission_mode,
        };
  const catalog = catalogFor(state, choices?.provider);
  const levels = thinkingLevels(catalog, choices?.model ?? null);
  // The local model the chat runs, its server's failure and its weak-at-tools bar (B116).
  const localModel = localModelOf(state.local, choices?.model ?? null);
  const failure = session === undefined ? undefined : state.local.failures[session.id];
  const weak = pixie === undefined ? weakWarning(state.local, choices?.model ?? null) : null;
  // A project chat calls a team's pixie only with its team (B46).
  const member = pixie === undefined ? memberCall(state, text) : null;
  const canSend =
    (text.trim() !== "" || workIn?.issue !== undefined) &&
    !sending &&
    uploads === 0 &&
    !closed &&
    member === null;
  // A new chat's engine that said it is not signed in (B91).
  const hint =
    session === undefined && choices !== null ? signInHint(state, choices.provider) : null;
  // A pixie's messages carry text only.
  const takesFiles = pixie === undefined && !closed;
  const context = session?.context ?? null;
  // A pixie's chats, and chats a pixie started, run no shell commands.
  const shellChat =
    session !== undefined && session.pixie_id == null && session.started_by_pixie === null
      ? session
      : undefined;
  const mode = modeOf(text, shellChat !== undefined, live !== undefined);
  const runs = shellChat === undefined ? [] : (state.bash[shellChat.id] ?? []);

  /** Sends to the open chat; while a turn runs it goes into that turn. */
  const deliver = async (id: string, prompt: string, ids: string[]) => {
    const result = await actions.send(id, prompt, ids);
    setElsewhere(result === "elsewhere");
    setRefused(typeof result === "object" ? result.refused : null);
    return result === "sent";
  };

  const runLocal = (command: LocalCommand) => {
    switch (command.name) {
      case "model": {
        const model = command.arg === "" ? null : namedModel(catalog.models, command.arg);
        if (model === null) setPicker("model");
        else pickModel(model, choices?.provider ?? CLAUDE);
        break;
      }
      case "permissions":
        if (!pilot.on) setPicker("permission");
        break;
      case "mcp":
        setSheet({ kind: "mcp" });
        break;
      case "resume":
        setSheet({ kind: "resume", query: command.arg });
        break;
    }
  };

  /** Runs `typed` as one of Nest's own commands instead of sending it; false for others. */
  const ranLocally = (typed: string) => {
    const command = nav === undefined ? null : localCommand(typed);
    if (command === null) return false;
    setText("");
    runLocal(command);
    return true;
  };

  const choose = ({ result }: Suggestion) => {
    // Like Claude Code, choosing one of these runs it.
    if (ranLocally(result.text)) return;
    caretAfter.current = result.caret;
    setText(result.text);
    setCaret(result.caret);
  };

  /** Saves the `#` memory being typed; the composer clears once it is saved. */
  const remember = async (chatId: string, scope: MemoryScope) => {
    setSheet(null);
    const typed = text;
    const saved = await actions.remember(chatId, typed.slice(1).trim(), scope);
    if (saved !== null) actions.draftSent(key, typed, []);
  };

  const send = async () => {
    if (!canSend || ranLocally(text)) return;
    if (mode === "bash" && shellChat !== undefined) {
      const command = text.slice(1).trim();
      if (command === "") return;
      actions.draftSent(key, text, []);
      void actions.runShell(shellChat.id, command);
      return;
    }
    if (mode === "memory") {
      if (text.slice(1).trim() === "") return;
      // A pixie's chat has one memory to save to, the pixie's own, on every engine (B112).
      if (live?.pixie_id != null) void remember(live.id, "user");
      else setSheet({ kind: "memory" });
      return;
    }
    setSending(true);
    // As typed now: anything added while it sends stays in the draft.
    const typed = text;
    const prompt = text.trim();
    const ids = files.map((f) => f.id);
    if (pixie !== undefined) {
      const sent = (await actions.sendToPixie(pixie, prompt)) !== null;
      setSending(false);
      if (sent) actions.draftSent(key, typed, ids);
      return;
    }
    if (session === undefined) {
      const created = await actions.create({
        repo,
        prompt,
        attachment_ids: ids,
        // The concrete choices shown; before the defaults load, the Mac's own (B102).
        ...(choices === null
          ? {}
          : {
              provider: choices.provider,
              ...(choices.model === null ? {} : { model: choices.model }),
              ...(choices.effort === null ? {} : { effort: choices.effort }),
              permission_mode: choices.permission,
            }),
        ...(draftSandbox === null ? {} : { sandbox: draftSandbox }),
        ...pilot.create,
        ...workIn,
      });
      setSending(false);
      if (created === null) return;
      // Anything typed while it was created goes on in the new chat.
      actions.draftSent(key, typed, ids, draftKey({ session: created.id }));
      onCreated(created);
      return;
    }
    // What `!` commands printed goes first, as Claude Code sends it; a slash command goes
    // as typed, and they wait for a message.
    const done = prompt.startsWith("/") ? [] : runs.filter((r) => r.result ?? r.error);
    const contexts = done.flatMap((r) => (r.result === null ? [] : [r.result.context]));
    const full = contexts.length === 0 ? prompt : `${contexts.join("\n")}\n\n${prompt}`;
    const ok = await deliver(session.id, full, ids);
    setSending(false);
    // By key: the user may have moved on to another chat meanwhile.
    if (ok) {
      actions.draftSent(key, typed, ids);
      ids.forEach(dropThumbnail);
      if (done.length > 0)
        actions.bashSent(
          session.id,
          done.map((r) => r.id),
        );
    }
  };

  /** Uploads chosen, pasted or dropped files; images get ready first (HEIC, size). */
  const addFiles = async (chosen: File[]) => {
    setUploads((n) => n + chosen.length);
    await Promise.all(
      chosen.map(async (file) => {
        const ready = await prepareImage(file);
        const uploaded = await actions.attachToDraft(key, ready);
        if (uploaded !== null) keepThumbnail(uploaded.id, ready);
        setUploads((n) => n - 1);
      }),
    );
  };

  const attach = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = Array.from(event.target.files ?? []);
    event.target.value = "";
    await addFiles(chosen);
  };

  const dragOver = (event: DragEvent<HTMLDivElement>) => {
    if (takesFiles && event.dataTransfer.types.includes("Files")) event.preventDefault();
  };

  const drop = (event: DragEvent<HTMLDivElement>) => {
    if (!takesFiles) return;
    event.preventDefault();
    void addFiles(Array.from(event.dataTransfer.files));
  };

  /** A model from `provider`'s section: a new chat's engine, thinking and mode follow it. */
  const pickModel = (model: string, provider: string) => {
    if (session !== undefined) {
      void actions.update(session.id, { model });
      return;
    }
    const defaults = state.agentDefaults;
    if (choices === null || defaults === null) return;
    setDraft(choosingModel(choices, model, provider, catalogFor(state, provider), defaults));
  };

  // New thinking and modes apply from an open chat's next message.
  const pickEffort = (current: Choices, effort: Effort) => {
    if (session !== undefined) void actions.update(session.id, { effort });
    else setDraft({ ...current, effort });
  };

  const pickPermission = (current: Choices, permission: PermissionMode) => {
    if (session !== undefined) void actions.update(session.id, { permission_mode: permission });
    else setDraft({ ...current, permission });
  };

  const chatSandbox = useSandbox(session);
  const sandbox =
    session !== undefined
      ? chatSandbox
      : pixie === undefined &&
          choices !== null &&
          supportsFeature(state, "sandbox", choices.provider)
        ? {
            on: draftSandbox ?? sandboxByDefault(state.agentDefaults?.sandbox, pilot.on),
            pick: setDraftSandbox,
          }
        : null;

  // Auto only for the models that take it.
  const permissions = PERMISSIONS.filter(
    (option) => option.value !== "auto" || supportsAuto(catalog, choices?.model ?? null),
  );

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter picks a suggestion, and sends unless Return adds a line here.
    const enter = event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing;
    // Undefined while nothing is being completed.
    const active = suggest.items[suggest.active];
    if (active !== undefined && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      suggest.move(event.key === "ArrowDown" ? 1 : -1);
    } else if (active !== undefined && (enter || event.key === "Tab")) {
      event.preventDefault();
      choose(active);
    } else if (enter && !returnAddsLine()) {
      event.preventDefault();
      void send();
    }
  };

  /** Plain grey text that opens its menu, as the Mac's QuietMenu. */
  const selector = (kind: Picker, label: string, unavailable = false) => {
    return (
      <button
        className={kind === "permission" && pilot.on ? "qt ap" : "qt"}
        aria-haspopup="dialog"
        aria-expanded={picker === kind}
        // "Thinking: not available" names its menu already (B116).
        aria-label={
          label.startsWith(`${PICKER_TITLES[kind]}:`) ? label : `${PICKER_TITLES[kind]}: ${label}`
        }
        disabled={closed || unavailable}
        onClick={() => {
          setPicker(kind);
        }}
      >
        {/* The narrow desktop pane's label (B117); the phone never shows it. */}
        <span
          className="qtl"
          data-short={
            shortChoiceLabel(kind, label) === label ? undefined : shortChoiceLabel(kind, label)
          }
        >
          {label}
        </span>
      </button>
    );
  };

  return (
    <>
      {live !== undefined && <Pending session={live} draft={key} />}
      {failure !== undefined && (
        <LocalFailureCard
          failure={failure}
          canRetry={canSend}
          starting={
            failure.code === "local_server_down" &&
            failure.start !== null &&
            state.local.starting.includes(failure.start)
          }
          onRetry={() => void send()}
          onStart={(app) => void actions.startLocalServer(app)}
          onChangeModel={() => {
            setPicker("model");
          }}
        />
      )}
      {weak !== null && (
        <WeakToolsBar
          model={weak}
          onChangeModel={() => {
            setPicker("model");
          }}
          onDismiss={() => {
            actions.dismissWeak(weak.id);
          }}
        />
      )}
      {/* In the column just above the composer, like the background bar. */}
      {suggest.items.length > 0 && (
        <Suggestions
          label={suggest.label}
          items={suggest.items}
          active={suggest.active}
          onPick={choose}
        />
      )}
      <div className={mode === null ? "comp" : `comp ${mode}`} onDragOver={dragOver} onDrop={drop}>
        {mode === "bash" && (
          <p className="cmode">
            <b>Bash mode</b> Runs in the chat&apos;s folder
          </p>
        )}
        {mode === "memory" && (
          <p className="cmode">
            <b>Memory</b> Saved to {memoryFile(state, live?.provider)}, not sent
          </p>
        )}
        {/* Always there, as VoiceOver often misses a live region inserted with its text. */}
        <div aria-live="polite">
          {elsewhere && (
            <p className="cnote">
              This chat is open in Claude Code right now. Close it there first.
            </p>
          )}
          {(member ?? refused) !== null && <p className="cnote">{member ?? refused}</p>}
        </div>
        {files.length > 0 && (
          <ul className="atts" aria-label="Attachments">
            {files.map((file) => (
              <AttachmentChip
                key={file.id}
                file={file}
                onRemove={() => {
                  actions.removeDraftFile(key, file.id);
                  dropThumbnail(file.id);
                }}
              />
            ))}
          </ul>
        )}
        {hint !== null && <p className="cnote sign">{hint}</p>}
        {live !== undefined && <ComputerStrip session={live} />}
        {/* An oval field with the round send inside it, as the Mac's pane composer (B102). */}
        <div className="cfield">
          <label className="sr" htmlFor="composer">
            Message
          </label>
          <textarea
            id="composer"
            ref={field}
            rows={1}
            placeholder={
              closed
                ? "This chat is closed"
                : uploads > 0
                  ? "Uploading..."
                  : (placeholder ?? "Message")
            }
            value={text}
            disabled={closed}
            onChange={(event) => {
              setText(event.target.value);
              setCaret(event.target.selectionStart);
            }}
            onSelect={(event) => {
              setCaret(event.currentTarget.selectionStart);
            }}
            onFocus={() => {
              setFocused(true);
            }}
            onBlur={() => {
              setFocused(false);
            }}
            onKeyDown={onKeyDown}
            onPaste={(event) => {
              const pasted = pastedFiles(event.clipboardData);
              if (!takesFiles || pasted.length === 0) return;
              event.preventDefault();
              void addFiles(pasted);
            }}
          />
          {busy && text.trim() === "" ? (
            <button
              className="send stop"
              aria-label="Interrupt"
              onClick={() => void actions.interrupt(live.id)}
            >
              <Icon name="stop" />
            </button>
          ) : (
            <button
              className="send"
              aria-label="Send"
              disabled={!canSend}
              onClick={() => void send()}
            >
              <Icon name="send" />
            </button>
          )}
        </div>
        {/* +, the mic, Autopilot, where it works; then model, thinking, mode. */}
        <div className="crow">
          {pixie === undefined && (
            <>
              <input
                ref={fileInput}
                type="file"
                multiple
                hidden
                aria-label="Attach files"
                onChange={(event) => void attach(event)}
              />
              <button
                className="qb"
                aria-label="Attach"
                aria-haspopup={localModel === null ? undefined : "dialog"}
                disabled={closed}
                onClick={() => {
                  if (localModel === null) fileInput.current?.click();
                  else setAttachMenu(true);
                }}
              >
                <Icon name="plus" />
              </button>
            </>
          )}
          {dictation.available ? (
            <button
              className={dictation.phase === "idle" ? "qb" : `qb dict ${dictation.phase}`}
              aria-label="Dictate"
              aria-pressed={dictation.phase === "starting" || dictation.phase === "recording"}
              aria-busy={dictation.phase === "working"}
              title={dictateTitle(dictation)}
              disabled={closed || dictation.phase === "working"}
              // Keeps the keyboard in the field, so the words go where the caret is.
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onClick={dictation.toggle}
            >
              <Icon name={dictation.phase === "recording" ? "stop" : "mic"} />
            </button>
          ) : (
            <button
              className="qb kbmic"
              aria-label="Dictate"
              title="Use the keyboard's microphone to dictate"
              disabled={closed}
              onClick={() => field.current?.focus()}
            >
              <Icon name="mic" />
            </button>
          )}
          {dictation.setup !== null && (
            <Confirm
              title={dictation.setup.title}
              about={dictation.setup.about}
              action={dictation.setup.action}
              neutral
              onConfirm={dictation.confirmSetup}
              onClose={dictation.closeSetup}
            />
          )}
          {(pixie === undefined || live !== undefined) && (
            <AutopilotButton control={pilot} disabled={closed} />
          )}
          {place}
          <span className="flex" />
          {pixie === undefined && choices !== null && (
            <>
              {selector("model", modelLabel(catalog, choices.model))}
              {levels.length === 0
                ? // The phone's row is too narrow for the Mac's "Thinking: not available".
                  selector("effort", "No thinking", true)
                : selector(
                    "effort",
                    choices.effort === null ? "Thinking" : effortLabel(choices.effort),
                  )}
              {selector(
                "permission",
                PERMISSIONS.find((o) => o.value === (pilot.on ? BYPASS : choices.permission))
                  ?.label ?? choices.permission,
                pilot.on,
              )}
            </>
          )}
          {session !== undefined && context !== null && (
            <ContextMeter
              session={session}
              context={context}
              disabled={closed}
              onCompact={() => void deliver(session.id, "/compact", [])}
            />
          )}
        </div>
        {attachMenu && localModel !== null && (
          <LocalAttachSheet
            model={localModel}
            onAttach={() => fileInput.current?.click()}
            onClose={() => {
              setAttachMenu(false);
            }}
          />
        )}
        {sheet?.kind === "memory" && live !== undefined && (
          <ActionSheet
            label="Save to memory"
            onClose={() => {
              setSheet(null);
            }}
          >
            <button
              className="asi"
              role="menuitem"
              onClick={() => void remember(live.id, "project")}
            >
              Project memory
              <small>{memoryFile(state, live.provider)} in this project</small>
            </button>
            <button className="asi" role="menuitem" onClick={() => void remember(live.id, "user")}>
              User memory
              <small>Your {memoryFile(state, live.provider)}, for all projects</small>
            </button>
          </ActionSheet>
        )}
        {sheet?.kind === "mcp" && (
          <ConnectorsSheet
            onClose={() => {
              setSheet(null);
            }}
          />
        )}
        {sheet?.kind === "resume" && nav !== undefined && (
          <ResumeSheet
            repo={project}
            current={session?.id}
            query={sheet.query}
            nav={nav}
            onClose={() => {
              setSheet(null);
            }}
          />
        )}
        {picker === "model" && choices !== null && (
          <ModelSheet
            provider={choices.provider}
            model={choices.model}
            isDraft={session === undefined}
            onPick={pickModel}
            onClose={() => {
              setPicker(null);
            }}
          />
        )}
        {picker === "effort" && choices !== null && (
          <PickerSheet
            title={PICKER_TITLES.effort}
            options={effortOptions(levels)}
            value={choices.effort}
            onPick={(value) => {
              pickEffort(choices, value as Effort);
            }}
            onClose={() => {
              setPicker(null);
            }}
          />
        )}
        {picker === "permission" && choices !== null && (
          <PickerSheet
            title={PICKER_TITLES.permission}
            options={permissions}
            value={choices.permission}
            onPick={(value) => {
              pickPermission(choices, value as PermissionMode);
            }}
            toggle={
              sandbox === null
                ? null
                : {
                    label: SANDBOX_TITLE,
                    hint:
                      session === undefined
                        ? "Commands run in the engine's own sandbox"
                        : "From your next message",
                    on: sandbox.on,
                    onChange: sandbox.pick,
                  }
            }
            onClose={() => {
              setPicker(null);
            }}
          />
        )}
      </div>
    </>
  );
}

/**
 * The files on the clipboard. Safari on iPhone may list a pasted image among the items
 * only, so those are read when the file list is empty.
 */
function pastedFiles(data: DataTransfer): File[] {
  const files = Array.from(data.files);
  if (files.length > 0) return files;
  return Array.from(data.items).flatMap((item) => {
    const file = item.kind === "file" ? item.getAsFile() : null;
    return file === null ? [] : [file];
  });
}

/** An attached file: an image by its thumbnail, others by an icon, with its name. */
function AttachmentChip({ file, onRemove }: { file: Attachment; onRemove: () => void }) {
  const thumbnail = useThumbnail(file.id);
  return (
    <li className={thumbnail === null ? "chip" : "chip thumb"}>
      {thumbnail === null ? <Icon name="file" /> : <img src={thumbnail} alt={file.filename} />}
      <span>{file.filename}</span>
      <button aria-label={`Remove ${file.filename}`} onClick={onRemove}>
        <Icon name="x" />
      </button>
    </li>
  );
}
