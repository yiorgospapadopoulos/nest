import { useState, type ReactNode } from "react";
import type { LocalApp, LocalModel, LocalServer, UsagePeriod } from "../../../api/types.ts";
import { sizeText } from "../../../format.ts";
import {
  localEngineName,
  localNote,
  modelDetail,
  modelState,
  removeServerMessage,
  serverLine,
  serverTitle,
} from "../../../screens/settings/accountText.ts";
import { localModelTokens } from "../../../screens/settings/weekTokens.ts";
import { useActions, useStore } from "../../../store/context.ts";
import { startLabel } from "../../../store/local.ts";
import { EngineMark } from "../../../ui/EngineMark.tsx";
import { Fireflies } from "../../../ui/Fireflies.tsx";
import { Confirm } from "../../sheets/Alert.tsx";
import { useShell } from "../../shell/context.ts";
import { Button } from "../../ui/controls.tsx";
import { AddButton, Helped, WarningLine } from "../rows.tsx";
import { AddLocalSheet } from "./AddLocalSheet.tsx";
import { AccountsSection, RowMenu, WeekTokens } from "./parts.tsx";

// The apps Nest can start, by the name the daemon gives a server's app.
const APPS: Record<string, LocalApp> = { "LM Studio": "lmstudio", Ollama: "ollama" };

/**
 * Settings > Accounts' local models (B106, B174): each saved server heads its models, with
 * Start while it does not answer; each model under it with the week's tokens and its size on disk.
 */
export function LocalModelsSection({ week }: { week: UsagePeriod | null }) {
  const { state } = useStore();
  // In the shell, so a chat's model list can open it too (B170).
  const shell = useShell();
  const list = state.local.list;
  const models = list?.models ?? [];
  const servers = list?.servers ?? [];
  return (
    <AccountsSection
      title="Local models"
      note={
        list !== null &&
        servers.length > 0 && (
          <small>
            <Helped help={localNote(list.engine)}>run on {localEngineName(list.engine)}</Helped>
          </small>
        )
      }
      tools={
        <AddButton
          title="Add local model"
          onClick={() => {
            shell.openAddLocal();
          }}
        />
      }
    >
      {servers.map((server) => (
        <ServerRows key={server.id} server={server}>
          {models
            .filter((model) => model.server_id === server.id)
            .map((model) => (
              <LocalModelRow key={model.id} model={model} week={week} />
            ))}
        </ServerRows>
      ))}
      {shell.addingLocal !== null && (
        <AddLocalSheet
          address={shell.addingLocal.address}
          onClose={() => {
            shell.closeAddLocal();
          }}
        />
      )}
    </AccountsSection>
  );
}

/** A saved server's row, then its models. */
function ServerRows({ server, children }: { server: LocalServer; children: ReactNode }) {
  const { state, actions } = useStore();
  const shell = useShell();
  const [removing, setRemoving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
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
      <div className="dka-r wide">
        <span className="dka-name in">
          <EngineMark provider="local" size={14} />
          <Helped help={serverLine(server)}>{name}</Helped>
          {server.app !== null && <small>{server.address}</small>}
        </span>
        <span className="dka-end">
          {(starting || refreshing) && <Fireflies />}
          {server.running ? (
            <span className="dka-run">Running</span>
          ) : app === undefined ? (
            <span>Not running</span>
          ) : (
            <Button
              aria-label={startLabel(app)}
              disabled={starting}
              onClick={() => {
                void actions.startLocalServer(app);
              }}
            >
              Start
            </Button>
          )}
          <RowMenu
            name={name}
            items={[
              {
                title: "Refresh models",
                disabled: !server.running || refreshing,
                onSelect: refresh,
              },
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
        </span>
      </div>
      {children}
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

function LocalModelRow({ model, week }: { model: LocalModel; week: UsagePeriod | null }) {
  const actions = useActions();
  const [removing, setRemoving] = useState(false);
  const status = modelState(model);
  const about = [status?.label, modelDetail(model)].filter((part) => part != null).join(", ");
  const size = model.size ?? null;
  const weak = model.running && model.tools !== "good" ? (status?.label ?? null) : null;
  return (
    <div className={model.running ? "dka-r" : "dka-r off"}>
      <span className="dka-name sub">
        <Helped help={about === "" ? undefined : about}>{model.name}</Helped>
      </span>
      <WeekTokens count={week === null ? null : localModelTokens(week, model.name)} />
      <span>{size !== null && sizeText(size)}</span>
      <span className="dka-end">
        {weak !== null ? (
          <Helped help={model.weak_reason ?? undefined}>
            <WarningLine text={weak} />
          </Helped>
        ) : (
          model.memory_warning !== null && (
            <Helped help={model.memory_warning}>
              <WarningLine text="Takes much memory" />
            </Helped>
          )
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
      </span>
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
