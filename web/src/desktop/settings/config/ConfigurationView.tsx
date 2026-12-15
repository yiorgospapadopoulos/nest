import { useCallback, useEffect, useState, type ReactNode } from "react";
import type {
  ConfigurationPage,
  Connector,
  CopyPreview,
  EngineItem,
  EngineSection,
  SharedServer,
  SkillItem,
} from "../../../api/types.ts";
import {
  copyTitle,
  fixedCaption,
  itemTitle,
  missingNote,
  NEW_SERVER,
  rulesElsewhere,
  serverForm,
  showsCodexSwitch,
  shownSkills,
  skillDetail,
  skillsToggle,
  skillTag,
} from "../../../screens/settings/configText.ts";
import { useActions, useStore } from "../../../store/context.ts";
import { EngineMark } from "../../../ui/EngineMark.tsx";
import { Fireflies } from "../../../ui/Fireflies.tsx";
import { Confirm } from "../../sheets/Alert.tsx";
import { SheetFrame } from "../../sheets/SheetFrame.tsx";
import { Button, Toggle } from "../../ui/controls.tsx";
import { separator, type MenuEntry } from "../../ui/menuItems.ts";
import { HeaderTools } from "../header.tsx";
import { AddButton, Helped, Note, SettingsRow, Value } from "../rows.tsx";
import { BrowseSection, ClaudePluginRows, MarketplacesSection } from "./ClaudePlugins.tsx";
import { CodexBrowse, CodexMarketplaces, CodexPluginRows } from "./CodexPlugins.tsx";
import { useCodexPlugins } from "./codexState.ts";
import { ConnectorsList } from "./Connectors.tsx";
import { needsSignIn } from "./connectorState.ts";
import { CopySheet, type CopyDone } from "./CopySheet.tsx";
import { useConfigModals } from "./modals.ts";
import { ToolRow, ToolSection } from "./ToolRows.tsx";
import { fileName, shortPath, useOpenPath, useSettingsChange } from "./util.ts";

const SHARED_SWITCHES = [
  ["instructions", "Instructions"],
  ["skills", "Skills"],
  ["mcp_servers", "MCP servers"],
] as const;

// About how many characters of text make a token.
const TOKEN_CHARACTERS = 4;

/**
 * Settings > Instructions and tools (B97): what the agents read. The shared instructions,
 * skills and MCP servers on top, with what they cost in every new chat, then each signed-in
 * engine's own. The engines' own files are the only source of truth; the page follows them
 * live.
 */
export function ConfigurationView() {
  const { state, actions } = useStore();
  const page = state.settings.configuration;
  const [copy, setCopy] = useState<{ engine: EngineSection; preview: CopyPreview } | null>(null);
  const [done, setDone] = useState<CopyDone | null>(null);
  const change = useSettingsChange();
  const local = state.local.list;
  const signInOptional = local !== null && (local.local_only || local.models.length > 0);

  useEffect(() => {
    void actions.loadConfiguration();
  }, [actions]);

  const startCopy = (engine: EngineSection) => {
    change("Could not read what the copy would do", async () => {
      const preview = await actions.copyPreview(engine.id);
      if (preview === null) return;
      setDone(null);
      setCopy({ engine, preview });
    });
  };

  return (
    <>
      <HeaderTools>
        <span className="dkc-about">The same files Claude Code and Codex use in a terminal</span>
      </HeaderTools>
      {page === null ? (
        <div className="dkc-loading">
          <Fireflies />
        </div>
      ) : (
        <>
          <SharedSections page={page} />
          {page.engines.map((engine) => (
            <EnginePart
              key={engine.id}
              engine={engine}
              done={done?.engine === engine.id ? done : null}
              onCopy={() => {
                startCopy(engine);
              }}
              onUndone={() => {
                setDone(null);
              }}
            />
          ))}
        </>
      )}
      {!signInOptional && <Note>Other engines appear here once you sign in</Note>}
      {copy !== null && (
        <CopySheet
          engine={copy.engine}
          preview={copy.preview}
          onDone={(finished) => {
            setDone(finished);
            setCopy(null);
          }}
          onClose={() => {
            setCopy(null);
          }}
        />
      )}
    </>
  );
}

