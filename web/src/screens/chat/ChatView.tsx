import { useCallback, useEffect, useState } from "react";
import { isLocalModel } from "../../api/payloads.ts";
import type { Pixie, Session } from "../../api/types.ts";
import { useStore } from "../../store/context.ts";
import { localModelOf } from "../../store/local.ts";
import { LocalTag } from "./LocalCards.tsx";
import { projectName, repoNamed } from "../../store/general.ts";
import {
  chatStatus,
  exchangeBackground,
  offersSideChat,
  pendingFor,
  shownTitle,
} from "../../store/selectors.ts";
import { Icon } from "../../ui/Icon.tsx";
import { ChatActions } from "../projects/ChatActions.tsx";
import { NO_BACKGROUND } from "../../store/state.ts";
import { BackgroundBar } from "./BackgroundBar.tsx";
import { ClaudeChatView } from "./ClaudeChatView.tsx";
import type { ChatNav } from "./CommandSheets.tsx";
import { Composer } from "./Composer.tsx";
import { Frame } from "./Frame.tsx";
import { GoalsStrip } from "./GoalsStrip.tsx";
import { AutopilotBar, LimitBar } from "./LimitBar.tsx";
import { NewChat } from "./NewChat.tsx";
import { sessionPlace } from "./place.ts";
import { PlaceChip } from "./PlaceMarks.tsx";
import { IssueChip, PrChip } from "./PrChip.tsx";
import { ReviewBar } from "./ReviewBar.tsx";
import { RunButton, RunLine, RunSheet } from "./RunControl.tsx";
import { SideChatSheet } from "./SideChatSheet.tsx";
import { Transcript } from "./Transcript.tsx";
import { useStopTask } from "./useStopTask.ts";
import { PixieView } from "../lazy.tsx";
import type { PixieTab } from "../pixies/PixieView.tsx";
import type { WorkOf } from "../projects/ChatTree.tsx";
import { AgentWorkView } from "./AgentWorkView.tsx";
import { ArtifactsButton } from "../artifacts/ArtifactsButton.tsx";
import { chatScopes } from "../artifacts/view.ts";
import { PixieWorkView } from "./PixieWorkView.tsx";
import { StartedBy } from "../pixies/StartedBy.tsx";

// An open chat (optionally at an event, such as a search hit), a new one in a project that
// starts with its first message (`onTop`: on a new worktree from that chat's branch, B149),
// or a Claude Code chat shown read only until it is
// continued in Nest, or a pixie's page (D072); or, in a chat, a subagent's transcript or a
// pixie's or team's work (B46).
export type ChatTarget =
  | { id: string; event?: number }
  | { draft: string; onTop?: string }
  | { claude: string }
  | { pixie: string; tab?: PixieTab }
  | { agentOf: string; call: string }
  | { workOf: string; who: WorkOf };

interface Props {
  target: ChatTarget;
  onBack: () => void;
  onOpen: (sessionId: string, event?: number) => void;
  onOpenClaudeChat: (chatId: string) => void;
  onOpenPixie: (id: string) => void;
  onOpenWork: (sessionId: string, who: WorkOf) => void;
  // A new chat in `repo` on a new worktree from `branch`.
  onNewChatOnTop: (repo: string, branch: string) => void;
}

export function ChatView({
  target,
  onBack,
  onOpen,
  onOpenClaudeChat,
  onOpenPixie,
  onOpenWork,
  onNewChatOnTop,
}: Props) {
  const { state } = useStore();
  // A pixie's chat shows on its page, also when opened by its address or an inbox card.
  // A habit run's chat has the pixie too, but shows on its own, read only (B42).
  const opened = "id" in target ? state.sessions[target.id] : undefined;
  const pixieOfChat = opened?.habit_run_id == null ? opened?.pixie_id : undefined;
  useEffect(() => {
    if (pixieOfChat != null) onOpenPixie(pixieOfChat);
  }, [pixieOfChat, onOpenPixie]);
  const nav: ChatNav = {
    openChat: onOpen,
    openClaudeChat: onOpenClaudeChat,
    openPixie: onOpenPixie,
  };
  if ("agentOf" in target) {
    return <AgentWorkView sessionId={target.agentOf} call={target.call} onBack={onBack} />;
  }
  if ("workOf" in target) {
    return <PixieWorkView sessionId={target.workOf} who={target.who} onBack={onBack} />;
  }
  if ("claude" in target) {
    return <ClaudeChatView id={target.claude} onBack={onBack} onOpen={onOpen} />;
  }
  if ("pixie" in target) {
    return (
      <PixieView
        id={target.pixie}
        tab={target.tab}
        onBack={onBack}
        onOpenPixie={onOpenPixie}
        onOpenChat={onOpen}
      />
    );
  }
  return "draft" in target ? (
    <NewChat
      repo={target.draft}
      onTop={target.onTop}
      onBack={onBack}
      onCreated={(session) => {
        onOpen(session.id);
      }}
      onOpen={onOpen}
      nav={nav}
    />
  ) : (
    <SessionChat
      id={target.id}
      focus={target.event ?? null}
      onBack={onBack}
      onOpenPixie={onOpenPixie}
      onOpenWork={onOpenWork}
      onOpenChat={onOpen}
      onNewChatOnTop={onNewChatOnTop}
      nav={nav}
    />
  );
}

