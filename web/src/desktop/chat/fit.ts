// What a chat pane's header and composer show at the pane's width, ported from NestKit's
// PaneFit.swift: the header keeps the chat's name first and drops the run's extra ports,
// then the pull request chip, then shortens who started the chat. The composer's summary
// fits itself (screens/chat/options/summaryFit.ts).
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

export function chatFit(width: number): ChatFit {
  return {
    showsPullRequest: width >= 420,
    showsAllPorts: width >= 400,
    showsHeaderDetails: width >= 360,
    compact: width < 380,
    showsDetailsLabel: width >= 480,
  };
}

const WIDE = chatFit(1000);

/** The fit of the pane a chat shows in; a chat outside a pane (a test) shows everything. */
export const FitContext = createContext<ChatFit>(WIDE);

export function useFit(): ChatFit {
  return use(FitContext);
}