/** About how many tokens a text of this length takes. */
const tokensOf = (characters: number) => Math.round(characters / TOKEN_CHARACTERS);

function SharedSections({ page }: { page: ConfigurationPage }) {
  const modals = useConfigModals();
  const { instructions, skills, mcp_servers: servers } = page.shared;
  const holder = rulesElsewhere(page);
  const codexIn = page.engines.some((e) => e.id === "codex");
  const [showAll, setShowAll] = useState(false);
  const toggle = skillsToggle(skills.items.length, showAll);
  const openPath = useOpenPath();
  const lines = instructions.lines;
  return (
    <>
      <ToolSection
        title="Instructions"
        tokens={tokensOf(instructions.characters ?? 0)}
        tools={
          <Button
            aria-label="Edit Instructions"
            onClick={() => {
              modals.edit({
                path: instructions.path,
                title: "Instructions",
                note: "used by Claude and Codex",
              });
            }}
          >
            Edit
          </Button>
        }
      >
        <ToolRow
          name={fileName(instructions.path)}
          help={`${shortPath(instructions.path)}. Read by Codex as it is; Claude's CLAUDE.md imports it.`}
          detail={
            holder !== null
              ? `Empty, your rules are in ${holder.name}'s CLAUDE.md`
              : lines === undefined
                ? ""
                : lines === 1
                  ? "1 line"
                  : `${String(lines)} lines`
          }
          engines={page.engines.filter((e) => e.uses_shared.instructions.on).map((e) => e.id)}
        />
      </ToolSection>
      <ToolSection
        title="Skills"
        tokens={tokensOf(
          skills.items.reduce(
            (sum, skill) => sum + skill.name.length + (skill.description ?? "").length,
            0,
          ),
        )}
        tools={
          <>
            {openPath !== null && (
              <Button
                kind="plain"
                title={shortPath(skills.folder)}
                onClick={() => {
                  openPath(skills.folder, false, true);
                }}
              >
                Open folder
              </Button>
            )}
            <AddButton
              title="New skill"
              onClick={() => {
                modals.form({ skill: { repo: null, folder: skills.folder } });
              }}
            />
          </>
        }
      >
        {shownSkills(skills.items, showAll).map((skill) => (
          <SkillRow key={skill.path} skill={skill} codexIn={codexIn} />
        ))}
        {toggle !== null && (
          <SettingsRow
            label={
              <button
                type="button"
                className="dkc-toggle"
                onClick={() => {
                  setShowAll(!showAll);
                }}
              >
                {toggle}
              </button>
            }
          />
        )}
      </ToolSection>
      <ToolSection
        title="MCP servers"
        tools={
          <AddButton
            title="Add server"
            onClick={() => {
              modals.form({ server: NEW_SERVER, isNew: true, repo: null });
            }}
          />
        }
      >
        {servers.map((server) => (
          <ServerRow key={server.name} server={server} />
        ))}
      </ToolSection>
    </>
  );
}

/** The engines that load a shared skill. */
function skillEngines(skill: SkillItem): string[] {
  if (skill.source === "engine_only") return [skill.engine ?? "codex"];
  return skill.codex_enabled === true ? ["claude", "codex"] : ["claude"];
}

