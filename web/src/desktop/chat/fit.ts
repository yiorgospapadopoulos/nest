// What a chat pane's header and composer show at the pane's width, ported from NestKit's
// PaneFit.swift: the header keeps the chat's name first and drops the run's extra ports,
// then the pull request chip, then shortens who started the chat. The composer's summary
// fits itself (ui/options/summaryFit.ts).
import { createContext, use } from "react";

export interface ChatFit {
  // Who started a chat in full, in the header.
  showsHeaderDetails: boolean;
  showsPullRequest: boolean;
  // A run's port chips beyond the first (B108).
  showsAllPorts: boolean;
  compact: boolean;
  // A pixie pane's Details button keeps its word.
  showsDetailsLabel: boolean;
}

// The widths where a fit changes; every width from one to the next has the same fit.
const STEPS = [0, 360, 380, 400, 420, 480];
const fits = new Map<number, ChatFit>();

/** The same object for every width of a step, so a resize redraws a pane only between steps. */
export function chatFit(width: number): ChatFit {
  const step = STEPS.findLast((from) => width >= from) ?? 0;
  const known = fits.get(step);
  if (known !== undefined) return known;
  const fit = {
    showsPullRequest: step >= 420,
    showsAllPorts: step >= 400,
    showsHeaderDetails: step >= 360,
    compact: step < 380,
    showsDetailsLabel: step >= 480,
  };
  fits.set(step, fit);
  return fit;
}

const WIDE = chatFit(1000);

/** The fit of the pane a chat shows in; a chat outside a pane (a test) shows everything. */
export const FitContext = createContext<ChatFit>(WIDE);

export function useFit(): ChatFit {
  return use(FitContext);
}
