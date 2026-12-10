import { memo, useEffect, useRef, useState } from "react";
import { useSideQuestion } from "../../screens/chat/sideChatDraft.ts";
import { useActions } from "../../store/context.ts";
import { Fireflies } from "../../ui/Fireflies.tsx";
import { useGrowingField } from "../ui/useGrowingField.ts";
import { Glyph } from "./glyphs.tsx";

interface Props {
  sessionId: string;
  running: boolean;
  shown: boolean;
}

/** The side chat's field, apart from its messages so typing draws only this (B177.8.17). */
export const SideChatField = memo(function SideChatField({ sessionId, running, shown }: Props) {
  const actions = useActions();
  const { text, setText, sending, ready, submit } = useSideQuestion(sessionId, running);
  const [focused, setFocused] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useGrowingField(field, text, sessionId);

  useEffect(() => {
    if (shown) field.current?.focus({ preventScroll: true });
  }, [sessionId, shown]);

  return (
    <div className="dc-side-f">
      <div
        className={focused ? "dc-field focus" : "dc-field"}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            event.preventDefault();
            field.current?.focus();
          }
        }}
      >
        <div className="dc-fieldc">
          <textarea
            ref={field}
            rows={1}
            value={text}
            placeholder="Ask a side question"
            aria-label="Side question"
            spellCheck
            onChange={(event) => {
              setText(event.target.value);
            }}
            onFocus={() => {
              setFocused(true);
            }}
            onBlur={() => {
              setFocused(false);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                submit();
              }
            }}
          />
        </div>
        {running ? (
          <button
            type="button"
            className="dc-send stop"
            title="Stop"
            aria-label="Stop"
            onClick={() => void actions.stopSideChat(sessionId)}
          >
            <Glyph name="stop" size={9} />
          </button>
        ) : (
          <button
            type="button"
            className={ready || sending ? "dc-send ready" : "dc-send"}
            title="Send"
            aria-label="Send"
            disabled={!ready}
            onClick={submit}
          >
            {sending ? <Fireflies size={10} /> : <Glyph name="send" size={13} />}
          </button>
        )}
      </div>
    </div>
  );
});
