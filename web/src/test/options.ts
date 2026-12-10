import { fireEvent, screen, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";

// The composer's summary: "Model: Opus 5.5, Thinking: Medium, Permission mode: Ask, …".
const SUMMARY = /^Model: .*, Permission mode: /;

export const summary = () => screen.getByRole("button", { name: SUMMARY });

export const findSummary = () => screen.findByRole("button", { name: SUMMARY });

/** The panel with everything a chat runs with, opened if it is not. */
export async function openOptions(user: UserEvent): Promise<HTMLElement> {
  const open = screen.queryByRole("dialog", { name: "Chat options" });
  if (open !== null) return open;
  await user.click(await findSummary());
  return screen.findByRole("dialog", { name: "Chat options" });
}

/** The panel on its model list. */
export async function openModels(user: UserEvent): Promise<HTMLElement> {
  const panel = await openOptions(user);
  await user.click(within(panel).getByRole("button", { name: /^Model: / }));
  return panel;
}

/** Chooses a model by name; the panel comes back to everything else. */
export async function pickModel(user: UserEvent, name: RegExp) {
  await user.click(within(await openModels(user)).getByRole("radio", { name }));
}

/** Chooses a level or a mode in the panel. */
export async function pickOption(user: UserEvent, group: string, name: RegExp) {
  await user.click(within(await optionGroup(user, group)).getByRole("radio", { name }));
}

export async function optionGroup(user: UserEvent, group: string): Promise<HTMLElement> {
  return within(await openOptions(user)).getByRole("radiogroup", { name: group });
}

export async function closeOptions(user: UserEvent) {
  await user.click(screen.getByRole("button", { name: "Done" }));
}

export const radios = (container: HTMLElement) =>
  within(container)
    .getAllByRole("radio")
    .map((item) => item.textContent);

/** The computer's panel, for tests that drive it without a user event. */
export async function clickSummary(container: HTMLElement = document.body): Promise<HTMLElement> {
  fireEvent.click(await within(container).findByRole("button", { name: SUMMARY }));
  return screen.findByRole("dialog", { name: "Chat options" });
}
