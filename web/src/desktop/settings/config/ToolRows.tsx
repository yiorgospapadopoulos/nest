import { useId, type ReactNode } from "react";
import { EngineMark } from "../../../ui/EngineMark.tsx";
import { useContextMenu } from "../../ui/contextMenu.tsx";
import { Menu } from "../../ui/Menu.tsx";
import type { MenuEntry } from "../../ui/menuItems.ts";
import { Helped, SettingsRow } from "../rows.tsx";
import "./config.css";

// The rows Instructions and tools shares with a project's tab: a heading that says what the
// part costs in every new chat, and a row per file, skill or server with the engines that
// read it (B177.8.9).

/** "950 tokens", "3.6k tokens". */
function tokensText(tokens: number): string {
  return tokens < 1000 ? `${String(tokens)} tokens` : `${(tokens / 1000).toFixed(1)}k tokens`;
}

export function ToolSection({
  title,
  help,
  tokens = 0,
  tools,
  children,
}: {
  title: string;
  // Shown while the pointer rests on the title.
  help?: string;
  // About what it takes of every new chat's context; 0 is not said.
  tokens?: number;
  tools?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="dks-sec" aria-labelledby={id}>
      <div className="dks-sech dkc-head">
        <h2 id={id}>
          <Helped help={help}>{title}</Helped>
        </h2>
        {tokens > 0 && <span className="dkc-about">{tokensText(tokens)}</span>}
        {tools !== undefined && <span className="dks-tools">{tools}</span>}
      </div>
      <div className="dks-rows dkc-rows">{children}</div>
    </section>
  );
}

const ENGINES = [
  ["claude", "Claude"],
  ["codex", "Codex"],
] as const;

/** The engines that read it, each in its own place so the marks line up down the page. */
function EngineMarks({ ids }: { ids: readonly string[] }) {
  const used = ENGINES.filter(([id]) => ids.includes(id)).map(([, name]) => name);
  const text = used.length === 0 ? "No engine reads it" : `Read by ${used.join(" and ")}`;
  return (
    <span className="dkc-marks" role="img" aria-label={text} title={text}>
      {ENGINES.map(([id]) => (
        <span key={id}>{ids.includes(id) && <EngineMark provider={id} size={14} />}</span>
      ))}
    </span>
  );
}

/** A file, skill or server: what it is, the engines that read it, and its menu or button. */
export function ToolRow({
  name,
  help,
  detail,
  mono = false,
  engines,
  menu,
  children,
}: {
  name: string;
  help?: string | undefined;
  detail: string;
  mono?: boolean;
  engines: readonly string[];
  // Also opens on a right click.
  menu?: () => MenuEntry[];
  children?: ReactNode;
}) {
  const context = useContextMenu(name, menu ?? (() => []));
  return (
    <div onContextMenu={menu === undefined ? undefined : context.onContextMenu}>
      <SettingsRow
        label={name}
        help={help}
        mid={
          <span className={mono ? "dkc-one mono" : "dkc-one"} title={detail}>
            {detail}
          </span>
        }
      >
        <EngineMarks ids={engines} />
        {menu !== undefined && (
          <Menu label={name} items={menu} align="end">
            {(trigger) => (
              <button
                {...trigger}
                type="button"
                className="dkc-dots"
                aria-label={`Actions for ${name}`}
              >
                <svg viewBox="0 0 13 3" aria-hidden="true">
                  <path d="M0 0h3v3H0zM5 0h3v3H5zM10 0h3v3h-3z" />
                </svg>
              </button>
            )}
          </Menu>
        )}
        {children}
      </SettingsRow>
      {context.menu}
    </div>
  );
}
