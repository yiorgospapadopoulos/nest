import type { ClaudeChat } from "../../api/types.ts";
import { ago } from "../../format.ts";
import { useStore } from "../../store/context.ts";
import { outsideEngine } from "../../store/rowEngine.ts";
import { Dot } from "../../ui/bits.tsx";
import { EngineBadge } from "../../ui/EngineBadge.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { claudeChatPlace, placeLabel } from "../chat/place.ts";
import { PlaceMark } from "../chat/PlaceMarks.tsx";
import { useRowGestures } from "./rowGestures.ts";

interface Props {
  chat: ClaudeChat;
  onOpen: () => void;
  onActions: () => void;
}

/**
 * A Claude Code or Codex chat in the list, marked like a Nest chat by where it works (B55);
 * tap opens its history, gestures its actions.
 */
export function ClaudeChatRow({ chat, onOpen, onActions }: Props) {
  const { state } = useStore();
  const gestures = useRowGestures(onOpen, onActions);
  const open = chat.open_in_claude_code ? ", open in Claude Code" : "";
  const engine = outsideEngine(chat);
  const place = claudeChatPlace(
    chat,
    state.repos.find((r) => r.name === chat.repo),
  );
  return (
    <div className="lrow">
      <button
        className="row"
        aria-label={`${chat.title}, ${engine.label} chat${open}${placeLabel(place)}`}
        data-chat={chat.id}
        {...gestures}
      >
        {/* Open in Claude Code, not working in Nest: a plain dot (B80). */}
        <Dot tone={chat.open_in_claude_code ? "run" : "idle"} plain />
        <span className="rbody">
          <span className="rhead">
            <span className="rt">{chat.title}</span>
            <span className="rtime">{ago(chat.last_activity_at, new Date())}</span>
          </span>
          <span className="rsub">
            <PlaceMark place={place} />
            <EngineBadge engine={engine} />
          </span>
        </span>
      </button>
      <button className="rmore" aria-label={`Actions for ${chat.title}`} onClick={onActions}>
        <Icon name="dots" />
      </button>
    </div>
  );
}
