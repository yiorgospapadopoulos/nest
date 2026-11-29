import { useState } from "react";
import type { PixieDraft } from "../../api/types.ts";
import { effortLabel } from "../../screens/chat/options.ts";
import { PROJECT_ACCESS } from "../../screens/pixies/options.ts";
import { useRecommendedPixies } from "../../screens/pixies/recommended.ts";
import { DEFAULT_COLOR } from "../../screens/pixies/templates.ts";
import { useStore } from "../../store/context.ts";
import { SheetFrame } from "../sheets/SheetFrame.tsx";
import { useShell } from "../shell/context.ts";
import { Button } from "../ui/controls.tsx";
import { Sprite } from "./Sprite.tsx";
import "./newPixie.css";

/**
 * New pixie (B171, D201): describe one for a draft to check, start blank, or add a
 * recommended pixie in one click. Nothing is created from a description until Create pixie.
 */
export function NewPixieSheet({ onClose }: { onClose: () => void }) {
  const [draft, setDraft] = useState<{ description: string; pixie: PixieDraft } | null>(null);
  return (
    <SheetFrame title="New pixie" width={480} onClose={onClose} className="pxn">
      {draft === null ? (
        <Choices
          onDraft={(description, pixie) => {
            setDraft({ description, pixie });
          }}
          onClose={onClose}
        />
      ) : (
        <DraftView
          description={draft.description}
          draft={draft.pixie}
          onBack={() => {
            setDraft(null);
          }}
          onClose={onClose}
        />
      )}
    </SheetFrame>
  );
}

function Choices({
  onDraft,
  onClose,
}: {
  onDraft: (description: string, draft: PixieDraft) => void;
  onClose: () => void;
}) {
  const { state, actions } = useStore();
  const shell = useShell();
  const [description, setDescription] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offered = useRecommendedPixies();
  const taken = new Set(Object.values(state.pixies).map((p) => p.slug));

  const askForDraft = async () => {
    const text = description.trim();
    if (text === "" || drafting) return;
    setDrafting(true);
    setError(null);
    const answer = await actions.draftPixie(text);
    setDrafting(false);
    if ("error" in answer) setError(answer.error);
    else onDraft(text, answer);
  };

  return (
    <>
      <div className="pxn-ask">
        <textarea
          data-autofocus
          aria-label="Describe what it should do"
          placeholder="Describe what it should do"
          rows={2}
          maxLength={2000}
          value={description}
          onChange={(event) => {
            setDescription(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void askForDraft();
            }
          }}
        />
        <Button disabled={description.trim() === "" || drafting} onClick={() => void askForDraft()}>
          {drafting ? "Drafting..." : "Draft"}
        </Button>
      </div>
      {error !== null && (
        <p className="pxn-error" role="alert">
          {error}
        </p>
      )}
      <ul className="pxn-list">
        <li>
          <button
            type="button"
            className="pxn-blank"
            onClick={() => {
              onClose();
              shell.createPixie({ name: "New pixie" }, true);
            }}
          >
            <span className="pxn-blank-icon" aria-hidden="true">
              +
            </span>
            <span className="pxn-text">
              <b>Blank</b>
              <span className="pxn-job">Name it and write its soul yourself</span>
            </span>
          </button>
        </li>
        {offered.map((pixie) => (
          <li key={pixie.slug} className="pxn-row">
            <Sprite mascot={pixie.mascot} color={pixie.color} size={20} />
            <span className="pxn-text">
              <span>
                <b>{pixie.name}</b> <span className="pxn-handle">@{pixie.slug}</span>
              </span>
              <span className="pxn-job">{pixie.job}</span>
            </span>
            {taken.has(pixie.slug) ? (
              <span className="pxn-added">Added</span>
            ) : (
              <Button
                aria-label={`Add ${pixie.name}`}
                onClick={() => {
                  onClose();
                  shell.addRecommendedPixie(pixie.slug);
                }}
              >
                Add
              </Button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function DraftView({
  description,
  draft,
  onBack,
  onClose,
}: {
  description: string;
  draft: PixieDraft;
  onBack: () => void;
  onClose: () => void;
}) {
  const shell = useShell();
  const [name, setName] = useState(draft.name);
  const [soul, setSoul] = useState(draft.soul);
  const ready = name.trim() !== "" && soul.trim() !== "";

  const create = () => {
    if (!ready) return;
    onClose();
    shell.createPixie(
      {
        name: name.trim(),
        slug: draft.slug,
        mascot: draft.mascot,
        soul,
        project_access: draft.project_access,
        effort: draft.effort,
      },
      false,
    );
  };

  return (
    <div className="pxn-draft">
      <p className="pxn-said">{description}</p>
      <div className="pxn-who">
        <Sprite mascot={draft.mascot} color={DEFAULT_COLOR} size={28} />
        <div className="pxn-text">
          <input
            className="pxn-name"
            aria-label="Name"
            value={name}
            maxLength={40}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
          <span className="pxn-handle">@{draft.slug}</span>
        </div>
      </div>
      <label className="pxn-soul">
        <span>Soul</span>
        <textarea
          rows={8}
          value={soul}
          onChange={(event) => {
            setSoul(event.target.value);
          }}
        />
      </label>
      <div className="pxn-chips">
        <span>Project files: {PROJECT_ACCESS[draft.project_access].label}</span>
        <span>Thinking: {effortLabel(draft.effort)}</span>
      </div>
      <div className="pxn-act">
        <Button kind="plain" onClick={onBack}>
          Start over
        </Button>
        <Button kind="primary" disabled={!ready} onClick={create}>
          Create pixie
        </Button>
      </div>
    </div>
  );
}
