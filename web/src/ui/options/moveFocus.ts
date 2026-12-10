import type { KeyboardEvent } from "react";

const CHOICES = "button:not(:disabled)";

/** The row of choices a button is in, or the button itself. */
const stopOf = (button: HTMLElement): HTMLElement =>
  button.closest<HTMLElement>("[data-segments]") ?? button;

/**
 * The arrows in a panel of choices: up and down go from row to row, onto the picked one of
 * a row with several, and left and right go along such a row. They only move the keyboard.
 */
export function moveFocus(event: KeyboardEvent<HTMLElement>): void {
  const from = event.target as HTMLElement;
  const across = event.key === "ArrowLeft" || event.key === "ArrowRight";
  if (!across && event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
  const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1;
  const stop = stopOf(from);
  event.preventDefault();
  if (across) {
    if (stop === from) return;
    const row = [...stop.querySelectorAll<HTMLElement>(CHOICES)];
    row[row.indexOf(from) + step]?.focus();
    return;
  }
  const buttons = [...event.currentTarget.querySelectorAll<HTMLElement>(CHOICES)];
  const stops = [...new Set(buttons.map(stopOf))];
  const next = stops[stops.indexOf(stop) + step];
  (
    next?.querySelector<HTMLElement>("[aria-checked='true']") ??
    (next?.matches(CHOICES) === false ? next.querySelector<HTMLElement>(CHOICES) : next)
  )?.focus();
}
