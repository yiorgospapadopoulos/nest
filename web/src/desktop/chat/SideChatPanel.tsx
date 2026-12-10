// A chat's side chat, beside its transcript in a desktop pane and in a Mac pane (B177.8,
// B177.8.5): questions with the chat's context that stay out of it, unless an answer is
// brought to the chat.
import { useEffect, useRef, useState } from "react";
import { setSideChatDraft } from "../../screens/chat/sideChatDraft.ts";
import { useStore } from "../../store/context.ts";
import { useSideChatText } from "../../store/streams.ts";
import { Fireflies } from "../../ui/Fireflies.tsx";
import { heldPlace } from "../../ui/heldPlace.ts";
import { Markdown, StreamingMarkdown } from "../../ui/Markdown.tsx";
import { Confirm } from "../sheets/Alert.tsx";
import { Glyph } from "./glyphs.tsx";
import { SideChatField } from "./SideChatField.tsx";

interface Props {
  sessionId: string;
  /** The whole page, as in a Mac pane, rather than beside the transcript. */
  whole?: boolean;
  /** Whether the user sees it: a Mac pane's page lives on while its panel is closed. */
  shown?: boolean;
  onClose: () => void;
}

export function SideChatPanel({ sessionId, whole = false, shown = true, onClose }: Props) {
  const { state, actions } = useStore();
  const view = state.sideChats[sessionId];
  const [bringing, setBringing] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const messages = view?.messages ?? [];
  const questions = messages.filter((message) => message.role === "user").length;
  const running = view?.state === "running";
  const streaming = useSideChatText(actions.streams, sessionId);
  const error = view?.state === "error" ? view.error : null;
  const hasContent = messages.length > 0 || running || error !== null;
  const unread = view?.unread === true;

  useEffect(() => {
    void actions.loadSideChat(sessionId);
  }, [actions, sessionId]);

  // Open where the user sees it: an answer that lands now is read at once.
  useEffect(() => {
    if (unread && shown) void actions.readSideChat(sessionId);
  }, [actions, sessionId, unread, shown]);

  // The list stays at its end by itself as an answer grows; a new question goes back to it.
  useEffect(() => {
    if (scrollRef.current !== null) scrollRef.current.scrollTop = 0;
  }, [questions]);

  const onBringBack = async (messageId: string) => {
    if (bringing !== null) return;
    setBringing(messageId);
    await actions.bringSideChatBack(sessionId, { message_id: messageId });
    setBringing(null);
  };

  const discard = async () => {
    setDiscarding(false);
    await actions.closeSideChat(sessionId);
    setSideChatDraft(sessionId, "");
  };

  return (
    <aside
      className={whole ? "dc-side whole" : "dc-side"}
      aria-label="Side chat"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="dc-side-h">
        <button
          type="button"
          className="dk-btn k-plain icon dc-pbtn"
          title="Close"
          aria-label="Close side chat"
          onClick={onClose}
        >
          <Glyph name="close" size={10} />
        </button>
        <h3 className="dc-side-t">Side chat</h3>
        <span className="grow" />
        {hasContent && (
          <button
            type="button"
            className="dk-btn k-plain"
            disabled={running}
            onClick={() => {
              setDiscarding(true);
            }}
          >
            Discard
          </button>
        )}
      </div>

      <div className="dc-side-b" ref={scrollRef}>
        <div className="dc-side-in">
          {/* One list, so a finished answer keeps its element and `heldPlace` its count. */}
          {[
            ...messages.map((message, at) =>
              message.role === "user" ? (
                <div key={at} className="dc-side-u">
                  <div className="dc-side-ub">{message.text}</div>
                </div>
              ) : (
                <div
                  key={at}
                  ref={at === messages.length - 1 ? heldPlace : null}
                  className="dc-side-a"
                >
                  <div className="dc-md">
                    <Markdown text={message.text} />
                  </div>
                  <div className="dc-side-af">
                    {message.brought_back ? (
                      <span className="dc-side-brought">
                        <Glyph name="check" size={10} />
                        Brought to chat
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="dk-btn"
                        disabled={bringing !== null}
                        onClick={() => void onBringBack(message.id)}
                      >
                        {bringing === message.id && <Fireflies size={9} />}
                        Bring to chat
                      </button>
                    )}
                  </div>
                </div>
              ),
            ),
            running && (
              <div key={messages.length} ref={heldPlace} className="dc-side-a">
                {streaming !== "" ? (
                  <div className="dc-md">
                    <StreamingMarkdown text={streaming} />
                  </div>
                ) : (
                  <div className="dc-wline static">
                    <Fireflies size={10} />
                    <span>Working...</span>
                  </div>
                )}
              </div>
            ),
          ]}
          {error !== null && <p className="dc-bad dc-side-err">{error}</p>}
        </div>
      </div>

      <SideChatField sessionId={sessionId} running={running} shown={shown} />
      {discarding && (
        <Confirm
          title="Discard this side chat?"
          action="Discard"
          destructive
          onConfirm={() => void discard()}
          onClose={() => {
            setDiscarding(false);
          }}
        />
      )}
    </aside>
  );
}
