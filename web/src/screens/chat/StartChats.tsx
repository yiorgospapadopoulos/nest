import { useState } from "react";
import type { ChatToStart, StartChatsAsk } from "../../api/payloads.ts";
import type { Approval } from "../../api/types.ts";
import { useStore } from "../../store/context.ts";
import { Dot } from "../../ui/bits.tsx";
import { useStartChats } from "../approvals/hooks.ts";
import { startFacts, startLabel } from "./startFacts.ts";
import { useModelNames } from "../../store/useLookups.ts";

/** A start_chat card in the transcript (B177.8.1). */
export function StartChatsCard({ approval, ask }: { approval: Approval; ask: StartChatsAsk }) {
  return (
    <div className="ask" role="group" aria-label="Needs approval">
      <div className="ask-h">
        <Dot tone="wait" />
        <span>Needs approval</span>
      </div>
      <StartChatsBody approval={approval} ask={ask} />
    </div>
  );
}

/** The chats to start, each whole, and Start or Don't start, as the inbox opens them too. */
export function StartChatsBody({ approval, ask }: { approval: Approval; ask: StartChatsAsk }) {
  const { busy, decide } = useStartChats(approval);
  useModelNames();
  return (
    <>
      <p className="cu-q">{ask.question}</p>
      <ul className="starts">
        {ask.chats.map((chat, index) => (
          <StartRow key={index} chat={chat} />
        ))}
      </ul>
      <div className="acts">
        <button className="b b-pri" disabled={busy} onClick={() => void decide("allow")}>
          {startLabel(ask)}
        </button>
        <button className="b" disabled={busy} onClick={() => void decide("deny")}>
          Don't start
        </button>
      </div>
    </>
  );
}

/** A chat to start: title, what it runs with, and its prompt, cut short until tapped. */
function StartRow({ chat }: { chat: ChatToStart }) {
  const { state } = useStore();
  const [whole, setWhole] = useState(false);
  return (
    <li>
      <b>{chat.title}</b>
      <span className="why">{startFacts(state, chat).join(" · ")}</span>
      {chat.prompt !== "" && (
        <button
          className={whole ? "start-prompt whole" : "start-prompt"}
          aria-expanded={whole}
          onClick={() => {
            setWhole(!whole);
          }}
        >
          {chat.prompt}
        </button>
      )}
    </li>
  );
}
