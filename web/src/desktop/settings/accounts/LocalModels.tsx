import { useEffect, useState } from "react";
import type { LocalApp, LocalModel, LocalServer } from "../../../api/types.ts";
import {
  localNote,
  modelDetail,
  modelState,
  removeServerMessage,
  serverLine,
  serverState,
  serverTitle,
} from "../../../screens/settings/accountText.ts";
import { useActions, useStore } from "../../../store/context.ts";
import { startLabel } from "../../../store/local.ts";
import { Fireflies } from "../../../ui/Fireflies.tsx";
import { Icon } from "../../../ui/Icon.tsx";
import { Button } from "../../ui/controls.tsx";
import { Menu } from "../../ui/Menu.tsx";
import type { MenuEntry } from "../../ui/menuItems.ts";
import { useShell } from "../../shell/context.ts";
import { SettingsListRow, SettingsSection } from "../rows.tsx";
import { Glyph, StatusLabel } from "../config/parts.tsx";
import { Confirm } from "../../sheets/Alert.tsx";
import { AddLocalSheet } from "./AddLocalSheet.tsx";
import { AccountsHeader, AccountsSymbol, MoreGlyph } from "./parts.tsx";
import { LOCAL_TONES } from "./tones.ts";

// The apps Nest can start, by the name the daemon gives a server's app.
const APPS: Record<string, LocalApp> = { "LM Studio": "lmstudio", Ollama: "ollama" };

/**
 * Settings > Accounts' local models (B106, B174), as LocalModelsSection.swift: each saved
 * server heads its models, with whether it answers, Start while it does not, Refresh models,
 * and Show models and Remove in its menu; each model under it with whether it is loaded and
 * Remove in its menu; then Add local model and a note on the engine local chats run on.
 */
export function LocalModelsSection() {
  const { state, actions } = useStore();
  // In the shell, so a chat's model list can open it too (B170).
  const shell = useShell();
  useEffect(() => {
    void actions.loadLocalModels();
  }, [actions]);
  const list = state.local.list;
  const servers = list?.servers ?? [];
  const has = servers.length > 0;
  return (
    <SettingsSection bare>
      <AccountsHeader title="Local models" mark={<AccountsSymbol name="laptop" />} />
      {has && (
        <div className="dka-rows">
          {servers.map((server) => (
            <ServerRows
              key={server.id}
              server={server}
              models={(list?.models ?? []).filter((model) => model.server_id === server.id)}
            />
          ))}
        </div>
      )}
      <div className={has ? "dka-tools" : "dka-tools first"}>
        <Button
          onClick={() => {
            shell.openAddLocal();
          }}
        >
          <Icon name="plus" />
          Add local model
        </Button>
      </div>
      {has && list !== null && <p className="dka-note">{localNote(list.engine)}</p>}
      {shell.addingLocal !== null && (
        <AddLocalSheet
          address={shell.addingLocal.address}
          onClose={() => {
            shell.closeAddLocal();
          }}
        />
      )}
    </SettingsSection>
  );
}

/** A saved server's row, then its models. */
function ServerRows({ server, models }: { server: LocalServer; models: LocalModel[] }) {
  const { state, actions } = useStore();
  const shell = useShell();
  const [removing, setRemoving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const status = serverState(server);
  const app = server.app === null ? undefined : APPS[server.app];
  const starting = app !== undefined && state.local.starting.includes(app);
  const name = serverTitle(server);
  const refresh = () => {
    setRefreshing(true);
    void actions.refreshLocalServer(server.id).then(() => {
      setRefreshing(false);
    });
  };
  return (
    <>
      <div className="dka-server">
        <SettingsListRow
          title={
            server.app === null ? (
              <span className="mono">{server.address}</span>
            ) : (
              <>
                {server.app} <span className="mono place">{server.address}</span>
              </>
            )
          }
          detail={serverLine(server)}
          trailing={
            <>
              <StatusLabel
                tone={LOCAL_TONES[status.tone]}
                label={status.label}
                hollow={!server.running}
              />
              {!server.running && app !== undefined && (
                <>
                  {starting && <Fireflies />}
                  <Button
                    disabled={starting}
                    onClick={() => {
                      void actions.startLocalServer(app);
                    }}
                  >
                    {startLabel(app)}
                  </Button>
                </>
              )}
              {refreshing && <Fireflies />}
              <Button
                aria-label={`Refresh models of ${name}`}
                disabled={!server.running || refreshing}
                onClick={refresh}
              >
                Refresh models
              </Button>
              <RowMenu
                name={name}
                items={[
                  {
                    title: "Show models",
                    disabled: !server.running,
                    onSelect: () => {
                      shell.openAddLocal(server.address);
                    },
                  },
                  {
                    title: "Remove",
                    danger: true,
                    onSelect: () => {
                      setRemoving(true);
                    },
                  },
                ]}
              />
            </>
          }
        />
      </div>
      {models.map((model) => (
        <LocalModelRow key={model.id} model={model} />
      ))}
      {removing && (
        <Confirm
          title={`Remove ${name}?`}
          message={removeServerMessage(server)}
          action="Remove"
          destructive
          onConfirm={() => void actions.removeLocalServer(server.id)}
          onClose={() => {
            setRemoving(false);
          }}
        />
      )}
    </>
  );
}

function LocalModelRow({ model }: { model: LocalModel }) {
  const actions = useActions();
  const [removing, setRemoving] = useState(false);
  const status = modelState(model);
  return (
    <div
      className={model.running ? "dka-model" : "dka-model off"}
      title={model.weak_reason ?? undefined}
    >
      <SettingsListRow
        title={model.name}
        detail={modelDetail(model)}
        warning={model.memory_warning}
        leading={
          <span className="dks-badge" aria-hidden="true">
            <Glyph name="chip" />
          </span>
        }
        trailing={
          <>
            {status !== null && (
              <StatusLabel
                tone={LOCAL_TONES[status.tone]}
                label={status.label}
                hollow={status.tone !== "ok"}
              />
            )}
            <RowMenu
              name={model.name}
              items={[
                {
                  title: "Remove",
                  danger: true,
                  onSelect: () => {
                    setRemoving(true);
                  },
                },
              ]}
            />
          </>
        }
      />
      {removing && (
        <Confirm
          title={`Remove ${model.name}?`}
          message="Chats on it keep their history; choose another model to go on with them."
          action="Remove"
          destructive
          onConfirm={() => void actions.removeLocalModel(model.id)}
          onClose={() => {
            setRemoving(false);
          }}
        />
      )}
    </div>
  );
}

/** A row's "more" menu. */
function RowMenu({ name, items }: { name: string; items: MenuEntry[] }) {
  return (
    <Menu label={`Actions for ${name}`} align="end" items={items}>
      {(trigger) => (
        <button
          {...trigger}
          type="button"
          className="dka-menu"
          aria-label={`Actions for ${name}`}
          title="More"
        >
          <MoreGlyph />
        </button>
      )}
    </Menu>
  );
}
