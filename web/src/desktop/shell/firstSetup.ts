import type { Api } from "../../api/client.ts";

type Setup = ReturnType<Api["setup"]>;

const asked = new WeakMap<Api, Setup>();

/** Asks how the setup stands before the window is there to use it (B177.8.17). */
export function askSetup(api: Api): void {
  if (asked.has(api)) return;
  const asking = api.setup();
  // Whoever takes it handles a failure; nobody may.
  asking.catch(() => undefined);
  asked.set(api, asking);
}

/** The answer asked for early, once; asked again when there is none or it failed. */
export function takeSetup(api: Api): Setup {
  const early = asked.get(api);
  asked.delete(api);
  return early === undefined ? api.setup() : early.catch(() => api.setup());
}
