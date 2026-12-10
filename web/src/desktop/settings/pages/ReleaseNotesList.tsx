import { useEffect, useState } from "react";
import type { ReleaseNotes } from "../../../api/types.ts";
import { releaseDay } from "../../../format.ts";
import { useActions, useStore } from "../../../store/context.ts";
import { Icon } from "../../../ui/Icon.tsx";
import "../../shell/releaseNote.css";

/**
 * Every version's release notes at the top of Features (B175): one fold-open row per
 * version with its day. The version this device was updated to says "New" and is open
 * until the page goes; showing it here is what ends that on the daemon, so the next visit
 * finds every row closed.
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
    <section className="dkf-notes" aria-labelledby="dkf-notes">
      <h2 className="dkf-h" id="dkf-notes">
        Release notes
      </h2>
      <div className="dkf-groups dkf-versions">
        {notes.releases.map((release) => {
          const shown = open[release.version] === true;
          return (
            <div key={release.version} className="dkf-group">
              <button
                type="button"
                className="dkf-row"
                aria-expanded={shown}
                aria-label={`Nest ${release.version}`}
                onClick={() => {
                  setOpen({ ...open, [release.version]: !shown });
                }}
              >
                <span className="dkf-name dkf-ver">
                  {release.version}
                  {release.version === fresh && <span className="dkf-new after">New</span>}
                </span>
                <span className="dkf-count">{releaseDay(release.date, now, "short")}</span>
                <Icon name="chevr" className={shown ? "dkf-cv open" : "dkf-cv"} />
              </button>
              {shown && (
                <ul className="dk-notes dkf-changes">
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
