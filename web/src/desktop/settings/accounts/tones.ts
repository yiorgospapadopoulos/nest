import type { serverState } from "../../../screens/settings/accountText.ts";
import type { StatusTone } from "../config/parts.tsx";

type TextTone = ReturnType<typeof serverState>["tone"];

/** The desktop status colours for the tones the shared account text gives. */
export const LOCAL_TONES: Record<TextTone, StatusTone> = {
  ok: "review",
  wait: "waiting",
  bad: "failed",
  run: "running",
  idle: "done",
};
