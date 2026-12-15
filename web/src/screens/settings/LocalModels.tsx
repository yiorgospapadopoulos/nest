import { Fragment, useState } from "react";
import type {
  LocalApp,
  LocalEngine,
  LocalModel,
  LocalServer,
  UsagePeriod,
} from "../../api/types.ts";
import { sizeText, tokens } from "../../format.ts";
import { useActions, useStore } from "../../store/context.ts";
import { LOCAL_ENGINE_TITLE, startLabel } from "../../store/local.ts";
import { Icon } from "../../ui/Icon.tsx";
import { ActionSheet } from "../../ui/Sheet.tsx";
import { ChoiceSheet } from "../pixies/ChoiceSheet.tsx";
import { Confirm } from "../pixies/Confirm.tsx";
import {
  localEngineName,
  modelDetail,
  modelState,
  removeServerMessage,
  serverLine,
  serverState,
  serverTitle,
} from "./accountText.ts";
import { AddLocalModel } from "./AddLocalModel.tsx";
import { Loading, Section, Status } from "./rows.tsx";
import { localModelTokens } from "./weekTokens.ts";

const ENGINES: LocalEngine[] = ["claude", "codex"];

// The apps Nest can start, by the label the daemon gives a server's app.
const APPS: Record<string, LocalApp> = { "LM Studio": "lmstudio", Ollama: "ollama" };

/**
 * Settings > Accounts' local models (B106, D129, B174): each saved server heads its models,
 * tapped for Start, Refresh models, Show models and Remove; each model under it, tapped for
 * Remove; the engine local chats run on; Add local model.
 */
export function LocalModels({ week }: { week: UsagePeriod | null }) {
  const { state, actions } = useStore();
  const [model, setModel] = useState<LocalModel | null>(null);
  const [server, setServer] = useState<LocalServer | null>(null);
  const [choosing, setChoosing] = useState(false);
  // The sheet, on a saved server's models when opened with its address.
  const [adding, setAdding] = useState<{ address: string | null } | null>(null);
  const list = state.local.list;
  if (list === null) return <Loading title="Local models" />;
  const has = list.models.length > 0;
  return (
    <Section title="Local models" className="acct">
      {list.servers.map((saved) => {
        const status = serverState(saved);
        return (
          <Fragment key={saved.id}>
            <button
              className="srow acloc acsrv"
              onClick={() => {
                setServer(saved);
              }}
            >
              <span className="slab">
                <span>
                  {saved.app === null ? (
                    <span className="mono">{saved.address}</span>
                  ) : (
                    <>
                      {saved.app} <span className="mono">{saved.address}</span>
                    </>
                  )}
                </span>
                <span className="hint">{serverLine(saved)}</span>
              </span>
              <Status tone={status.tone} label={status.label} />
            </button>
            {list.models
              .filter((entry) => entry.server_id === saved.id)
              .map((entry) => (
                <ModelRow
                  key={entry.id}
                  model={entry}
                  used={week === null ? 0 : localModelTokens(week, entry.name)}
                  onOpen={() => {
                    setModel(entry);
                  }}
                />
              ))}
          </Fragment>
        );
      })}
      {has && (
        <button
          className="srow slink"
          onClick={() => {
            setChoosing(true);
          }}
        >
          <span className="slab">{LOCAL_ENGINE_TITLE}</span>
          <span className="sval">{localEngineName(list.engine)}</span>
          <Icon name="chevr" className="schev" />
        </button>
      )}
      <button
        className="srow slink acadd"
        onClick={() => {
          setAdding({ address: null });
        }}
      >
        <span className="cn">
          <Icon name="plus" />
          <span>Add local model</span>
        </span>
      </button>
      {model !== null && (
        <ModelActions
          model={model}
          onClose={() => {
            setModel(null);
          }}
        />
      )}
      {server !== null && (
        <ServerActions
          server={server}
          onShow={() => {
            setAdding({ address: server.address });
          }}
          onClose={() => {
            setServer(null);
          }}
        />
      )}
      {choosing && (
        <ChoiceSheet
          title={LOCAL_ENGINE_TITLE}
          choices={ENGINES.map((engine) => ({ key: engine, label: localEngineName(engine) }))}
          current={list.engine}
          onPick={(engine) => void actions.setLocalEngine(engine as LocalEngine)}
          onClose={() => {
            setChoosing(false);
          }}
        />
      )}
      {adding !== null && (
        <AddLocalModel
          address={adding.address}
          onClose={() => {
            setAdding(null);
          }}
        />
      )}
    </Section>
  );
}