function SessionChat({
  id,
  focus,
  onBack,
  onOpenPixie,
  onOpenWork,
  onOpenChat,
  onNewChatOnTop,
  nav,
}: {
  id: string;
  focus: number | null;
  onBack: () => void;
  onOpenPixie: (id: string) => void;
  onOpenWork: (sessionId: string, who: WorkOf) => void;
  onOpenChat: (sessionId: string) => void;
  onNewChatOnTop: (repo: string, branch: string) => void;
  nav: ChatNav;
}) {
  const { state, actions } = useStore();
  const session = state.sessions[id];
  const [menu, setMenu] = useState(false);
  // The dev server's output sheet (B108).
  const [output, setOutput] = useState(false);
  const history = state.history[id];
  const stopper = useStopTask(id);
  // Whether the first fetch is over: the history itself goes when the chat is deleted.
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void actions.openChat(id).then(() => {
      setLoaded(true);
    });
    return () => {
      actions.closeChat(id);
    };
  }, [actions, id]);

  useEffect(() => {
    // Deleted, here or on another device. A pixie chat is not in the session list, so
    // one opened by its address is known only once fetched.
    if (session === undefined && loaded) onBack();
  }, [session, loaded, onBack]);

  // The side chat's dot shows after a reload too (B177.8.5).
  const sideCapable = session !== undefined && offersSideChat(state, session);
  useEffect(() => {
    if (sideCapable) void actions.loadSideChat(id);
  }, [actions, id, sideCapable]);

  // Kept the same across renders, so the transcript's rows stay drawn (B177.8.2).
  const openWork = useCallback(
    (who: WorkOf) => {
      onOpenWork(id, who);
    },
    [onOpenWork, id],
  );

  if (session === undefined) return null;
  const tracking = state.tracking[id] ?? { tasks: [], agents: [], background: NO_BACKGROUND };
  const status = chatStatus(session, pendingFor(state, id));
  // The dev server (B108), only for a chat whose repo has a run command.
  const known = state.runs[id];
  const run = known?.available === true ? known : null;
  const showOutput = () => {
    setOutput(true);
  };
  const sideChat = sideCapable && state.sideChatsOpen[id] === true;
  const sideUnread = !sideChat && state.sideChats[id]?.unread === true;

  return (
    <Frame
      title={shownTitle(session)}
      status={status}
      back={
        session.habit_run_id == null ? projectName(session.repo) : runBack(state.pixies, session)
      }
      onBack={onBack}
      subtitle={
        run === null ? undefined : (
          <RunLine
            place={sessionPlace(
              session,
              state.repos.find((r) => r.name === session.repo),
            )}
            status={run}
            onOpen={showOutput}
          />
        )
      }
      tools={
        <>
          {isLocalModel(session.model) && (
            <LocalTag name={localModelOf(state.local, session.model)?.name ?? "a local model"} />
          )}
          <IssueChip session={session} />
          <PrChip
            session={session}
            onOpenChat={onOpenChat}
            onNewChatOnTop={(branch) => {
              onNewChatOnTop(session.repo, branch);
            }}
          />
          {run !== null && <RunButton sessionId={id} status={run} onOpen={showOutput} />}
          {sideCapable && (
            <button
              className={sideUnread ? "ib sc-ib unread" : "ib sc-ib"}
              aria-haspopup="dialog"
              aria-label={sideUnread ? "Side chat, new answer" : "Side chat"}
              onClick={() => {
                actions.setSideChatOpen(id, true);
              }}
            >
              <Icon name="chat" />
            </button>
          )}
          <ArtifactsButton
            scopes={chatScopes(session)}
            repo={session.pixie_id == null ? session.repo : null}
          />
          <button
            className="ib"
            aria-haspopup="dialog"
            aria-label="Chat actions"
            onClick={() => {
              setMenu(true);
            }}
          >
            <Icon name="dots" />
          </button>
        </>
      }
      details={
        session.started_by_pixie !== null && (
          <div className="ch-r2">
            <StartedBy id={session.started_by_pixie} className="chip" />
          </div>
        )
      }
    >
      <GoalsStrip tasks={tracking.tasks} />
      <Transcript
        session={session}
        background={tracking.background}
        focus={focus}
        history={history ?? "loading"}
        onRetry={() => void actions.reloadChat(id)}
        onOpenPixie={onOpenPixie}
        // A team's call shows as the team's only in a project chat, not a pixie's (B70).
        onOpenWork={session.pixie_id == null ? openWork : undefined}
        onOpenChat={onOpenChat}
      />
      {/* Until the history is in, the latest exchange and so its tasks are unknown. */}
      {history === "loaded" && (
        <BackgroundBar
          summary={exchangeBackground(tracking.background, state.transcripts[id])}
          stopper={stopper}
        />
      )}
      {session.habit_run_id == null ? (
        <>
          <LimitBar session={session} />
          <ReviewBar session={session} />
          <AutopilotBar session={session} />
          <Composer session={session} nav={nav} place={<ChatPlaceMark session={session} />} />
        </>
      ) : (
        <p className="note pxrun">A habit run. Its chat is read only.</p>
      )}
      {output && run !== null && (
        <RunSheet
          sessionId={id}
          status={run}
          onClose={() => {
            setOutput(false);
          }}
        />
      )}
      {sideChat && (
        <SideChatSheet
          sessionId={id}
          onClose={() => {
            actions.setSideChatOpen(id, false);
          }}
        />
      )}
      {menu && (
        <ChatActions
          session={session}
          onClose={() => {
            setMenu(false);
          }}
          onGone={onBack}
        />
      )}
    </Frame>
  );
}

/** A habit run's chat goes back to its pixie's name rather than its "pixie:" repo. */
function runBack(pixies: Record<string, Pixie>, session: Session): string {
  return Object.values(pixies).find((p) => p.id === session.pixie_id)?.name ?? "Pixie";
}

/** Where the chat works, in the composer's row next to the mic (B102). */
function ChatPlaceMark({ session }: { session: Session }) {
  const { state } = useStore();
  return <PlaceChip place={sessionPlace(session, repoNamed(state.repos, session.repo))} />;
}
