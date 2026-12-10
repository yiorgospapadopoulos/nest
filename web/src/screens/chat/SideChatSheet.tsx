// A chat's side chat on the phone (B177.8, B177.8.5): questions with the chat's context
// that stay out of it, unless an answer is brought to the chat.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useStore } from "../../store/context.ts";
import { useSideChatText } from "../../store/streams.ts";
import { Fireflies } from "../../ui/Fireflies.tsx";
import { heldPlace } from "../../ui/heldPlace.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Markdown, StreamingMarkdown } from "../../ui/Markdown.tsx";
import { NamedFiles } from "./NamedFiles.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import { Confirm } from "../pixies/Confirm.tsx";
import { returnAddsLine } from "./returnKey.ts";
import { useSideChatDraft } from "./sideChatDraft.ts";

interface Props {
  sessionId: string;
  onClose: () => void;
}

export function SideChatSheet({ sessionId, onClose }: Props) {
  const { state, actions } = useStore();
  const view = state.sideChats[sessionId];
  const [text, setText] = useSideChatDraft(sessionId);
  const [sending, setSending] = useState(false);
  const [bringing, setBringing] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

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
    if (unread) void actions.readSideChat(sessionId);
  }, [actions, sessionId, unread]);

  // The list stays at its end by itself as an answer grows; a new question goes back to it.
  useEffect(() => {
    if (typeof endRef.current?.scrollIntoView === "function") {
      endRef.current.scrollIntoView({ block: "end" });
    }
  }, [questions]);

  const submit = async () => {
    const trimmed = text.trim();
    if (trimmed === "" || running || sending) return;
    setSending(true);
    const ok = await actions.sendSideChat(sessionId, trimmed);
    setSending(false);
    if (ok) setText("");
  };

  // As the main composer: Enter sends, unless Return adds a line on this screen.
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const enter = event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing;
    if (enter && !returnAddsLine()) {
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

  const discard = async () => {
    await actions.closeSideChat(sessionId);
    setText("");
  };

  return (
    <Sheet
      title="Side chat"
      full
      onClose={onClose}
      leading={
        hasContent ? (
          <button
            className="done l"
            disabled={running}
            onClick={() => {
              setDiscarding(true);
            }}
          >
            Discard
          </button>
        ) : undefined
      }
      footer={
        <div className="cfield sc-field">
          <textarea
            data-autofocus=""
            rows={1}
            value={text}
            placeholder="Ask a side question"
            aria-label="Side question"
            onChange={(event) => {
              setText(event.target.value);
            }}
            onKeyDown={onKeyDown}
          />
          {running ? (
            <button
              type="button"
              className="send stop"
              aria-label="Stop"
              onClick={() => void actions.stopSideChat(sessionId)}
            >
              <Icon name="stop" />
            </button>
          ) : (
            <button
              type="button"
              className="send"
              aria-label="Send"
              disabled={sending || text.trim() === ""}
              onClick={() => void submit()}
            >
              <Icon name="send" />
            </button>
          )}
        </div>
      }
    >
      <NamedFiles session={sessionId}>
        <div className="sc-list">
          {/* One list, so a finished answer keeps its element and `heldPlace` its count. */}
          {[
            ...messages.map((message, at) =>
              message.role === "user" ? (
                <div key={at} className="sc-u">
                  <div className="sc-ub">{message.text}</div>
                </div>
              ) : (
                <div key={at} ref={at === messages.length - 1 ? heldPlace : null} className="sc-a">
                  <Markdown text={message.text} />
                  <div className="sc-af">
                    {message.brought_back ? (
                      <span className="sc-brought">
                        <Icon name="check" />
                        Brought to chat
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="sc-bring"
                        disabled={bringing !== null}
                        onClick={() => void onBringBack(message.id)}
                      >
                        {bringing === message.id && <Fireflies size={10} />}
                        Bring to chat
                      </button>
                    )}
                  </div>
                </div>
              ),
            ),
            running && (
              <div key={messages.length} ref={heldPlace} className="sc-a">
                {streaming !== "" ? (
                  <StreamingMarkdown text={streaming} />
                ) : (
                  <div className="sc-wait">
                    <Fireflies size={12} />
                    <span>Working...</span>
                  </div>
                )}
              </div>
            ),
          ]}
          {error !== null && <p className="sc-err">{error}</p>}
          <div ref={endRef} />
        </div>
      </NamedFiles>
      {discarding && (
        <Confirm
          title="Discard this side chat?"
          about=""
          action="Discard"
          onConfirm={() => void discard()}
          onClose={() => {
            setDiscarding(false);
          }}
        />
      )}
    </Sheet>
  );
}
