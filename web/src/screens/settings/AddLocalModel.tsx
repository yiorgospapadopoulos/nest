import { useId } from "react";
import type { FoundModel, OtherModel } from "../../api/types.ts";
import { useStore } from "../../store/context.ts";
import { startLabel } from "../../store/local.ts";
import { Sheet } from "../../ui/Sheet.tsx";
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
} from "./accountText.ts";
import { isChosen, modelKey } from "./addLocal.ts";
import { Status } from "./rows.tsx";
import { useAddLocal, type AddLocal } from "./useAddLocal.ts";

/**
 * Add local model (B106, D129, B174), as the Mac's sheet: Find on the Mac lists the models
 * its servers run now, the saved servers Find does not look for and the models downloaded,
 * with Start where Nest can start their app; Enter address checks a server with an optional
 * key. Nothing starts ticked. Add sends each server's ticked models. With `address` it opens
 * on that saved server's models.
 */
export function AddLocalModel({
  onClose,
  address = null,
}: {
  onClose: () => void;
  address?: string | null;
}) {
  const { actions } = useStore();
  const sheet = useAddLocal(onClose, address);
  const { found } = sheet;
  return (
    <Sheet
      title="Add local model"
      full
      onClose={onClose}
      leading={
        <button className="done l" onClick={onClose}>
          Cancel
        </button>
      }
      trailing={
        <button
          className="done"
          disabled={sheet.toAdd.length === 0 || sheet.adding}
          onClick={sheet.add}
        >
          {addTitle(sheet.toAdd.length)}
        </button>
      }
    >
      <div className="set addloc">
        <div className="mseg addseg" role="group" aria-label="Where to look">
          <button
            aria-pressed={sheet.tab === "find"}
            onClick={() => {
              sheet.chooseTab("find");
            }}
          >
            Find on the Mac
          </button>
          <button
            aria-pressed={sheet.tab === "address"}
            onClick={() => {
              sheet.chooseTab("address");
            }}
          >
            Enter address
          </button>
        </div>
        {sheet.tab === "find" ? (
          <>
            <div className="addnote">
              <span>
                Looked for running servers and in the LM Studio, Ollama and Hugging Face model
                folders.
              </span>
              <button className="lnk" disabled={sheet.finding} onClick={() => void sheet.find()}>
                {sheet.finding ? "Looking..." : "Look again"}
              </button>
            </div>
            <h3 className="pg-h">Running</h3>
            {found !== null && sheet.total === 0 ? (
              <div className="lgrp">
                <p className="srow note">
                  <span>
                    {noneFound(found.ports)}{" "}
                    <button
                      className="lnk"
                      onClick={() => {
                        sheet.chooseTab("address");
                      }}
                    >
                      Enter address
                    </button>
                    .
                  </span>
                </p>
              </div>
            ) : (
              found !== null && <ModelList sheet={sheet} />
            )}
            {found !== null && found.saved.length > 0 && (
              <>
                <h3 className="pg-h">Saved servers</h3>
                <div className="lgrp">
                  {found.saved.map((server) => {
                    const status = savedState(server);
                    return (
                      <div key={server.id} className="srow addrow">
                        <span className="slab">
                          <span className="mono">{server.address}</span>
                          <span className="hint">{serverLine(server)}</span>
                        </span>
                        <Status tone={status.tone} label={status.label} />
                        {server.running && (
                          <button
                            className="b"
                            aria-label={`Show models of ${server.address}`}
                            onClick={() => {
                              sheet.showSaved(server);
                            }}
                          >
                            Show models
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
            {found !== null && found.downloaded.length > 0 && (
              <>
                <h3 className="pg-h">Downloaded, not running</h3>
                <div className="lgrp">
                  {found.downloaded.map((model) => (
                    <div key={model.path} className="srow addrow">
                      <span className="ucheck off" aria-hidden="true" />
                      <span className="slab">
                        <span className="dim">{model.name}</span>
                        <span className="hint">{downloadedLine(model)}</span>
                      </span>
                      {model.start !== null && (
                        <button
                          className="b"
                          onClick={() => {
                            const app = model.start;
                            if (app === null) return;
                            void actions.startLocalServer(app).then(sheet.find);
                          }}
                        >
                          {startLabel(model.start)}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        ) : (
          <>
            <AddressFields sheet={sheet} />
            {sheet.line !== null && (
              <p className={sheet.line.ok ? "addline ok" : "addline bad"} role="status">
                {sheet.line.text}
              </p>
            )}
            {sheet.total > 0 && <ModelList sheet={sheet} />}
          </>
        )}
      </div>
    </Sheet>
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
      <div className="addbar">
        <input
          className="cfg-search"
          type="search"
          aria-label={search}
          placeholder={search}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={sheet.query}
          onChange={(event) => {
            sheet.setQuery(event.target.value);
          }}
        />
        <button className="lnk" onClick={sheet.all}>
          All
        </button>
        <button className="lnk" onClick={sheet.none}>
          None
        </button>
      </div>
      <div className="lgrp">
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
          <p className="srow note">No model matches the search.</p>
        )}
      </div>
      {sheet.shownOthers.length > 0 && (
        <>
          <h3 className="pg-h">Not chat models</h3>
          <div className="lgrp">
            {sheet.shownOthers.map((model) => (
              <OtherRow key={modelKey(model)} model={model} />
            ))}
          </div>
        </>
      )}
      <p className="addfoot">{TOOLS_NOTE}</p>
    </>
  );
}

/** A model a server offers: its tick, name and line, its warnings and its tag. */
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
    <div className="srow addrow">
      <button
        className="ucheck"
        role="checkbox"
        aria-checked={on}
        aria-label={`Add ${model.name}`}
        disabled={model.added}
        onClick={onToggle}
      />
      <span className="slab">
        <span>{model.name}</span>
        {place !== "" && <span className="hint">{place}</span>}
        {foundWarnings(model).map((warning) => (
          <span key={warning} className="hint acwarn">
            {warning}
          </span>
        ))}
      </span>
      {tag !== null && <span className={model.added ? "sval" : "sst ok"}>{tag}</span>}
    </div>
  );
}

/** A model that cannot chat: greyed, with its kind, never ticked. */
function OtherRow({ model }: { model: OtherModel }) {
  return (
    <div className="srow addrow other">
      <span className="ucheck off" aria-hidden="true" />
      <span className="slab">{model.name}</span>
      <span className="sval">{KIND_LABELS[model.kind]}</span>
    </div>
  );
}

function AddressFields({ sheet }: { sheet: AddLocal }) {
  const addressId = useId();
  const keyId = useId();
  return (
    <form
      className="addform"
      onSubmit={(event) => {
        event.preventDefault();
        sheet.check();
      }}
    >
      <label htmlFor={addressId}>{ADDRESS_LABEL}</label>
      <div className="addfield">
        <input
          id={addressId}
          className="cfg-search"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          inputMode="url"
          value={sheet.address}
          onChange={(event) => {
            sheet.setAddress(event.target.value);
          }}
        />
        <button
          className="b"
          type="submit"
          disabled={sheet.checking || sheet.address.trim() === ""}
        >
          {sheet.checking ? "Checking..." : "Check"}
        </button>
      </div>
      <p className="addhint">{ADDRESS_HINT}</p>
      <label htmlFor={keyId}>Key, only if the server asks for one</label>
      <input
        id={keyId}
        className="cfg-search"
        type="password"
        autoComplete="off"
        placeholder={sheet.keySaved ? "Saved" : "None"}
        value={sheet.key}
        onChange={(event) => {
          sheet.setKey(event.target.value);
        }}
      />
    </form>
  );
}
