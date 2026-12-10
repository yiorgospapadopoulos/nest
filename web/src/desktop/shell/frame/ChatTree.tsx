import { useState, type CSSProperties, type ReactNode } from "react";
import type { CallState, GroupEntry, Pixie, Session } from "../../../api/types.ts";
import { useStopTask } from "../../../screens/chat/useStopTask.ts";
import { useStore } from "../../../store/context.ts";
import { repoNamed } from "../../../store/general.ts";
import {
  chatTree,
  pendingFor,
  shownTitle,
  STARTED_SHORT,
  STARTED_TONES,
  startedState,
  startedSummary,
  type AgentNode,
} from "../../../store/selectors.ts";
import { leaderColor } from "../../../transcript/mentions.ts";
import { Fireflies } from "../../../ui/Fireflies.tsx";
import { Icon } from "../../../ui/Icon.tsx";
import { useBranchMap, type LoadedMap } from "../../chat/branchMaps.ts";
import type { RowState } from "../../layout/workspace.ts";
import { Sprite, TeamFace } from "../../pixies/Sprite.tsx";
import { Menu } from "../../ui/Menu.tsx";
import { useShell } from "../context.ts";
import { ChatLine } from "./ChatLine.tsx";
import { chatLineWords } from "./chatWords.ts";
import { useRowOpen } from "./foldRows.ts";

/** Whose work a tree row opens: a pixie (or a team's member), or a whole team. */
export type WorkOf = { pixie: string } | { team: string };

const WORDS: Record<CallState, string> = {
  running: "working",
  done: "done",
  failed: "failed",
  interrupted: "stopped",
};

// One level of the tree's lines, in px (TreeGuides.step).
const STEP = 12;

// The Chats group starts folded with more chats than this.
const OPEN_UP_TO = 3;

interface Node {
  key: string;
  group: boolean;
  content: ReactNode;
  label: string;
  help?: string;
  open?: () => void;
  // A group that folds: whether it is open, and its toggle.
  fold?: { open: boolean; toggle: () => void };
  actions?: ReactNode;
  // A started chat's second line, as its row in the list has it.
  line?: ReactNode;
  // A started chat's row lights up as a chat row does while its pane is open (D234).
  shown?: RowState;
  children: Node[];
}

interface Line {
  node: Node;
  depth: number;
  // For each level above, whether its line goes on past this row.
  guides: boolean[];
  last: boolean;
}

function flatten(nodes: Node[], depth = 0, guides: boolean[] = []): Line[] {
  return nodes.flatMap((node, index) => {
    const last = index === nodes.length - 1;
    return [
      { node, depth, guides, last },
      ...flatten(node.children, depth + 1, [...guides, !last]),
    ];
  });
}

interface Props {
  session: Session;
  // The shown project's branch map, for the colours of its chats' branches.
  map: LoadedMap | null;
  // Each opens in the chat named, the row's chat or one it started.
  onOpenAgent: (sessionId: string, toolUseId: string) => void;
  onOpenWork: (sessionId: string, who: WorkOf) => void;
  onOpenChat: (sessionId: string) => void;
}

const LIVE = new Set<Session["state"]>(["starting", "running", "waiting"]);

/**
 * The tree under a chat in the sidebar, as the Mac's ChatTreeView (B46): "Pixies" with the
 * pixies and teams the chat called, then "Subagents" with those still working, then
 * "Chats" with the chats it started (B177.8.1), folding to a count of their states; all
 * joined by tree lines. Under each started chat, its own pixies, teams and working
 * subagents (D234). A row opens its work or chat; on hover a pixie's or team's "…" has
 * Send away, and a working subagent or chat has Stop.
 */
