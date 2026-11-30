import type { FoundModel, OtherModel } from "../../../api/types.ts";
import {
  ADDRESS_HINT,
  ADDRESS_LABEL,
  addTitle,
  downloadedLine,
  foundPlace,
  foundTag,
  foundWarnings,
  KIND_LABELS,
  noneFound,
  savedState,
  searchLabel,
  serverLine,
  TOOLS_NOTE,
} from "../../../screens/settings/accountText.ts";
import { isChosen, modelKey, type AddTab } from "../../../screens/settings/addLocal.ts";
import { useAddLocal, type AddLocal } from "../../../screens/settings/useAddLocal.ts";
import { useStore } from "../../../store/context.ts";
import { startLabel } from "../../../store/local.ts";
import { Fireflies } from "../../../ui/Fireflies.tsx";
import { Icon } from "../../../ui/Icon.tsx";
import { SheetFrame } from "../../sheets/SheetFrame.tsx";
import { Button, TextField } from "../../ui/controls.tsx";
import { CheckBox, Failure, WarningLine } from "../rows.tsx";
import { SegmentPicker, StatusLabel } from "../config/parts.tsx";
import { LOCAL_TONES } from "./tones.ts";

const TABS: readonly (readonly [AddTab, string])[] = [
  ["find", "Find on this computer"],
  ["address", "Enter address"],
];

/**
 * Add local model (B106, B174), as LocalModelsSection.swift's AddLocalSheet: Find on this
 * computer lists the running servers' models, the saved servers Find does not look for and
 * the downloaded models with Start; Enter address checks a server, with an optional key.
 * Nothing starts chosen. Add sends each server's chosen models. With `address` it opens on
 * that saved server's models.
 */
