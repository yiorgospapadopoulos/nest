import { useState } from "react";
import type { Pixie } from "../../api/types.ts";
import { DETAILS, shownPage, type PanelState, type PixiePage } from "./panel.ts";
import { PixiePages } from "../screens.ts";
import "./details.css";

/**
 * The Pixies tab's right panel for the focused pixie (PixiesView.swift, 320 wide on the
 * side surface): its details, or Soul, Memory, a note, Habits or Activity opened from them
 * in place, each with a way back. Another pixie's focus brings the details back.
 */
export function PixieDetailsPanel({ pixie }: { pixie: Pixie }) {
  const [state, setState] = useState<PanelState>({ pixie: pixie.id, page: DETAILS });
  const page = shownPage(state, pixie.id);
  const open = (next: PixiePage) => {
    setState({ pixie: pixie.id, page: next });
  };
  return (
    <aside className="pd-panel" aria-label={`${pixie.name} details`}>
      <PixiePages
        key={`${pixie.id}/${JSON.stringify(page)}`}
        pixie={pixie}
        page={page}
        open={open}
      />
    </aside>
  );
}
