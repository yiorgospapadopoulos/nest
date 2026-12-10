import { useState } from "react";
import type { ChatToStart, StartChatsAsk } from "../../api/payloads.ts";
import type { Approval } from "../../api/types.ts";
import { useStartChats } from "../../screens/approvals/hooks.ts";
import { startFacts, startLabel } from "../../screens/chat/startFacts.ts";
import { useModelNames } from "../../store/useLookups.ts";
import { useStore } from "../../store/context.ts";
import { Fireflies } from "../../ui/Fireflies.tsx";
import { Button } from "../ui/controls.tsx";

/** The chats a chat asks to start (B177.8.1), listed whole: Start or Don't start. */
export function StartChatsBody({ approval, ask }: { approval: Approval; ask: StartChatsAsk }) {
  const { busy, decide } = useStartChats(approval);
  useModelNames();
  return (
    <>
      <p className="dc-ask-t strong">{ask.question}</p>
      <ul className="dc-starts">
        {ask.chats.map((chat, index) => (
          <StartRow key={index} chat={chat} />
        ))}
      </ul>
      <div className="dc-ask-acts">
        <Button kind="primary" disabled={busy} onClick={() => void decide("allow")}>
          {startLabel(ask)}
        </Button>
        <Button disabled={busy} onClick={() => void decide("deny")}>
          Don't start
        </Button>
        {busy && <Fireflies size={9} />}
      </div>
    </>
  );
}

/** A chat to start: its title, what it runs with, and its prompt, cut short until clicked. */
function StartRow({ chat }: { chat: ChatToStart }) {
  const { state } = useStore();
  const [whole, setWhole] = useState(false);
  return (
    <li className="dc-pixie">
      <b>{chat.title}</b>
      <div className="dc-pixie-chips">
        {startFacts(state, chat).map((fact) => (
          <span key={fact}>{fact}</span>
        ))}
      </div>
      {chat.prompt !== "" && (
        <button
          className={whole ? "dc-start-prompt whole" : "dc-start-prompt"}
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
