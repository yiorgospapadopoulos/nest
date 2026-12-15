import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { Release } from "../../api/types.ts";
import { releaseDay } from "../../format.ts";
import { useStore } from "../../store/context.ts";
import { noteAfterUpdate } from "../../store/releaseNotes.ts";
import { Button } from "../ui/controls.tsx";
import { useOverlay, useRestoreFocus } from "../ui/floating.ts";
import { useShell } from "./context.ts";
import "./releaseNote.css";

/**
 * The notes of the version Nest was updated to (B175), once on this device: a sheet over
 * the dimmed window the first time it opens on that version. Done, Escape or a press
 * outside puts it away for good; Earlier notes also opens Settings > About Nest, whose
 * What's new has every version's notes.
 */
export function ReleaseNote() {
  const { state, actions } = useStore();
  const shell = useShell();
  const notes = state.settings.releaseNotes;
  const release = noteAfterUpdate(notes);
  if (notes === null || release === null) return null;
  const close = () => void actions.closeReleaseNote(notes);
  return (
    <Sheet
      release={release}
      onDone={close}
      onEarlier={
        notes.releases.length > 1
          ? () => {
              close();
              shell.openSettings({ page: "about" });
            }
          : null
      }
    />
  );
}

function Sheet({
  release,
  onDone,
  onEarlier,
}: {
  release: Release;
  onDone: () => void;
  onEarlier: (() => void) | null;
}) {
  const done = useRef<HTMLDivElement>(null);
  const title = `Nest ${release.version}`;
  useRestoreFocus();
  useOverlay(onDone);
  useLayoutEffect(() => {
    done.current?.querySelector<HTMLElement>("[data-default]")?.focus({ preventScroll: true });
  }, []);
  return createPortal(
    <div
      className="dkn-scrim"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onDone();
      }}
    >
      <div
        ref={done}
        className="dkn"
        role="dialog"
        aria-modal="true"
        aria-label={`${title} release notes`}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          onDone();
        }}
      >
        <header className="dkn-head">
          <h2>{title}</h2>
          <span>{releaseDay(release.date, new Date(), "long")}</span>
        </header>
        <ul className="dk-notes">
          {release.changes.map((change) => (
            <li key={change}>{change}</li>
          ))}
        </ul>
        <footer className="dkn-foot">
          {onEarlier !== null && (
            <button type="button" className="dkn-earlier" onClick={onEarlier}>
              Earlier notes
            </button>
          )}
          <Button kind="primary" size="large" data-default onClick={onDone}>
            Done
          </Button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
