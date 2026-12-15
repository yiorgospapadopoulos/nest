import type { CSSProperties } from "react";
import { ACCENTS, type Appearance } from "../../appearance/appearance.ts";
import "./themeChoices.css";

// Mode and Accent colour in Settings on every screen size (B177.8.9): the small windows and
// the colours are the buttons, so there is one way to choose.

const MODES = ["auto", "light", "dark"] as const;
const MODE_NAMES: Record<Appearance["theme"], string> = {
  auto: "Auto",
  light: "Light",
  dark: "Dark",
};

export function ModeChoice({
  mode,
  onChange,
}: {
  mode: Appearance["theme"];
  onChange: (mode: Appearance["theme"]) => void;
}) {
  return (
    <span className="th-modes" role="radiogroup" aria-label="Mode">
      {MODES.map((choice) => (
        <button
          key={choice}
          type="button"
          role="radio"
          aria-checked={choice === mode}
          onClick={() => {
            onChange(choice);
          }}
        >
          <ModeWindow mode={choice} />
          {MODE_NAMES[choice]}
        </button>
      ))}
    </span>
  );
}

/** A small window in the mode's own colours; Auto is half of each. */
function ModeWindow({ mode }: { mode: Appearance["theme"] }) {
  return (
    <svg viewBox="0 0 60 38" className={`th-window ${mode}`} aria-hidden="true">
      <rect className="page" width="60" height="38" rx="4" />
      <path className="side" d="M4 0H16V38H4a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4Z" />
      {mode === "auto" && <path className="half" d="M30 0H56a4 4 0 0 1 4 4V34a4 4 0 0 1-4 4H30Z" />}
      <path className="text" d="M4 8h8M4 13h8M4 18h8M22 10h26M22 16h18M22 22h22" />
    </svg>
  );
}

export function AccentChoice({
  accent,
  onChange,
}: {
  accent: Appearance["accent"];
  onChange: (accent: Appearance["accent"]) => void;
}) {
  return (
    <span className="th-accents" role="radiogroup" aria-label="Accent colour">
      {ACCENTS.map((choice) => (
        <button
          key={choice.id}
          type="button"
          role="radio"
          aria-checked={choice.id === accent}
          style={{ "--l": choice.light, "--d": choice.dark } as CSSProperties}
          onClick={() => {
            onChange(choice.id);
          }}
        >
          <i />
          {choice.label}
        </button>
      ))}
    </span>
  );
}
