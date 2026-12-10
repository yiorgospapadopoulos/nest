import type { Session } from "../../api/types.ts";
import { useStore } from "../../store/context.ts";
import { sessionEngine } from "../../store/rowEngine.ts";
import { EngineBadge } from "../../ui/EngineBadge.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { PlaceMark } from "../chat/PlaceMarks.tsx";
import { StartedBy } from "../pixies/StartedBy.tsx";
import { chatPlace } from "./chatWords.ts";

/**
 * A chat's second line, in the list and under the chat that started it: where it works, its
 * marks, and what it runs on at the right end.
 */
export function ChatLine({ session }: { session: Session }) {
  const { state } = useStore();
  const starter = session.started_by_pixie;
  return (
    <span className="rsub">
      <PlaceMark place={chatPlace(state, session)} />
      {session.issue !== null && <span className="rissue">#{session.issue.number}</span>}
      {starter !== null && <StartedBy id={starter} className="rby" />}
      {session.pinned && <Icon name="pin" />}
      {/* Computer use (B150): the chat is using an app right now. */}
      {state.computerUsing[session.id] === true && <Icon name="pointer" className="rcu" />}
      <EngineBadge engine={sessionEngine(state, session)} />
    </span>
  );
}