export function ChatTree({ session, map, onOpenAgent, onOpenWork, onOpenChat }: Props) {
  const { state, actions } = useStore();
  const shell = useShell();
  const { pixies, subagents, chats } = chatTree(state, session.id);
  const [chatsOpen, toggleChats] = useRowOpen(`started-${session.id}`, chats.length <= OPEN_UP_TO);
  if (pixies.length === 0 && subagents.length === 0 && chats.length === 0) return null;

  const sendAway = (owner: string, entry: GroupEntry, name: string) => (
    <Menu
      label={`Actions for ${name}`}
      align="end"
      items={[
        {
          title: "Send away",
          icon: "sendAway",
          detail:
            entry.kind === "team"
              ? "With its pixies; the next call starts fresh"
              : "The next call starts fresh",
          onSelect: () => {
            void actions.sendAway(
              owner,
              entry.kind === "team"
                ? { team_id: String(entry.team_id) }
                : { pixie_id: String(entry.pixie_id) },
            );
          },
        },
      ]}
    >
      {(trigger) => (
        <button {...trigger} className="fr-more" aria-label={`Actions for ${name}`}>
          <Icon name="dots" />
        </button>
      )}
    </Menu>
  );

  const agentNodes = (owner: Session, nodes: AgentNode[]): Node[] =>
    nodes.map(({ agent, children }) => {
      const detail = agent.activity ?? agent.description;
      return {
        key: agent.id,
        group: false,
        label: `Subagent ${agent.name}, working`,
        help: `${agent.name}: ${agent.description ?? "working"}. Click to read its transcript.`,
        open: () => {
          onOpenAgent(owner.id, agent.id);
        },
        actions: LIVE.has(owner.state) ? (
          <SubagentStop sessionId={owner.id} agentId={agent.id} name={agent.name} />
        ) : undefined,
        content: (
          <>
            <span className="fr-tic">
              <Fireflies size={9} />
            </span>
            <span className="fr-tname">{agent.name}</span>
            {detail !== null && <span className="fr-tdetail">{detail}</span>}
          </>
        ),
        children: agentNodes(owner, children),
      };
    });

  const entryNode = (owner: string, entry: GroupEntry): Node => {
    if (entry.kind === "pixie") {
      const pixie = state.pixies[String(entry.pixie_id)];
      const name = pixie?.name ?? "A pixie";
      return {
        key: `${owner}-pixie-${String(entry.pixie_id)}`,
        group: false,
        label: `Pixie ${name}, ${WORDS[entry.state]}`,
        help: `Open ${name}'s work in this chat`,
        open: () => {
          onOpenWork(owner, { pixie: String(entry.pixie_id) });
        },
        actions: sendAway(owner, entry, name),
        content: (
          <>
            <Face pixie={pixie} working={entry.state === "running"} size={12} />
            <span
              className="fr-tname"
              style={pixie === undefined ? undefined : { color: pixie.color }}
            >
              {name}
            </span>
            <span className="grow" />
            <StateMark state={entry.state} />
          </>
        ),
        children: [],
      };
    }
    const team = state.teams[String(entry.team_id)];
    const name = team?.name ?? "A team";
    const color = team === undefined ? null : leaderColor(team, state.pixies);
    const tint: CSSProperties | undefined = color === null ? undefined : { color };
    return {
      key: `${owner}-team-${String(entry.team_id)}`,
      group: false,
      label: `Team ${name}${team === undefined ? "" : `, @${team.handle}`}, ${WORDS[entry.state]}`,
      help: `Open ${name}'s work in this chat`,
      open: () => {
        onOpenWork(owner, { team: String(entry.team_id) });
      },
      actions: sendAway(owner, entry, name),
      content: (
        <>
          <span className="fr-tic" style={tint}>
            {entry.members.length > 0 ? (
              <TeamFace
                members={entry.members}
                pixies={state.pixies}
                className="fr-team"
                size={7}
              />
            ) : (
              <Icon name="user" />
            )}
          </span>
          <span className="fr-tname team" style={tint}>
            {name}
          </span>
          {team !== undefined && <span className="fr-tdetail">@{team.handle}</span>}
          <span className="grow" />
          <StateMark state={entry.state} />
        </>
      ),
      children: entry.members.map((member) => {
        const pixie = state.pixies[member.pixie_id];
        const who = pixie?.name ?? "A pixie";
        return {
          key: `${owner}-member-${member.pixie_id}`,
          group: false,
          label: `${who}${member.leader ? ", leader" : ""}, ${member.state === null ? "not called yet" : WORDS[member.state]}`,
          help: `Open ${who}'s work in this chat`,
          open: () => {
            onOpenWork(owner, { pixie: member.pixie_id });
          },
          content: (
            <>
              <Face pixie={pixie} working={member.state === "running"} size={11} />
              <span className="fr-tname">{who}</span>
              {member.leader && <span className="fr-lead">Leader</span>}
              <span className="grow" />
              <StateMark state={member.state} />
            </>
          ),
          children: [],
        };
      }),
    };
  };

  const started = chats.map((chat) => ({
    chat,
    state: startedState(chat, pendingFor(state, chat.id)),
  }));
  const chatNodes = started.map(({ chat, state: at }): Node => {
    const word = STARTED_SHORT[at];
    // What the started chat has working, one level down: a started chat starts none.
    const inner = chatTree(state, chat.id);
    return {
      key: `chat-${chat.id}`,
      group: false,
      label: [`Chat ${chat.title}`, word, ...chatLineWords(state, chat)].join(", "),
      help: `${chat.title}, ${word}`,
      open: () => {
        onOpenChat(chat.id);
      },
      actions:
        at === "working" ? (
          <button
            className="fr-stop"
            title="Stop"
            aria-label={`Stop ${chat.title}`}
            onClick={() => void actions.interrupt(chat.id)}
          >
            <Icon name="stop" />
          </button>
        ) : undefined,
      content: (
        <>
          <span className="fr-tic" aria-hidden="true">
            <span className={`dot s-${STARTED_TONES[at]}`} />
          </span>
          <span className="fr-tname">{shownTitle(chat)}</span>
          <span className="grow" />
          {at === "working" && <Fireflies size={9} />}
        </>
      ),
      line: <StartedLine session={chat} map={map} />,
      shown: shell.state.layout.rowState(chat.id),
      children: [
        ...inner.pixies.map((entry) => entryNode(chat.id, entry)),
        ...agentNodes(chat, inner.subagents),
      ],
    };
  });

  const roots: Node[] = [];
  if (pixies.length > 0) {
    roots.push({
      key: "pixies",
      group: true,
      label: "Pixies",
      content: "Pixies",
      children: pixies.map((entry) => entryNode(session.id, entry)),
    });
  }
  if (subagents.length > 0) {
    roots.push({
      key: "subagents",
      group: true,
      label: "Subagents",
      content: "Subagents",
      children: agentNodes(session, subagents),
    });
  }
  if (chats.length > 0) {
    const summary = startedSummary(started.map((s) => s.state));
    roots.push({
      key: "chats",
      group: true,
      label: chatsOpen ? "Chats" : `Chats, ${summary}`,
      content: chatsOpen ? "Chats" : `Chats · ${summary}`,
      fold: { open: chatsOpen, toggle: toggleChats },
      children: chatsOpen ? chatNodes : [],
    });
  }
  return (
    <div className="fr-tree" role="list" aria-label={`Working in ${session.title}`}>
      {flatten(roots).map((line) => (
        <TreeLine key={line.node.key} line={line} />
      ))}
    </div>
  );
}

