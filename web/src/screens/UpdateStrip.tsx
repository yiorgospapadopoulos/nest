import { useState } from "react";
import { useActions, useStore } from "../store/context.ts";
import {
  restartQuestion,
  updateStrip,
  useUpdateRestart,
  type UpdateStrip as Strip,
} from "../store/updates.ts";
import { Icon } from "../ui/Icon.tsx";
import { useHeightVar } from "../ui/useHeightVar.ts";
import { Confirm } from "./pixies/Confirm.tsx";

/** Floats just above the tab bar, over the tab's content: an update ready, or a notice. */
export function UpdateStrip() {
  const { state } = useStore();
  const strip = updateStrip(state.updates, "phone");
  if (strip === null) return null;
  return strip.kind === "notice" ? <Notice text={strip.text} /> : <Ready strip={strip} />;
}

function Notice({ text }: { text: string }) {
  const actions = useActions();
  const box = useHeightVar("--update-strip");
  return (
    <div ref={box} className="upstrip">
      <div className="upcard upstrip-notice" role="status">
        <p>{text}</p>
        <button
          className="tdis"
          aria-label="Dismiss"
          onClick={() => void actions.dismissUpdateNotice()}
        >
          <Icon name="x" />
        </button>
      </div>
    </div>
  );
}

function Ready({ strip }: { strip: Extract<Strip, { kind: "ready" }> }) {
  const actions = useActions();
  const box = useHeightVar("--update-strip");
  const relaunch = useUpdateRestart("relaunch");
  const [open, setOpen] = useState(false);
  const { engines, relaunching } = strip;
  return (
    <div ref={box} className="upstrip">
      {open && engines.length > 0 && (
        <div className="upcard">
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
          <button className="upnot" disabled={relaunching} onClick={actions.hideUpdateStrip}>
            Not now
          </button>
        </div>
      )}
      <div className="upoffer" data-relaunching={relaunching || undefined}>
        <button className="upgo" disabled={relaunching} onClick={() => void relaunch.start()}>
          {relaunching ? "Relaunching..." : "Relaunch to update"}
        </button>
        <button
          className="upmore"
          aria-label="What's updating"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
          }}
        >
          <Icon name={open ? "chev" : "chevu"} />
        </button>
      </div>
      {relaunch.asking !== null && (
        <Confirm
          {...restartQuestion("relaunch", relaunch.asking)}
          neutral
          onConfirm={relaunch.confirm}
          onClose={relaunch.cancel}
        />
      )}
    </div>
  );
}
