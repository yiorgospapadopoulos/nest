import type { CSSProperties } from "react";
import type { Session } from "../../../api/types.ts";
import { placeName, type ChatPlace } from "../../../screens/chat/place.ts";
import { useStore } from "../../../store/context.ts";
import { sessionEngine } from "../../../store/rowEngine.ts";
import { EngineBadge } from "../../../ui/EngineBadge.tsx";
import { Icon } from "../../../ui/Icon.tsx";
import type { LoadedMap } from "../../chat/branchMaps.ts";
import { Sprite } from "../../pixies/Sprite.tsx";
import { BranchIcon } from "../bits.tsx";
import { chatPlace, startedBy } from "./chatWords.ts";
import { placeColor } from "./projectMap.ts";

/** The colour of the branch a chat works on and where that is. */
export function PlaceMark({ place, map }: { place: ChatPlace; map: LoadedMap | null }) {
  const color = placeColor(map, place);
  const name = placeName(place);
  return (
    <span
      className="fr-place"
      style={color === null ? undefined : ({ "--lane": color } as CSSProperties)}
      title={place.kind === "worktree" ? `Worktree ${name}` : `On ${name} in the project folder`}
    >
      <BranchIcon />
      <span>{name}</span>
    </span>
  );
}

/**
 * A chat's second line, in the list and under the chat that started it: where it works in
 * its branch's colour, its marks, and what it runs on at the right end.
 */
export function ChatLine({ session, map }: { session: Session; map: LoadedMap | null }) {
  const { state } = useStore();
  const place = chatPlace(state, session);
  const starter = session.started_by_pixie;
  const pixie = starter === null ? undefined : state.pixies[starter];
  return (
    <span className="dk-rb">
      {place !== null && <PlaceMark place={place} map={map} />}
      {session.issue !== null && (
        <>
          {place !== null && <span>·</span>}
          <span className="fr-num">#{session.issue.number}</span>
        </>
      )}
      {session.pinned && <Icon name="pin" className="dk-pin" />}
      {/* Computer use (B150): the chat is using an app right now. */}
      {state.computerUsing[session.id] === true && <Icon name="pointer" className="dk-cu-mark" />}
      {starter !== null && (
        <span className="fr-starter" title={startedBy(state, session) ?? undefined}>
          {pixie === undefined ? (
            <Icon name="spark" />
          ) : (
            <Sprite mascot={pixie.mascot} color={pixie.color} size={11} />
          )}
        </span>
      )}
      <EngineBadge engine={sessionEngine(state, session)} />
    </span>
  );
}
