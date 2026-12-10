import { tokens } from "../../format.ts";
import type { SplitEngine } from "../../screens/settings/usageSplit.ts";
import { chatCount, share } from "../../screens/settings/usageText.ts";
import "./usage.css";

/**
 * The key to the columns and their totals: each engine in its colour with its share, its
 * models under it in their shades, then the period's total.
 */
export function EngineList({
  engines,
  total,
  chats,
}: {
  engines: SplitEngine[];
  total: number;
  chats: number;
}) {
  return (
    <div className="us-engines">
      <ul aria-label="By engine and model">
        {engines.map((engine) => (
          <li key={engine.provider}>
            <div className="us-engine">
              <i className="us-dot" style={{ background: engine.color }} />
              <b>{engine.title}</b>
              <b className="us-num">{tokens(engine.tokens)}</b>
              <small>{share(engine.tokens, total)}</small>
            </div>
            {engine.models.length > 0 && (
              <ul aria-label={`${engine.title}'s models`}>
                {engine.models.map((model) => (
                  <li key={model.key} className="us-model">
                    <i className="us-dot" style={{ background: model.color }} />
                    <span>{model.label}</span>
                    <span className="us-num">{tokens(model.tokens)}</span>
                    <small />
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      <div className="us-engine total">
        <b>Total</b>
        <span>{chatCount(chats)}</span>
        <b className="us-num">{tokens(total)}</b>
        <small />
      </div>
    </div>
  );
}
