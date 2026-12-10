import { memo } from "react";
import { useActions } from "../../store/context.ts";
import { Icon } from "../../ui/Icon.tsx";
import { returnAddsLine } from "./returnKey.ts";
import { useSideQuestion } from "./sideChatDraft.ts";

interface Props {
  sessionId: string;
  running: boolean;
}

/** The side chat's field, apart from its messages so typing draws only this (B177.8.17). */
export const SideChatField = memo(function SideChatField({ sessionId, running }: Props) {
  const actions = useActions();
  const { text, setText, ready, submit } = useSideQuestion(sessionId, running);
  return (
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
        onKeyDown={(event) => {
          // As the main composer: Enter sends, unless Return adds a line on this screen.
          const enter = event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing;
          if (enter && !returnAddsLine()) {
            event.preventDefault();
            submit();
          }
        }}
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
        <button type="button" className="send" aria-label="Send" disabled={!ready} onClick={submit}>
          <Icon name="send" />
        </button>
      )}
    </div>
  );
});