function SkillRow({ skill, codexIn }: { skill: SkillItem; codexIn: boolean }) {
  const actions = useActions();
  const modals = useConfigModals();
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const openPath = useOpenPath();
  const refused = codexIn ? skill.codex_error : null;
  const enabled = skill.codex_enabled === true;
  const menu = (): MenuEntry[] => [
    { type: "section", title: skillTag(skill) },
    ...(skill.source === "engine_only"
      ? [
          {
            title: "Make shared",
            disabled: busy,
            onSelect: () => {
              setBusy(true);
              void actions.makeSkillShared(skill.name).finally(() => {
                setBusy(false);
              });
            },
          },
        ]
      : [
          {
            title: skill.read_only ? "Read only" : "Edit",
            disabled: skill.read_only,
            onSelect: () => {
              modals.edit({ path: skill.path, title: skill.name, note: "skill" });
            },
          },
        ]),
    ...(codexIn && showsCodexSwitch(skill)
      ? [
          {
            title: "Load in Codex",
            checked: enabled,
            ...(refused === null ? {} : { detail: refused, warns: true }),
            onSelect: () => void actions.setCodexSkill(skill.name, !enabled),
          },
        ]
      : []),
    ...(openPath === null
      ? []
      : [
          {
            title: "Show in Files",
            onSelect: () => {
              openPath(skill.path, true);
            },
          },
        ]),
    ...(skill.source === "yours"
      ? [
          separator,
          {
            title: `Remove ${skill.name}`,
            danger: true,
            onSelect: () => {
              setRemoving(true);
            },
          },
        ]
      : []),
  ];
  return (
    <>
      <ToolRow
        name={skill.name}
        help={refused === null ? skillTag(skill) : `Not loaded by Codex: ${refused}`}
        detail={skillDetail(skill)}
        engines={skillEngines(skill)}
        menu={menu}
      />
      {removing && (
        <Confirm
          title={`Remove ${skill.name}?`}
          message="Its folder is removed from the shared skills, for every engine."
          action="Remove"
          destructive
          onConfirm={() => void actions.deleteSkill(skill.name)}
          onClose={() => {
            setRemoving(false);
          }}
        />
      )}
    </>
  );
}

function ServerRow({ server }: { server: SharedServer }) {
  const actions = useActions();
  const modals = useConfigModals();
  const edit = () => {
    void actions.mcpServer(server.name).then((spec) => {
      if (spec !== null) {
        modals.form({ server: serverForm(server.name, spec), isNew: false, repo: null });
      }
    });
  };
  return (
    <ToolRow
      name={server.name}
      help={
        server.convertible ? undefined : `Claude only: ${server.reason ?? "Codex cannot use it"}`
      }
      detail={server.summary}
      mono
      engines={server.convertible ? server.engines : ["claude"]}
      menu={() => [{ title: "Edit", onSelect: edit }]}
    />
  );
}

/** "2.1.163", with the product's name where the engine is called something else. */
function versionText(engine: EngineSection): string {
  const version = engine.bundled_version ?? "";
  return engine.id === "claude" ? `Claude Code ${version}`.trim() : version;
}

/** Nest brings the engine itself; a CLI found on this computer is named too. */
function versionHelp({ standalone }: EngineSection): string {
  if (standalone === null) return "Bundled with Nest";
  const version = standalone.version === null ? "" : ` ${standalone.version}`;
  return `Bundled with Nest. Also on this computer: ${shortPath(standalone.path)}${version}`;
}

/** An engine's own setup: what it takes from Shared, its plugins, connectors and files. */
function EnginePart({
  engine,
  done,
  onCopy,
  onUndone,
}: {
  engine: EngineSection;
  done: CopyDone | null;
  onCopy: () => void;
  onUndone: () => void;
}) {
  const actions = useActions();
  const missing = missingNote(engine.missing_from_shared);
  const item = (kind: EngineItem["kind"]) => engine.items.find((i) => i.kind === kind);
  return (
    <section className="dks-sec" aria-label={engine.name}>
      <div className="dks-sech">
        <EngineMark provider={engine.id} size={16} />
        <h2>
          <Helped help={engine.account ?? undefined}>{engine.name}</Helped>
        </h2>
        <span className="dkc-about">
          <Helped help={versionHelp(engine)}>{versionText(engine)}</Helped>
        </span>
        <span className="dks-tools">
          <Value text={shortPath(engine.config_folder)} mono />
        </span>
      </div>
      <div className="dks-rows dkc-rows">
        <UsesShared engine={engine} />
        {missing !== null && (
          <SettingsRow
            label="Not in Shared yet"
            mid={<span className="dkc-one">{missing.replace("Not in Shared yet: ", "")}</span>}
          >
            <Button aria-label={copyTitle(engine.name)} onClick={onCopy}>
              Copy to Shared
            </Button>
          </SettingsRow>
        )}
        {done !== null && (
          <SettingsRow
            label={missing === null ? `Shared matches ${engine.name}` : "Copied to Shared"}
            mid={<span role="status">{done.summary}</span>}
          >
            <Button
              onClick={() =>
                void actions.undoCopy(done.undoId).then((undone) => {
                  if (undone) onUndone();
                })
              }
            >
              Undo
            </Button>
          </SettingsRow>
        )}
        {item("plugins") !== undefined &&
          (engine.id === "claude" ? <ClaudePlugins /> : <CodexPlugins />)}
        {item("connectors") !== undefined && <ConnectorsRow />}
        <FilesRow engine={engine} />
      </div>
    </section>
  );
}

