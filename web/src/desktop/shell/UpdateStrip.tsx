import { useRef, useState } from "react";
import type { AppUpdate } from "../../api/types.ts";
import { useActions, useStore } from "../../store/context.ts";
import {
  appChange,
  firstNotes,
  releasePage,
  restartQuestion,
  updateStrip,
  type UpdateStrip as Strip,
} from "../../store/updates.ts";
import { Icon } from "../../ui/Icon.tsx";
import { useHeightVar } from "../../ui/useHeightVar.ts";
import { useBridge } from "../context.ts";
import { Confirm } from "../sheets/Alert.tsx";
import { Button } from "../ui/controls.tsx";
import { Popover } from "../ui/Popover.tsx";
import "./frame/frame.css";
import { useRelaunch } from "./useRelaunch.ts";

// From the button to the panel: the button's margin, the bar's edge line and 8 past it.
const PANEL_GAP = 17;

/** Floats over the bottom of the left bar's list: an update ready, or a notice. */
export function UpdateStrip() {
  const { state } = useStore();
  const strip = updateStrip(state.updates, "app");
  if (strip === null) return null;
  return strip.kind === "notice" ? <Notice text={strip.text} /> : <Ready strip={strip} />;
}

function Notice({ text }: { text: string }) {
  const actions = useActions();
  const box = useHeightVar("--update-strip");
  return (
    <div ref={box} className="fr-update">
      <div className="fr-unotice" role="status">
        <p>{text}</p>
        <Button
          kind="plain"
          iconOnly
          aria-label="Dismiss"
          onClick={() => void actions.dismissUpdateNotice()}
        >
          <Icon name="x" />
        </Button>
      </div>
    </div>
  );
}

function Ready({ strip }: { strip: Extract<Strip, { kind: "ready" }> }) {
  const actions = useActions();
  const box = useHeightVar("--update-strip");
  const offer = useRef<HTMLDivElement>(null);
  const relaunch = useRelaunch();
  const [open, setOpen] = useState(false);
  const { app, engines, relaunching } = strip;
  const question = relaunch.asking === null ? null : restartQuestion("relaunch", relaunch.asking);
  return (
    <div ref={box} className="fr-update">
      <div ref={offer} className="fr-uoffer" data-relaunching={relaunching || undefined}>
        <button
          className="fr-ugo"
          disabled={relaunching}
          onClick={() => {
            // Else the panel would cover the question asked when chats are busy.
            setOpen(false);
            void relaunch.start();
          }}
        >
          {relaunching ? "Relaunching..." : "Relaunch to update"}
        </button>
        <button
          className="fr-umore"
          aria-label="What's updating"
          title={open ? undefined : "What's updating"}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
          }}
        >
          {app !== null && <span>{app.version}</span>}
          <Icon name="chevr" />
        </button>
      </div>
      {open && (app !== null || engines.length > 0) && (
        <Popover
          anchor={offer}
          label="What's updating"
          side="beside"
          gap={PANEL_GAP}
          className={app === null ? "fr-upanel" : "fr-upanel wide"}
          onClose={() => {
            setOpen(false);
          }}
        >
          {app !== null && <NewNest app={app} />}
          {engines.length > 0 && (
            <dl>
              {engines.map((engine) => (
                <div key={engine.id}>
                  <dt>{engine.name}</dt>
                  <dd>
                    {engine.current} → <b>{engine.new}</b>
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <button className="fr-unot" disabled={relaunching} onClick={actions.hideUpdateStrip}>
            Not now
          </button>
        </Popover>
      )}
      {question !== null && (
        <Confirm
          title={question.title}
          message={question.about}
          action={question.action}
          onConfirm={relaunch.confirm}
          onClose={relaunch.cancel}
        />
      )}
    </div>
  );
}

/** A new Nest's version and first changes, with its release page when there are more. */
function NewNest({ app }: { app: AppUpdate }) {
  const bridge = useBridge();
  const { notes, more } = firstNotes(app);
  return (
    <section>
      <h2>{appChange(app)}</h2>
      {notes.length > 0 && (
        <ul>
          {notes.map((note, index) => (
            <li key={index}>{note}</li>
          ))}
        </ul>
      )}
      {more && (
        <button className="fr-uall" onClick={() => void bridge.openExternal(releasePage(app))}>
          Show more
          <Icon name="out" />
        </button>
      )}
    </section>
  );
}

/** The squeezed bar's sign of the offer; a click on the rail opens the bar. */
export function UpdateRailDot() {
  const { state } = useStore();
  const strip = updateStrip(state.updates, "app");
  if (strip === null) return null;
  const title = strip.kind === "notice" ? strip.text : "Update available";
  return <span className="fr-udot" title={title} />;
}
