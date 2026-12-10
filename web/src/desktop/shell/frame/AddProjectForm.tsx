import { useState } from "react";
import { useBridge } from "../../context.ts";
import { Button, TextField } from "../../ui/controls.tsx";
import { useAddFolder, usePickFolder } from "./addFolder.ts";

/**
 * A project's folder, typed, pasted or chosen in the system's dialog, then Add: Settings >
 * Add project, and the tab strip's + in a browser, which has no folder dialog (B173).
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
  const bridge = useBridge();
  const pick = usePickFolder();
  const { adding, add } = useAddFolder(onAdded);
  // Empty, so one press of Add cannot make the home folder a project (B170).
  const [path, setPath] = useState("");
  const typed = path.trim();

  const choose = async () => {
    const chosen = await pick();
    if (chosen !== null) setPath(chosen);
  };
  const submit = () => {
    if (typed !== "" && !adding) void add(typed);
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
          if (event.key === "Enter") submit();
        }}
      />
      {bridge.native && <Button onClick={() => void choose()}>Choose…</Button>}
      <Button kind="primary" disabled={typed === "" || adding} onClick={submit}>
        Add
      </Button>
    </>
  );
}
