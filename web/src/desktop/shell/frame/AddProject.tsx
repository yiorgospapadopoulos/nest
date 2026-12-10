import { useRef, useState, type ReactNode } from "react";
import { useStore } from "../../../store/context.ts";
import { GENERAL } from "../../../store/general.ts";
import { Icon } from "../../../ui/Icon.tsx";
import { Popover } from "../../ui/Popover.tsx";
import { ProjectMark } from "../bits.tsx";
import { useBridge } from "../../context.ts";
import { useShell } from "../context.ts";
import { useAddFolder, usePickFolder } from "./addFolder.ts";
import { AddProjectForm } from "./AddProjectForm.tsx";
import { addProjectRows } from "./menus.ts";

/**
 * The strip's + and its popover, as the Mac's AddProjectPopover: General, the projects not
 * open with their folders, then Add project…, which opens the system's folder dialog and
 * the picked folder as a project (registering it first when it is new). A browser has no
 * such dialog, so there the row turns into Settings > Add project's form.
 */
export function AddProjectButton() {
  const { state } = useStore();
  const shell = useShell();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // The folder form, in place of the row that opened it.
  const [typing, setTyping] = useState(false);
  const bridge = useBridge();
  const pick = usePickFolder();
  const { generalDetail, closed } = addProjectRows(shell.desk.tabs.open, state.repos);
  const close = () => {
    setOpen(false);
    setTyping(false);
  };
  const choose = (name: string) => {
    close();
    shell.openProject(name);
  };
  const { add } = useAddFolder(choose);
  const addProject = async () => {
    if (!bridge.native) {
      setTyping(true);
      return;
    }
    close();
    const folder = await pick();
    if (folder !== null) await add(folder);
  };
  return (
    <>
      <button
        ref={button}
        className="dk-ticon"
        aria-label="Open another project"
        title="Open another project"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (open) close();
          else setOpen(true);
        }}
      >
        <Icon name="plus" />
      </button>
      {open && (
        <Popover
          anchor={button}
          label="Open another project"
          align="start"
          className="fr-add"
          onClose={close}
        >
          <Row
            icon={<Icon name="chat" />}
            title="General"
            detail={generalDetail}
            onClick={() => {
              choose(GENERAL);
            }}
          />
          <hr />
          <h3>Open a project</h3>
          {closed.map((repo) => (
            <Row
              key={repo.name}
              icon={<ProjectMark name={repo.name} repo={repo} />}
              title={repo.name}
              detail={repo.path}
              path
              onClick={() => {
                choose(repo.name);
              }}
            />
          ))}
          {closed.length > 0 && <hr />}
          {typing ? (
            <div className="fr-addform">
              <AddProjectForm autoFocus onAdded={choose} />
            </div>
          ) : (
            <Row
              icon={<Icon name="folder" />}
              title="Add project…"
              onClick={() => void addProject()}
            />
          )}
        </Popover>
      )}
    </>
  );
}

interface RowProps {
  icon: ReactNode;
  title: string;
  detail?: string;
  // A folder path, in the code font.
  path?: boolean;
  onClick: () => void;
}

function Row({ icon, title, detail, path = false, onClick }: RowProps) {
  return (
    <button className="fr-addrow" onClick={onClick}>
      <span className="fr-addi">{icon}</span>
      <span className="fr-addt">
        <span>{title}</span>
        {detail !== undefined && (
          <small className={path ? "path" : undefined} title={path ? detail : undefined}>
            {path ? middle(detail) : detail}
          </small>
        )}
      </span>
    </button>
  );
}

// About what fits the popover's 280 px in the code font.
const PATH_ROOM = 42;

/** A long path shortened in the middle, as the Mac truncates it. */
function middle(text: string): string {
  if (text.length <= PATH_ROOM) return text;
  const head = Math.floor((PATH_ROOM - 1) / 3);
  return `${text.slice(0, head)}…${text.slice(text.length - (PATH_ROOM - 1 - head))}`;
}
