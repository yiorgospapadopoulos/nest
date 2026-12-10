import type { Session } from "../../api/types.ts";
import { repoNamed } from "../../store/general.ts";
import { sessionEngine } from "../../store/rowEngine.ts";
import type { State } from "../../store/state.ts";
import { placeLabel, sessionPlace } from "../chat/place.ts";
import { startedByText } from "../pixies/options.ts";

export const chatPlace = (state: State, session: Session) =>
  sessionPlace(session, repoNamed(state.repos, session.repo));

/** The end of a chat row's accessible name: its second line in words, after a comma. */
export function chatLineLabel(state: State, session: Session): string {
  const starter = session.started_by_pixie;
  return (
    (starter === null ? "" : `, ${startedByText(state.pixies[starter]?.name)}`) +
    (session.pinned ? ", pinned" : "") +
    (state.computerUsing[session.id] === true ? ", using an app" : "") +
    placeLabel(chatPlace(state, session)) +
    (session.issue === null ? "" : `, issue #${String(session.issue.number)}`) +
    `, ${sessionEngine(state, session).label}`
  );
}