/** A started chat's second line, its colour from its own project, shown or not. */
function StartedLine({ session, map }: { session: Session; map: LoadedMap | null }) {
  const { state } = useStore();
  const shell = useShell();
  const elsewhere = session.repo !== shell.repo.name;
  const git = elsewhere && repoNamed(state.repos, session.repo)?.git === true;
  const own = useBranchMap(session.repo, git);
  return <ChatLine session={session} map={elsewhere ? own : map} />;
}

// A row's height and where its icon's centre sits, which its elbow meets.
const GROUP = { height: 20, mid: 10 };
const ROW = { height: 24, mid: 12 };
const CHAT = { height: 38, mid: 12 };

function TreeLine({ line }: { line: Line }) {
  const [hovering, setHovering] = useState(false);
  const { node } = line;
  const { height, mid: centre } = node.group ? GROUP : node.line === undefined ? ROW : CHAT;
  const width = STEP * (line.depth + 1);
  const mid = centre + 0.5;
  const x = (level: number) => STEP * level + 4.5;
  const elbow = x(line.guides.length);
  return (
    <div
      className={node.group ? "fr-tline group" : "fr-tline"}
      role="listitem"
      style={{ height }}
      onPointerEnter={() => {
        setHovering(true);
      }}
      onPointerLeave={() => {
        setHovering(false);
      }}
    >
      <svg className="fr-guides" width={width} height={height} aria-hidden="true">
        {line.guides.map((goes, level) =>
          goes ? <line key={level} x1={x(level)} x2={x(level)} y1={0} y2={height} /> : null,
        )}
        <path
          d={`M${String(elbow)} 0V${String(line.last ? mid : height)}M${String(elbow)} ${String(mid)}H${String(elbow + STEP - 3)}`}
        />
      </svg>
      {node.fold !== undefined ? (
        <button
          className="fr-tgroup fr-tfold"
          aria-expanded={node.fold.open}
          aria-label={node.label}
          onClick={node.fold.toggle}
        >
          <Icon name="chevr" />
          <span>{node.content}</span>
        </button>
      ) : node.group ? (
        <span className="fr-tgroup">{node.content}</span>
      ) : (
        <span
          className={[
            "fr-trow",
            node.line === undefined ? null : "chat",
            hovering ? "on" : null,
            node.shown === "closed" ? null : node.shown,
          ]
            .filter(Boolean)
            .join(" ")}
        >
          <button className="fr-tb" aria-label={node.label} title={node.help} onClick={node.open}>
            {node.line === undefined ? (
              node.content
            ) : (
              <>
                <span className="fr-ttop">{node.content}</span>
                {node.line}
              </>
            )}
          </button>
          {node.actions !== undefined && <span className="fr-tacts">{node.actions}</span>}
        </span>
      )}
    </div>
  );
}

