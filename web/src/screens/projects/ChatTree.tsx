import { useState, type CSSProperties, type ReactNode } from "react";
import type { CallState, GroupEntry, Pixie, Session, TeamMember } from "../../api/types.ts";
import { useStore } from "../../store/context.ts";
import {
  chatTree,
  pendingFor,
  shownTitle,
  STARTED_SHORT,
  STARTED_TONES,
  startedState,
  startedSummary,
  type AgentNode,
} from "../../store/selectors.ts";
import { leaderColor } from "../../transcript/mentions.ts";
import { Icon } from "../../ui/Icon.tsx";
import { ActionSheet } from "../../ui/Sheet.tsx";
import { Sprite } from "../pixies/Sprite.tsx";
import { TeamFace } from "../pixies/TeamFace.tsx";
import { Fireflies } from "../../ui/Fireflies.tsx";
import { ChatLine } from "./ChatLine.tsx";
import { chatLineLabel } from "./chatWords.ts";

/** Whose work a tree row opens: a pixie (or a team's member), or a whole team. */
export type WorkOf = { pixie: string } | { team: string };

const STATE_WORDS: Record<CallState, string> = {
  running: "working",
  done: "done",
  failed: "failed",
  interrupted: "stopped",
};

// The Chats group starts folded with more chats than this.
const OPEN_UP_TO = 3;

// Whether each chat's Chats group is open, kept while the app runs.
const chatsOpen = new Map<string, boolean>();

interface Props {
  session: Session;
  // Each opens in the chat named, the row's chat or one it started.
  onOpenAgent: (sessionId: string, toolUseId: string) => void;
  onOpenWork: (sessionId: string, who: WorkOf) => void;
  onOpenChat: (sessionId: string) => void;
}

/** A pixie's or team's menu, for the chat it was called in. */
interface Acting {
  owner: Session;
  entry: GroupEntry;
}

/**
 * Under a chat's row, joined to it by tree lines (B46): the pixies and teams it called,
 * which stay once finished, its subagents while they run, each under the subagent that
 * started it, and the chats it started (B177.8.1), folding to a count of their states,
 * each with its own pixies, teams and working subagents under it (D234). Nothing shows
 * while the chat has none of them.
 */
export function ChatTree({ session, onOpenAgent, onOpenWork, onOpenChat }: Props) {
  const { state } = useStore();
  const [menu, setMenu] = useState<Acting | null>(null);
  const { pixies, subagents, chats } = chatTree(state, session.id);
  if (pixies.length === 0 && subagents.length === 0 && chats.length === 0) return null;

  const agentRows = (owner: string, nodes: AgentNode[]): ReactNode =>
    nodes.map(({ agent, children }) => (
      <li key={agent.id}>
        <Row
          label={[agent.name, agent.description, "working"].filter(Boolean).join(", ")}
          onOpen={() => {
            onOpenAgent(owner, agent.id);
          }}
        >
          <Fireflies size={9} />
          <span className="ctn">{agent.name}</span>
          {agent.description !== null && <span className="ctd">{agent.description}</span>}
        </Row>
        {children.length > 0 && <ul>{agentRows(owner, children)}</ul>}
      </li>
    ));

  const entryRows = (owner: Session, entries: GroupEntry[]) =>
    entries.map((entry) => (
      <EntryRow
        key={entry.team_id ?? entry.pixie_id}
        entry={entry}
        chat={owner.title}
        onOpen={(who) => {
          onOpenWork(owner.id, who);
        }}
        onActions={() => {
          setMenu({ owner, entry });
        }}
      />
    ));

  // What a started chat has working, one level down: a started chat starts none.
  const nested = (chat: Session): ReactNode => {
    const inner = chatTree(state, chat.id);
    if (inner.pixies.length === 0 && inner.subagents.length === 0) return null;
    return (
      <ul aria-label={`Working in ${chat.title}`}>
        {entryRows(chat, inner.pixies)}
        {agentRows(chat.id, inner.subagents)}
      </ul>
    );
  };

  return (
    <>
      <ul className="ctree" aria-label={`Working in ${session.title}`}>
        {pixies.length > 0 && (
          <li>
            <span className="ctg" id={`ct-px-${session.id}`}>
              Pixies
            </span>
            <ul role="group" aria-labelledby={`ct-px-${session.id}`}>
              {entryRows(session, pixies)}
            </ul>
          </li>
        )}
        {subagents.length > 0 && (
          <li>
            <span className="ctg" id={`ct-sa-${session.id}`}>
              Subagents
            </span>
            <ul role="group" aria-labelledby={`ct-sa-${session.id}`}>
              {agentRows(session.id, subagents)}
            </ul>
          </li>
        )}
        {chats.length > 0 && (
          <StartedChats parent={session.id} chats={chats} nested={nested} onOpenChat={onOpenChat} />
        )}
      </ul>
      {menu !== null && (
        <SendAway
          sessionId={menu.owner.id}
          entry={menu.entry}
          onClose={() => {
            setMenu(null);
          }}
        />
      )}
    </>
  );
}

