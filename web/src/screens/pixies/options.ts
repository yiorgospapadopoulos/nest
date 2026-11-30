import type { Autonomy, Mascot, ProjectAccess } from "../../api/types.ts";
import type { Option } from "../chat/options.ts";

export const MASCOTS: readonly Mascot[] = [
  "bluebell",
  "dragonfly",
  "moth",
  "firefly",
  "rose",
  "frost",
  "sprig",
  "nightshade",
  "brook",
  "star",
];

interface Choice {
  label: string;
  hint: string;
}

export const PROJECT_ACCESS: Record<ProjectAccess, Choice> = {
  edit: { label: "Edit", hint: "Reads and edits your projects like any chat" },
  read: { label: "Read only", hint: "Reads your projects, writes only in its own folder" },
  none: { label: "None", hint: "Works only in its own folder" },
};

// What each level lets the pixie do with Nest tools in its chat runs (B41).
export const AUTONOMY: Record<Autonomy, Choice> = {
  observe: { label: "Observe", hint: "Reads chats in your projects" },
  message: { label: "Message", hint: "Also writes to them, nudges or stops them" },
  start: { label: "Start", hint: "Also starts chats in their own worktree" },
  answer: {
    label: "Answer",
    hint: "Also answers approvals, questions and plans in chats it started",
  },
};

// Settings > Pixies in words both clients share (B173).
export const HABIT_USAGE_LABEL = "Skip habit runs when Claude usage is over";

/** What a row of Settings > Pixies says while the pointer rests on its label. */
export const PIXIE_HELP = {
  model: "The Claude model a new pixie runs on. Each pixie can change its own.",
  autonomy: "What a new pixie may do with the chats in your projects.",
  projectFiles:
    "Whether a new pixie may edit your projects, only read them, or work only in its own folder.",
  running: "The most chats one pixie may have running at the same time.",
  perDay: "The most chats one pixie may start in a day.",
  habitUsage:
    "Counts your 5-hour and weekly Claude limits. If either is over this, the habit skips that run.",
};

/** "1 report needs action", "3 reports need action". */
export function actionText(count: number): string {
  return count === 1 ? "1 report needs action" : `${String(count)} reports need action`;
}

/** A picker's options, in the order the choices are listed. */
export function optionsOf(choices: Record<string, Choice>): Option<string>[] {
  return Object.entries(choices).map(([value, { label, hint }]) => ({ value, label, hint }));
}

/** "Started by Tester", or "Started by a pixie" when that pixie is not known. */
export function startedByText(name: string | undefined): string {
  return name === undefined ? "Started by a pixie" : `Started by ${name}`;
}

/** A Nest tool's name as words, as the Mac shows it: "start_session" is "Start session". */
export function toolWords(name: string): string {
  const words = name.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
