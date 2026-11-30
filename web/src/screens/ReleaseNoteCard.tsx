import { releaseDay } from "../format.ts";
import { useStore } from "../store/context.ts";
import { noteAfterUpdate } from "../store/releaseNotes.ts";
import { Icon } from "../ui/Icon.tsx";

/**
 * The notes of the version Nest was updated to (B175), once on this phone: a card at the
 * top of the chat list, gone for good with its cross.
 */
export function ReleaseNoteCard() {
  const { state, actions } = useStore();
  const notes = state.settings.releaseNotes;
  const release = noteAfterUpdate(notes);
  if (notes === null || release === null) return null;
  const title = `Nest ${release.version}`;
  return (
    <section className="rnote" aria-label={`${title} release notes`}>
      <header>
        <b>{title}</b>
        <span>{releaseDay(release.date, new Date(), "long")}</span>
        <button
          className="tdis"
          aria-label="Close release notes"
          onClick={() => void actions.closeReleaseNote(notes)}
        >
          <Icon name="x" />
        </button>
      </header>
      <ul className="rnotes">
        {release.changes.map((change) => (
          <li key={change}>{change}</li>
        ))}
      </ul>
    </section>
  );
}