interface StartedProps {
  parent: string;
  chats: Session[];
  // What each started chat has working, under its row.
  nested: (chat: Session) => ReactNode;
  onOpenChat: (sessionId: string) => void;
}

/** The Chats group: its header folds it to "Chats · 2 working, 5 done"; a row opens its chat. */
function StartedChats({ parent, chats, nested, onOpenChat }: StartedProps) {
  const { state, actions } = useStore();
  const [open, setOpen] = useState(() => chatsOpen.get(parent) ?? chats.length <= OPEN_UP_TO);
  const started = chats.map((chat) => ({
    chat,
    at: startedState(chat, pendingFor(state, chat.id)),
  }));
  const summary = startedSummary(started.map((s) => s.at));
  return (
    <li className="ctchats">
      <button
        className="ctg ctfold"
        id={`ct-ch-${parent}`}
        aria-expanded={open}
        aria-label={open ? "Chats" : `Chats, ${summary}`}
        onClick={() => {
          chatsOpen.set(parent, !open);
          setOpen(!open);
        }}
      >
        <Icon name="chev" className="cv" />
        {open ? "Chats" : `Chats · ${summary}`}
      </button>
      {open && (
        <ul role="group" aria-labelledby={`ct-ch-${parent}`}>
          {started.map(({ chat, at }) => (
            <li key={chat.id} className="ctchat">
              <Row
                label={`${chat.title}, ${STARTED_SHORT[at]}${chatLineLabel(state, chat)}`}
                onOpen={() => {
                  onOpenChat(chat.id);
                }}
                more={
                  at === "working" ? (
                    <button
                      className="rmore ctm"
                      aria-label={`Stop ${chat.title}`}
                      onClick={() => void actions.interrupt(chat.id)}
                    >
                      <Icon name="stop" />
                    </button>
                  ) : undefined
                }
              >
                <span className="ctic" aria-hidden="true">
                  <span className={`dot s-${STARTED_TONES[at]}`} />
                </span>
                <span className="rbody">
                  <span className="rhead">
                    <span className="ctn">{shownTitle(chat)}</span>
                    {at === "working" ? (
                      <Fireflies size={9} />
                    ) : (
                      <span className={at === "failed" ? "ctw bad" : "ctw"}>
                        {STARTED_SHORT[at]}
                      </span>
                    )}
                  </span>
                  <ChatLine session={chat} />
                </span>
              </Row>
              {nested(chat)}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

interface EntryProps {
  entry: GroupEntry;
  // The chat's title, which names the row's menu apart from the pixie list's.
  chat: string;
  onOpen: (who: WorkOf) => void;
  onActions: () => void;
}

/** A solo pixie, or a team in its leader's colour with its members under it. */
function EntryRow({ entry, chat, onOpen, onActions }: EntryProps) {
  const { state } = useStore();
  const name = entryName(entry, state.pixies, state.teams);
  const more = (
    <button
      className="rmore ctm"
      aria-label={`Actions for ${entry.kind === "team" ? "team " : ""}${name} in ${chat}`}
      onClick={onActions}
    >
      <Icon name="dots" />
    </button>
  );
  if (entry.kind === "pixie") {
    const pixie = state.pixies[String(entry.pixie_id)];
    return (
      <li>
        <Row
          label={`${name}, ${STATE_WORDS[entry.state]}`}
          onOpen={() => {
            onOpen({ pixie: String(entry.pixie_id) });
          }}
          more={more}
        >
          <PixieFace pixie={pixie} working={entry.state === "running"} />
          <span className="ctn">{name}</span>
          <CallMark state={entry.state} />
        </Row>
      </li>
    );
  }
  const team = state.teams[String(entry.team_id)];
  const color = team === undefined ? null : leaderColor(team, state.pixies);
  // The team's mark and name take its leader's colour (B45).
  const tint = color === null ? undefined : ({ "--px": color } as CSSProperties);
  const tinted = color === null ? "" : " pxtname";
  const handle = team === undefined ? "" : `, @${team.handle}`;
  return (
    <li>
      <Row
        label={`${name}${handle}, ${STATE_WORDS[entry.state]}`}
        onOpen={() => {
          onOpen({ team: String(entry.team_id) });
        }}
        more={more}
      >
        {entry.members.length > 0 ? (
          <TeamFace
            members={entry.members}
            pixies={state.pixies}
            className="ctic ctteam"
            size={10}
          />
        ) : (
          <span className={`ctic${tinted}`} style={tint} aria-hidden="true">
            <Icon name="user" />
          </span>
        )}
        <span className={`ctn${tinted}`} style={tint}>
          {name}
        </span>
        {team !== undefined && <span className="pxhandle">@{team.handle}</span>}
        <CallMark state={entry.state} />
      </Row>
      <ul>
        {entry.members.map((member) => (
          <MemberRow key={member.pixie_id} member={member} onOpen={onOpen} />
        ))}
      </ul>
    </li>
  );
}

function MemberRow({ member, onOpen }: { member: TeamMember; onOpen: (who: WorkOf) => void }) {
  const { state } = useStore();
  const pixie = state.pixies[member.pixie_id];
  const name = pixie?.name ?? "A pixie";
  const word = member.state === null ? "not called yet" : STATE_WORDS[member.state];
  return (
    <li>
      <Row
        label={`${name}${member.leader ? ", leader" : ""}, ${word}`}
        onOpen={() => {
          onOpen({ pixie: member.pixie_id });
        }}
      >
        <PixieFace pixie={pixie} working={member.state === "running"} />
        <span className="ctn">{name}</span>
        {member.leader && <span className="pxlead">Leader</span>}
        {member.state === null ? (
          <span className="ctw">{word}</span>
        ) : (
          <CallMark state={member.state} />
        )}
      </Row>
    </li>
  );
}

interface RowProps {
  label: string;
  onOpen: () => void;
  more?: ReactNode;
  children: ReactNode;
}

function Row({ label, onOpen, more, children }: RowProps) {
  return (
    <div className="ctr">
      <button className="ctb" aria-label={label} onClick={onOpen}>
        {children}
      </button>
      {more}
    </div>
  );
}

/** A pixie's sprite, hopping while its call runs; the row's fireflies say so too. */
function PixieFace({ pixie, working }: { pixie: Pixie | undefined; working: boolean }) {
  return (
    <span className="ctic" aria-hidden="true">
      {pixie !== undefined && (
        <Sprite
          mascot={pixie.mascot}
          color={pixie.color}
          size={18}
          working={working}
          phaseKey={pixie.id}
        />
      )}
    </span>
  );
}

/** A call's state: fireflies while it runs, else its word. */
function CallMark({ state }: { state: CallState }) {
  return state === "running" ? (
    <Fireflies size={9} />
  ) : (
    <span className={state === "failed" ? "ctw bad" : "ctw"}>{STATE_WORDS[state]}</span>
  );
}

function entryName(
  entry: GroupEntry,
  pixies: Record<string, Pixie>,
  teams: Record<string, { name: string }>,
): string {
  return entry.kind === "team"
    ? (teams[String(entry.team_id)]?.name ?? "A team")
    : (pixies[String(entry.pixie_id)]?.name ?? "A pixie");
}

interface SendAwayProps {
  sessionId: string;
  entry: GroupEntry;
  onClose: () => void;
}

/** A pixie's or team's menu in a chat's tree: Send away (B46). */
function SendAway({ sessionId, entry, onClose }: SendAwayProps) {
  const { state, actions } = useStore();
  const name = entryName(entry, state.pixies, state.teams);
  const send = async () => {
    const body =
      entry.kind === "team"
        ? { team_id: String(entry.team_id) }
        : { pixie_id: String(entry.pixie_id) };
    if (await actions.sendAway(sessionId, body)) onClose();
  };
  return (
    <ActionSheet label={name} title={name} onClose={onClose}>
      <button className="asi" role="menuitem" onClick={() => void send()}>
        <span>
          Send away
          <small>
            {entry.kind === "team"
              ? "With its pixies; the next call starts fresh"
              : "The next call starts fresh"}
          </small>
        </span>
      </button>
    </ActionSheet>
  );
}