function ModelRow({
  model,
  used,
  onOpen,
}: {
  model: LocalModel;
  used: number;
  onOpen: () => void;
}) {
  const status = modelState(model);
  const size = model.size ?? null;
  const detail = [
    modelDetail(model),
    size === null ? null : sizeText(size),
    used > 0 ? `${tokens(used)} this week` : null,
  ]
    .filter((part) => part !== null)
    .join(", ");
  return (
    <button
      className={model.running ? "srow acloc acmod" : "srow acloc acmod off"}
      onClick={onOpen}
    >
      <span className="slab">
        <span>{model.name}</span>
        {detail !== "" && <span className="hint">{detail}</span>}
        {model.memory_warning !== null && (
          <span className="hint acwarn">{model.memory_warning}</span>
        )}
      </span>
      {status !== null && <Status tone={status.tone} label={status.label} />}
    </button>
  );
}

/**
 * A server's menu: Start its app while it is not running, Refresh models and Show models
 * while it is, and Remove, which asks and takes its models and key with it.
 */
function ServerActions({
  server,
  onShow,
  onClose,
}: {
  server: LocalServer;
  onShow: () => void;
  onClose: () => void;
}) {
  const { state, actions } = useStore();
  const [removing, setRemoving] = useState(false);
  const app = server.app === null ? undefined : APPS[server.app];
  const name = serverTitle(server);
  if (removing) {
    return (
      <Confirm
        title={`Remove ${name}?`}
        about={removeServerMessage(server)}
        action="Remove"
        onConfirm={() => void actions.removeLocalServer(server.id)}
        onClose={onClose}
      />
    );
  }
  return (
    <ActionSheet label={`Actions for ${name}`} title={<b>{name}</b>} onClose={onClose}>
      {!server.running && app !== undefined && (
        <button
          className="asi"
          role="menuitem"
          disabled={state.local.starting.includes(app)}
          onClick={() => {
            onClose();
            void actions.startLocalServer(app);
          }}
        >
          <Icon name="play" />
          <span>{startLabel(app)}</span>
        </button>
      )}
      <button
        className="asi"
        role="menuitem"
        disabled={!server.running}
        onClick={() => {
          onClose();
          void actions.refreshLocalServer(server.id);
        }}
      >
        <Icon name="restart" />
        <span>Refresh models</span>
      </button>
      <button
        className="asi"
        role="menuitem"
        disabled={!server.running}
        onClick={() => {
          onClose();
          onShow();
        }}
      >
        <Icon name="plus" />
        <span>Show models</span>
      </button>
      <button
        className="asi dng"
        role="menuitem"
        onClick={() => {
          setRemoving(true);
        }}
      >
        <Icon name="trash" />
        <span>Remove</span>
      </button>
    </ActionSheet>
  );
}

/** A model's menu: Remove, which asks. */
function ModelActions({ model, onClose }: { model: LocalModel; onClose: () => void }) {
  const actions = useActions();
  const [removing, setRemoving] = useState(false);
  if (removing) {
    return (
      <Confirm
        title={`Remove ${model.name}?`}
        about="Chats on it keep their history; choose another model to go on with them."
        action="Remove"
        onConfirm={() => void actions.removeLocalModel(model.id)}
        onClose={onClose}
      />
    );
  }
  return (
    <ActionSheet
      label={`Actions for ${model.name}`}
      title={
        <>
          <b>{model.name}</b>
          {model.weak_reason ?? ""}
        </>
      }
      onClose={onClose}
    >
      <button
        className="asi dng"
        role="menuitem"
        onClick={() => {
          setRemoving(true);
        }}
      >
        <Icon name="trash" />
        <span>Remove</span>
      </button>
    </ActionSheet>
  );
}
