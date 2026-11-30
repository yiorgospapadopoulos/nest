import { useState } from "react";
import { useStore } from "../../../store/context.ts";
import { useApi, useBridge } from "../../context.ts";
import { Button, TextField } from "../../ui/controls.tsx";
import { folderChoice } from "./menus.ts";

/**
 * A project's folder, typed, pasted or chosen in the system's dialog, then Add: the one
 * form Settings > Add project and the tab strip's + share, so both say and do the same
 * (B173). A folder already added answers with its project; a new one is registered first.
 */
export function AddProjectForm({
  fieldClass,
  autoFocus = false,
  onAdded,
}: {
  fieldClass?: string;
  autoFocus?: boolean;
  // The project's name, and whether it was one already.
  onAdded: (name: string, existing: boolean) => void;
}) {
  const { state, actions } = useStore();
  const api = useApi();
  const bridge = useBridge();
  // Empty, so one press of Add cannot make the home folder a project (B170).
  const [path, setPath] = useState("");
  const [adding, setAdding] = useState(false);
  const empty = path.trim() === "";

  const choose = async () => {
    try {
      const chosen = await bridge.pickFolder();
      if (chosen !== null) setPath(chosen);
    } catch (error) {
      actions.toast(error instanceof Error ? error.message : "Could not open the folder dialog");
    }
  };

  const add = async () => {
    const text = path.trim();
    if (text === "" || adding) return;
    const choice = folderChoice(text, state.repos);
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

  return (
    <>
      <TextField
        label="Folder"
        placeholder="Folder"
        mono
        {...(fieldClass === undefined ? {} : { className: fieldClass })}
        autoFocus={autoFocus}
        value={path}
        onChange={setPath}
        onKeyDown={(event) => {
          if (event.key === "Enter") void add();
        }}
      />
      {bridge.native && <Button onClick={() => void choose()}>Choose…</Button>}
      <Button kind="primary" disabled={empty || adding} onClick={() => void add()}>
        Add
      </Button>
    </>
  );
}