function UsesShared({ engine }: { engine: EngineSection }) {
  const actions = useActions();
  const [busy, setBusy] = useState<string[]>([]);
  return (
    <SettingsRow
      label="Uses shared"
      mid={
        <span className="dkc-uses">
          {SHARED_SWITCHES.map(([item, title]) => {
            const value = engine.uses_shared[item];
            const fixed = value.fixed ? fixedCaption(engine.id, item) : null;
            return (
              <span key={item} className="dkc-use">
                <Toggle
                  checked={value.on}
                  label={`${engine.name} uses shared ${title}`}
                  disabled={value.fixed || busy.includes(item)}
                  onChange={(on) => {
                    setBusy((before) => [...before, item]);
                    void actions.setUsesShared(engine.id, item, on).finally(() => {
                      setBusy((before) => before.filter((b) => b !== item));
                    });
                  }}
                />
                <Helped help={fixed ?? undefined}>{title}</Helped>
              </span>
            );
          })}
        </span>
      }
    />
  );
}

type PluginSheet = "installed" | "browse" | "markets";

const PLUGIN_SHEETS: Record<PluginSheet, string> = {
  installed: "plugins",
  browse: "plugins to install",
  markets: "marketplaces",
};

/** The installed plugins by name, opening their list; Browse and Marketplaces beside them. */
function PluginsRow({
  engine,
  names,
  markets,
  sheets,
}: {
  engine: string;
  // Null until they are read.
  names: string[] | null;
  markets: number;
  sheets: Record<PluginSheet, ReactNode>;
}) {
  const [open, setOpen] = useState<PluginSheet | null>(null);
  const close = useCallback(() => {
    setOpen(null);
  }, []);
  return (
    <>
      <SettingsRow
        label="Plugins"
        mid={
          names === null || names.length === 0 ? (
            names !== null && "None"
          ) : (
            <button
              type="button"
              className="dkc-one dkc-open"
              aria-label={`${engine}'s plugins`}
              onClick={() => {
                setOpen("installed");
              }}
            >
              {names.join(", ")}
            </button>
          )
        }
      >
        <Button
          kind="plain"
          onClick={() => {
            setOpen("markets");
          }}
        >
          {markets > 0 ? `Marketplaces ${String(markets)}` : "Marketplaces"}
        </Button>
        <Button
          aria-label={`Browse ${engine}'s plugins`}
          onClick={() => {
            setOpen("browse");
          }}
        >
          Browse
        </Button>
      </SettingsRow>
      {open !== null && (
        <SheetFrame title={`${engine}'s ${PLUGIN_SHEETS[open]}`} onClose={close}>
          {sheets[open]}
        </SheetFrame>
      )}
    </>
  );
}

