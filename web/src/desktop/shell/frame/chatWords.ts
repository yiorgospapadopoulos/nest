import type { Session } from "../../../api/types.ts";
import { placeName, sessionPlace } from "../../../screens/chat/place.ts";
import { repoNamed } from "../../../store/general.ts";
import { sessionEngine } from "../../../store/rowEngine.ts";
import type { State } from "../../../store/state.ts";

export const chatPlace = (state: State, session: Session) =>
  sessionPlace(session, repoNamed(state.repos, session.repo));

export const startedBy = (state: State, session: Session): string | null => {
  const starter = session.started_by_pixie;
  return starter === null ? null : `Started by ${state.pixies[starter]?.name ?? "a pixie"}`;
};

/** A chat's second line in words, for its row's accessible name. */
export function chatLineWords(state: State, session: Session): string[] {
  const place = chatPlace(state, session);
  return [
    place === null
      ? null
      : place.kind === "worktree"
        ? `worktree ${placeName(place)}`
        : `on ${placeName(place)}`,
    session.issue === null ? null : `issue #${String(session.issue.number)}`,
    startedBy(state, session),
    session.pinned ? "pinned" : null,
    state.computerUsing[session.id] === true ? "using an app" : null,
    sessionEngine(state, session).label,
  ].filter((word) => word !== null);
}