/** Stop for a working subagent of the chat named, as the composer's Stop for one (B59). */
function SubagentStop({
  sessionId,
  agentId,
  name,
}: {
  sessionId: string;
  agentId: string;
  name: string;
}) {
  const stopper = useStopTask(sessionId);
  if (!stopper.offered(agentId)) return null;
  const stopping = stopper.stopping(agentId);
  return (
    <button
      className="fr-stop"
      disabled={stopping}
      title={stopping ? "Stopping" : "Stop"}
      aria-label={stopping ? "Stopping" : `Stop ${name}`}
      onClick={() => {
        stopper.stop(agentId);
      }}
    >
      <Icon name="stop" />
    </button>
  );
}

function Face({
  pixie,
  working,
  size,
}: {
  pixie: Pixie | undefined;
  working: boolean;
  size: number;
}) {
  return (
    <span className="fr-tic" aria-hidden="true">
      {pixie !== undefined && (
        <Sprite
          mascot={pixie.mascot}
          color={pixie.color}
          size={size}
          working={working}
          phaseKey={pixie.id}
        />
      )}
    </span>
  );
}

/** A call's state at a row's end: fireflies while it works, else its word. */
function StateMark({ state }: { state: CallState | null }) {
  if (state === "running") return <Fireflies size={9} />;
  return (
    <span className={state === "failed" ? "fr-tword bad" : "fr-tword"}>
      {state === null ? "not called yet" : WORDS[state]}
    </span>
  );
}