export function AddLocalSheet({
  onClose,
  address = null,
}: {
  onClose: () => void;
  address?: string | null;
}) {
  const { state, actions } = useStore();
  const sheet = useAddLocal(onClose, address);
  const { found } = sheet;

  return (
    <SheetFrame
      title="Add local model"
      width={560}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            kind="primary"
            disabled={sheet.toAdd.length === 0 || sheet.adding}
            onClick={sheet.add}
          >
            {addTitle(sheet.toAdd.length)}
          </Button>
        </>
      }
    >
      <div className="dka-add">
        <SegmentPicker
          label="Where to look"
          options={TABS}
          value={sheet.tab}
          onChange={sheet.chooseTab}
        />
        {sheet.tab === "find" ? (
          <>
            <div className="dka-add-note">
              <span>
                Looked for running servers and in the LM Studio, Ollama and Hugging Face model
                folders.
              </span>
              {sheet.finding && <Fireflies />}
              <Button kind="plain" disabled={sheet.finding} onClick={() => void sheet.find()}>
                <Icon name="restart" />
                Look again
              </Button>
            </div>
            <div className="dka-add-list">
              <h3 className="dka-add-h">Running</h3>
              {found !== null && sheet.total === 0 ? (
                <p className="dka-add-row none">
                  <span>
                    {noneFound(found.ports)}{" "}
                    <button
                      type="button"
                      className="dka-add-link"
                      onClick={() => {
                        sheet.chooseTab("address");
                      }}
                    >
                      Enter address
                    </button>
                    .
                  </span>
                </p>
              ) : (
                found !== null && <ModelList sheet={sheet} />
              )}
            </div>
            {found !== null && found.saved.length > 0 && (
              <div className="dka-add-list">
                <h3 className="dka-add-h">Saved servers</h3>
                {found.saved.map((server) => {
                  const status = savedState(server);
                  return (
                    <div key={server.id} className="dka-add-row saved">
                      <span className="dka-add-t">
                        <span className="mono">{server.address}</span>
                        <span className="meta">{serverLine(server)}</span>
                      </span>
                      <StatusLabel
                        tone={LOCAL_TONES[status.tone]}
                        label={status.label}
                        hollow={!server.running}
                      />
                      {server.running && (
                        <Button
                          aria-label={`Show models of ${server.address}`}
                          onClick={() => {
                            sheet.showSaved(server);
                          }}
                        >
                          Show models
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {found !== null && found.downloaded.length > 0 && (
              <div className="dka-add-list">
                <h3 className="dka-add-h">Downloaded, not running</h3>
                {found.downloaded.map((model) => (
                  <div key={model.path} className="dka-add-row">
                    <span className="dka-off">
                      <CheckBox on={false} />
                    </span>
                    <span className="dka-add-t">
                      <span className="dim">{model.name}</span>
                      <span className="meta">{downloadedLine(model)}</span>
                    </span>
                    {model.start !== null && (
                      <Button
                        disabled={state.local.starting.includes(model.start)}
                        onClick={() => {
                          const app = model.start;
                          if (app !== null) void actions.startLocalServer(app).then(sheet.find);
                        }}
                      >
                        {startLabel(model.start)}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <form
              className="dka-add-field"
              onSubmit={(event) => {
                event.preventDefault();
                sheet.check();
              }}
            >
              <span className="dka-add-label">{ADDRESS_LABEL}</span>
              <span className="dka-add-line">
                <TextField
                  label={ADDRESS_LABEL}
                  mono
                  value={sheet.address}
                  onChange={sheet.setAddress}
                  autoFocus
                />
                {sheet.checking && <Fireflies />}
                <Button type="submit" disabled={sheet.address.trim() === "" || sheet.checking}>
                  Check
                </Button>
              </span>
              <span className="meta">{ADDRESS_HINT}</span>
            </form>
            <label className="dka-add-field">
              <span className="dka-add-label">Key, only if the server asks for one</span>
              <TextField
                type="password"
                label="Key, only if the server asks for one"
                placeholder={sheet.keySaved ? "Saved" : "None"}
                value={sheet.key}
                onChange={sheet.setKey}
              />
            </label>
            {sheet.line !== null &&
              (sheet.line.ok ? (
                <StatusLabel tone="review" label={sheet.line.text} />
              ) : (
                <Failure text={sheet.line.text} />
              ))}
            {sheet.total > 0 && (
              <div className="dka-add-list">
                <ModelList sheet={sheet} />
              </div>
            )}
          </>
        )}
      </div>
    </SheetFrame>
  );
}

/**
 * One list: search with All and None, the chat models, the models that cannot chat greyed
 * at the end with their kind, and what "Good at tools" means.
 */
function ModelList({ sheet }: { sheet: AddLocal }) {
  const search = searchLabel(sheet.total);
  return (
    <>
      <div className="dka-add-bar">
        <TextField
          type="search"
          label={search}
          placeholder={search}
          value={sheet.query}
          onChange={sheet.setQuery}
        />
        <Button kind="plain" onClick={sheet.all}>
          All
        </Button>
        <Button kind="plain" onClick={sheet.none}>
          None
        </Button>
      </div>
      {sheet.shown.map((model) => (
        <FoundRow
          key={modelKey(model)}
          model={model}
          place={foundPlace(model, sheet.withServer)}
          on={isChosen(sheet.chosen, model)}
          onToggle={() => {
            sheet.toggle(model);
          }}
        />
      ))}
      {sheet.shown.length === 0 && sheet.shownOthers.length === 0 && (
        <p className="dka-add-row none">No model matches the search.</p>
      )}
      {sheet.shownOthers.length > 0 && (
        <>
          <h3 className="dka-add-h">Not chat models</h3>
          {sheet.shownOthers.map((model) => (
            <OtherRow key={modelKey(model)} model={model} />
          ))}
        </>
      )}
      <p className="dka-add-foot">{TOOLS_NOTE}</p>
    </>
  );
}

/** A model a server offers: its checkbox, name and line, its warnings and tag. */
function FoundRow({
  model,
  place,
  on,
  onToggle,
}: {
  model: FoundModel;
  place: string;
  on: boolean;
  onToggle: () => void;
}) {
  const tag = foundTag(model);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={`Add ${model.name}`}
      className="dka-add-row pick"
      disabled={model.added}
      onClick={onToggle}
    >
      <span className={model.added ? "dka-off" : undefined}>
        <CheckBox on={on} />
      </span>
      <span className="dka-add-t">
        <span>{model.name}</span>
        {place !== "" && <span className="meta">{place}</span>}
        {foundWarnings(model).map((warning) => (
          <WarningLine key={warning} text={warning} />
        ))}
      </span>
      {tag !== null && <span className={model.added ? "meta" : "good"}>{tag}</span>}
    </button>
  );
}

/** A model that cannot chat: greyed, with its kind, never chosen. */
function OtherRow({ model }: { model: OtherModel }) {
  return (
    <div className="dka-add-row other">
      <CheckBox on={false} />
      <span className="dka-add-t">{model.name}</span>
      <span className="meta">{KIND_LABELS[model.kind]}</span>
    </div>
  );
}
