import { useState } from "react";
import { useActions, useStore } from "../../../store/context.ts";
import { useApi, useBridge } from "../../context.ts";
import { folderChoice } from "./menus.ts";

/**
 * Makes a folder a project: one already added answers with its project, a new one is
 * registered first. For the tab strip's + and Settings > Add project alike.
 */
export function useAddFolder(
  // The project's name, and whether it was one already.
  onAdded: (name: string, existing: boolean) => void,
): { adding: boolean; add: (path: string) => Promise<void> } {
  const { state, actions } = useStore();
  const api = useApi();
  const [adding, setAdding] = useState(false);

  const add = async (path: string) => {
    const choice = folderChoice(path, state.repos);
    if ("open" in choice) {
      onAdded(choice.open, true);
      return;
    }
    setAdding(true);
    try {
      const added = await api.registerRepo(choice.register);
      await actions.refreshRepo(added.name);
      onAdded(added.name, false);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Something went wrong";
      actions.toast(`Could not add the project: ${reason}`, "error");
    } finally {
      setAdding(false);
    }
  };
  return { adding, add };
}

/** The system's folder dialog; null when cancelled, or when it could not open (a toast). */
export function usePickFolder(): () => Promise<string | null> {
  const actions = useActions();
  const bridge = useBridge();
  return async () => {
    try {
      return await bridge.pickFolder();
    } catch (error) {
      actions.toast(error instanceof Error ? error.message : "Could not open the folder dialog");
      return null;
    }
  };
}
