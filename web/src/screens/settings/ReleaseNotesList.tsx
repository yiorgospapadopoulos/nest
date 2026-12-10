import { useEffect, useState } from "react";
import type { ReleaseNotes } from "../../api/types.ts";
import { releaseDay } from "../../format.ts";
import { useActions, useStore } from "../../store/context.ts";
import { Icon } from "../../ui/Icon.tsx";

/**
 * Every version's release notes at the top of Features (B175), as the Mac's: a fold-open
 * row per version with its day. The version this phone was updated to says "New" and is
 * open until the page goes; showing it here is what ends that on the Mac, so the next
 * visit finds every row closed.
 */
export function ReleaseNotesList() {
  const { state } = useStore();
  const notes = state.settings.releaseNotes;
  if (notes === null || notes.releases.length === 0) return null;
  return <Versions notes={notes} />;
}

function Versions({ notes }: { notes: ReleaseNotes }) {
  const actions = useActions();
  // Fixed while the page shows, so the report that ends "New" changes nothing here.
  const [fresh] = useState(() => notes.releases.find((release) => release.new)?.version ?? null);
  const [open, setOpen] = useState<Record<string, boolean>>(() =>
    fresh === null ? {} : { [fresh]: true },
  );

  useEffect(() => {
    if (fresh !== null) void actions.markReleaseNotesListed(fresh);
  }, [actions, fresh]);

  const now = new Date();
  return (
    <section aria-labelledby="release-notes">
      <h2 className="lbl" id="release-notes">
        Release notes
      </h2>
      <div className="ft-groups">
        {notes.releases.map((release) => {
          const shown = open[release.version] === true;
          return (
            <div key={release.version} className="ft-grp">
              <button
                className="ft-row"
                aria-expanded={shown}
                aria-label={`Nest ${release.version}`}
                onClick={() => {
                  setOpen({ ...open, [release.version]: !shown });
                }}
              >
                <span className="ft-name ft-ver">
                  {release.version}
                  {release.version === fresh && <span className="fnew">New</span>}
                </span>
                <span className="ft-n">{releaseDay(release.date, now, "short")}</span>
                <Icon name="chevr" className="ft-cv" />
              </button>
              {shown && (
                <ul className="rnotes ft-changes">
                  {release.changes.map((change) => (
                    <li key={change}>{change}</li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
