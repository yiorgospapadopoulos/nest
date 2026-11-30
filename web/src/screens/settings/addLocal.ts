import type { FoundModel } from "../../api/types.ts";

// The Add local model sheet's choices (B106, B174), as NestKit's AddLocalFlow. Nothing starts
// chosen: the user ticks what they want, with All and None over what the search shows.

export type AddTab = "find" | "address";

export const modelKey = (model: { address: string; model: string }) =>
  `${model.address}/${model.model}`;

/** Whether the search shows the model: any part of its name or of the server's id for it. */
export function matches(model: { name: string; model: string }, query: string): boolean {
  const wanted = query.trim().toLowerCase();
  return (
    wanted === "" ||
    model.name.toLowerCase().includes(wanted) ||
    model.model.toLowerCase().includes(wanted)
  );
}

/** Added models show chosen and cannot be unchosen. */
export function isChosen(chosen: ReadonlySet<string>, model: FoundModel): boolean {
  return model.added || chosen.has(modelKey(model));
}

/** The models Add sends: chosen and not added yet. */
export function picked(chosen: ReadonlySet<string>, choices: readonly FoundModel[]): FoundModel[] {
  return choices.filter((m) => !m.added && chosen.has(modelKey(m)));
}

/** All: every model the search shows is chosen, on top of what was. */
export function withAll(chosen: ReadonlySet<string>, shown: readonly FoundModel[]): Set<string> {
  const next = new Set(chosen);
  for (const model of shown) if (!model.added) next.add(modelKey(model));
  return next;
}

/** None: nothing the search shows stays chosen. */
export function withoutAll(chosen: ReadonlySet<string>, shown: readonly FoundModel[]): Set<string> {
  const next = new Set(chosen);
  for (const model of shown) next.delete(modelKey(model));
  return next;
}
