// Ephemeral side-chat drawer anchored inside a desktop chat pane (B177.8).
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useStore } from "../../store/context.ts";
import { Fireflies } from "../../ui/Fireflies.tsx";
import { Markdown } from "../../ui/Markdown.tsx";
import { Glyph } from "./glyphs.tsx";

interface Props {
  sessionId: string;
  onClose: () => void;
}

export function SideChatPanel({ sessionId, onClose }: Props) {
  const { state, actions } = useStore();
  const view = state.sideChats[sessionId];
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [bringing, setBringing] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const messages = view?.messages ?? [];
  const running = view?.state === "running";
  const streaming = view?.streaming_text ?? "";
  const error = view?.state === "error" ? view.error : null;
  const hasContent = messages.length > 0 || running || error !== null;

  useEffect(() => {
    void actions.loadSideChat(sessionId);
  }, [actions, sessionId]);

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, [sessionId]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el !== null) el.scrollTop = el.scrollHeight;
  }, [messages.length, streaming, running]);

  const submit = async () => {
    const trimmed = text.trim();
    if (trimmed === "" || running || sending) return;
    setSending(true);
    const ok = await actions.sendSideChat(sessionId, trimmed);
    setSending(false);
    if (ok) setText("");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  };

  const onBringBack = async (messageId: string) => {
    if (bringing !== null) return;
    setBringing(messageId);
    await actions.bringSideChatBack(sessionId, { message_id: messageId });
    setBringing(null);
  };

  const onDiscard = async () => {
    await actions.closeSideChat(sessionId);
    onClose();
  };

  return (
    <aside
      className="dc-side"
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
        <Glyph name="sideChat" size={12} />
        <h3 className="dc-side-t">Side chat</h3>
        <span className="grow" />
        {hasContent && (
          <button
            type="button"
            className="dc-side-act"
            title="Discard this side chat and clear its messages"
            onClick={() => void onDiscard()}
          >
            Discard
          </button>
        )}
        <button
          type="button"
          className="dc-side-x"
          aria-label="Close side chat"
          title="Hide side chat (keeps its messages until discarded)"
          onClick={onClose}
        >
          <Glyph name="close" size={11} />
        </button>
      </div>

      <div className="dc-side-b" ref={scrollRef}>
        {!hasContent && (
          <p className="dc-side-empty">
            Ask a side question using this chat&apos;s context. Replies stay out of the main thread
            unless you bring an answer back.
          </p>
        )}
        {messages.map((message) =>
          message.role === "user" ? (
            <div key={message.id} className="dc-side-u">
              <div className="dc-side-ub">{message.text}</div>
            </div>
          ) : (
            <div key={message.id} className="dc-side-a">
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
                    className="dc-side-bring"
                    disabled={bringing !== null}
                    onClick={() => void onBringBack(message.id)}
                  >
                    {bringing === message.id ? "Bringing…" : "Bring to chat"}
                  </button>
                )}
              </div>
            </div>
          ),
        )}
        {running && (
          <div className="dc-side-a">
            {streaming !== "" ? (
              <div className="dc-md">
                <Markdown text={streaming} />
              </div>
            ) : (
              <div className="dc-side-wait">
                <Fireflies size={11} />
                <span>Thinking…</span>
              </div>
            )}
          </div>
        )}
        {error !== null && <p className="dc-bad dc-side-err">{error}</p>}
      </div>

      <div className="dc-side-f">
        <textarea
          ref={inputRef}
          className="dc-side-in"
          rows={2}
          value={text}
          placeholder="Ask a side question…"
          aria-label="Side chat message"
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={onKeyDown}
        />
        {running ? (
          <button
            type="button"
            className="dc-side-send stop"
            aria-label="Stop side chat"
            title="Stop"
            onClick={() => void actions.stopSideChat(sessionId)}
          >
            <Glyph name="stop" size={11} />
          </button>
        ) : (
          <button
            type="button"
            className="dc-side-send"
            aria-label="Send side question"
            title="Send"
            disabled={sending || text.trim() === ""}
            onClick={() => void submit()}
          >
            <Glyph name="send" size={11} />
          </button>
        )}
      </div>
    </aside>
  );
}
