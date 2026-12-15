import type { OutsideAccess, OutsideClient, OutsideClientKind } from "../../../api/types.ts";
import {
  ACCESS_CHOICES,
  accessLabel,
  clientHelp,
  commandLine,
  useTerminalAgents,
} from "../../../screens/settings/terminalAgents.ts";
import { EngineMark } from "../../../ui/EngineMark.tsx";
import { Compare } from "../../../ui/plots/Plots.tsx";
import { useCopy } from "../../setup/useCopy.ts";
import type { MenuEntry } from "../../ui/menuItems.ts";
import { Button } from "../../ui/controls.tsx";
import { shortPath } from "../config/util.ts";
import { Dropdown, Note, SettingsRow, SettingsSection, Value } from "../rows.tsx";
import "../parts3/parts3.css";

// The engine whose mark a client carries; the others get the terminal's.
const MARKS: Partial<Record<OutsideClientKind, string>> = {
  claude_code: "claude",
  codex: "codex",
};

const LEVELS = [
  { label: "Chats", values: ["reads", "reads", "reads"] },
  { label: "Messages", values: ["no", "sends", "sends"] },
  { label: "New chats", values: ["no", "no", "starts"] },
  { label: "Pixies", values: ["no", "no", "calls"] },
];

/**
 * Other apps (B151): Claude Code, Codex, other AI apps and the `nest` command, each off or
 * with its own level of access to Nest's chats.
 */
export function AppsPage() {
  const { clients, busy, set } = useTerminalAgents();
  if (clients === null) {
    return (
      <SettingsSection>
        <Note>Loading</Note>
      </SettingsSection>
    );
  }
  return (
    <>
      <SettingsSection title="Who can reach Nest" bare>
        <div className="dks-rows dks3-apps">
          {clients.map((client) => (
            <ClientRow
              key={client.kind}
              client={client}
              busy={busy === client.kind}
              onSet={(access) => void set(client.kind, access)}
            />
          ))}
        </div>
      </SettingsSection>
      <SettingsSection title="Access levels">
        <div className="dks3-levels">
          <Compare choices={ACCESS_CHOICES} rows={LEVELS} />
        </div>
      </SettingsSection>
    </>
  );
}

function ClientRow({
  client,
  busy,
  onSet,
}: {
  client: OutsideClient;
  busy: boolean;
  onSet: (access: OutsideAccess | null) => void;
}) {
  const shell = client.kind === "shell";
  const line = client.on || shell ? commandLine(client) : null;
  const access = client.on ? client.access : null;
  const items = (): MenuEntry[] => [
    { type: "section", title: "Access" },
    {
      title: "Off",
      checked: !client.on,
      onSelect: () => {
        if (client.on) onSet(null);
      },
    },
    ...ACCESS_CHOICES.map((choice) => ({
      title: choice.label,
      detail: choice.detail,
      checked: choice.value === access,
      onSelect: () => {
        onSet(choice.value);
      },
    })),
  ];
  return (
    <SettingsRow
      label={client.label}
      help={clientHelp(client.kind)}
      leading={<EngineMark provider={MARKS[client.kind] ?? "terminal"} size={14} />}
      caption={line === null ? undefined : shell ? "Installed at" : "Line to run"}
      mid={
        line === null ? undefined : shell ? (
          <Value text={shortPath(line)} mono />
        ) : (
          <Run line={line} />
        )
      }
    >
      <Dropdown
        label={`${client.label} access`}
        title={accessLabel(access)}
        items={items}
        disabled={busy}
      />
    </SettingsRow>
  );
}

/** The line to give another app, with Copy. */
function Run({ line }: { line: string }) {
  const { copied, copy } = useCopy(line);
  return (
    <span className="dks3-run">
      <Value text={line} mono />
      <Button onClick={copy}>{copied ? "Copied" : "Copy"}</Button>
    </span>
  );
}