function ClaudePlugins() {
  const { state, actions } = useStore();
  const { plugins, marketplaces } = state.settings;
  const unread = plugins === null || marketplaces === null;
  useEffect(() => {
    if (unread) void actions.loadExtensions();
  }, [actions, unread]);
  return (
    <PluginsRow
      engine="Claude"
      names={plugins?.map((plugin) => plugin.name) ?? null}
      markets={marketplaces?.length ?? 0}
      sheets={{
        installed: <ClaudePluginRows />,
        browse: <BrowseSection />,
        markets: <MarketplacesSection />,
      }}
    />
  );
}

function CodexPlugins() {
  const codex = useCodexPlugins();
  return (
    <PluginsRow
      engine="Codex"
      names={codex.plugins?.filter((p) => p.installed).map((p) => p.name) ?? null}
      markets={codex.marketplaces.length}
      sheets={{
        installed: <CodexPluginRows codex={codex} />,
        browse: <CodexBrowse codex={codex} />,
        markets: <CodexMarketplaces codex={codex} />,
      }}
    />
  );
}

// How many connectors the row names; its sheet has all of them.
const CONNECTORS_SHOWN = 4;

const troubled = (c: Connector) => needsSignIn(c) || c.status === "failed";

const connectorText = (c: Connector) =>
  needsSignIn(c)
    ? `${c.display_name} needs sign-in`
    : c.status === "failed"
      ? `${c.display_name} failed`
      : c.display_name;

/** Claude's connectors with their state, those that need the user first when they are many. */
function ConnectorsRow() {
  const { state, actions } = useStore();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    void actions.loadConnectors();
  }, [actions]);
  const all = state.connectors ?? [];
  const ranked =
    all.length > CONNECTORS_SHOWN
      ? [...all].sort((a, b) => Number(troubled(b)) - Number(troubled(a)))
      : all;
  const more = all.length - CONNECTORS_SHOWN;
  return (
    <>
      <SettingsRow
        label="Connectors"
        mid={
          <button
            type="button"
            className="dkc-open dkc-dots-row"
            aria-label="Connectors"
            onClick={() => {
              setOpen(true);
            }}
          >
            {all.length === 0 && "None yet"}
            {ranked.slice(0, CONNECTORS_SHOWN).map((connector) => (
              <span key={connector.name}>
                <i
                  className={
                    connector.status === "failed"
                      ? "bad"
                      : connector.status === "connected"
                        ? "ok"
                        : undefined
                  }
                />
                {connectorText(connector)}
              </span>
            ))}
            {more > 0 && <span>and {more} more</span>}
          </button>
        }
      />
      {open && (
        <SheetFrame
          title="Connectors"
          onClose={() => {
            setOpen(false);
          }}
        >
          <ConnectorsList />
        </SheetFrame>
      )}
    </>
  );
}

/** The engine's own files: each opens in the editor, or its folder in the file manager. */
function FilesRow({ engine }: { engine: EngineSection }) {
  const modals = useConfigModals();
  const openPath = useOpenPath();
  const files = engine.items.filter((i) => i.kind !== "plugins" && i.kind !== "connectors");
  if (files.length === 0) return null;
  return (
    <SettingsRow
      label="Files"
      mid={
        <span className="dkc-files">
          {files.map((item) => {
            // Codex's settings file is known by its name.
            const title =
              item.kind === "settings" && engine.id !== "claude" && item.path !== null
                ? fileName(item.path)
                : itemTitle(item.kind);
            const text = (
              <>
                {title}
                {item.count !== null && <b>{item.count}</b>}
              </>
            );
            const { path } = item;
            const help = [path === null ? null : shortPath(path), item.detail]
              .filter((part) => part !== null && part !== "")
              .join(", ");
            if (path === null || (item.folder && openPath === null)) {
              return (
                <span key={item.kind} title={help}>
                  {text}
                </span>
              );
            }
            return (
              <button
                key={item.kind}
                type="button"
                className="dkc-open"
                title={help}
                onClick={() => {
                  if (item.folder) openPath?.(path);
                  else modals.edit({ path, title, note: `${engine.name} only` });
                }}
              >
                {text}
              </button>
            );
          })}
        </span>
      }
    />
  );
}
