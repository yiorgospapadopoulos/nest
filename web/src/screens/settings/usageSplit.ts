import type { EngineUsage, UsageBar, UsagePeriod } from "../../api/types.ts";
import { engineTitle } from "../../store/usageMeter.ts";

// Who used what (B177.8.9): each engine keeps one colour everywhere, and its models are
// shades of it, the most used one the full colour.

const COLOURED = new Set([
  "claude",
  "antigravity",
  "codex",
  "gemini",
  "copilot",
  "opencode",
  "cursor",
  "grok",
  "local",
]);
// Engines whose light theme colour needs dark text on it.
const BRIGHT = new Set(["claude", "opencode", "cursor", "local"]);
const SHADES = [100, 66, 42, 28];

export function engineColor(provider: string): string {
  return `var(--engine-${COLOURED.has(provider) ? provider : "local"})`;
}

/** The colour of text on an engine's fill. */
export function engineInk(provider: string): string {
  const bright = BRIGHT.has(provider) || !COLOURED.has(provider);
  return bright ? "var(--engine-ink-bright)" : "var(--engine-ink)";
}

/** The colour of an engine's model, by its place among the engine's models. */
export function modelColor(provider: string, index: number): string {
  const share = SHADES[Math.min(index, SHADES.length - 1)] ?? 100;
  if (share === 100) return engineColor(provider);
  return `color-mix(in srgb, ${engineColor(provider)} ${String(share)}%, transparent)`;
}

export interface SplitModel {
  key: string;
  label: string;
  color: string;
  tokens: number;
}

export interface SplitEngine {
  provider: string;
  title: string;
  color: string;
  tokens: number;
  // None when not one of its models is known.
  models: SplitModel[];
}

const keyOf = (model: string | null) => model ?? "";

/** The period's engines, each with its colour and its models' shades. */
export function splitEngines(engines: EngineUsage[]): SplitEngine[] {
  return engines.map((engine) => {
    const models = engine.models ?? [];
    return {
      provider: engine.provider,
      title: engineTitle(engine.provider),
      color: engineColor(engine.provider),
      tokens: engine.tokens,
      models: models.every((m) => m.model === null)
        ? []
        : models.map((m, index) => ({
            key: keyOf(m.model),
            label: m.label ?? "Model not known",
            color: modelColor(engine.provider, index),
            tokens: m.tokens,
          })),
    };
  });
}

/** A bar's tokens of one engine, from the bottom of the bar up. */
export interface BarBlock {
  provider: string;
  title: string;
  color: string;
  tokens: number;
  shades: { key: string; color: string; tokens: number }[];
}

/**
 * A bar as blocks, one per engine, each split into its models' shades. A bar from a daemon
 * that does not say whose its tokens are is one grey block.
 */
export function barBlocks(bar: UsageBar, engines: SplitEngine[]): BarBlock[] {
  const parts = bar.parts ?? [];
  if (parts.length === 0) {
    if (bar.tokens <= 0) return [];
    const color = "var(--t3)";
    return [
      {
        provider: "",
        title: "Tokens",
        color,
        tokens: bar.tokens,
        shades: [{ key: "", color, tokens: bar.tokens }],
      },
    ];
  }
  return engines.flatMap((engine) => {
    const own = parts.filter((p) => p.provider === engine.provider);
    if (own.length === 0) return [];
    return [
      {
        provider: engine.provider,
        title: engine.title,
        color: engine.color,
        tokens: own.reduce((sum, p) => sum + p.tokens, 0),
        shades: own.map((p) => ({
          key: keyOf(p.model),
          color: engine.models.find((m) => m.key === keyOf(p.model))?.color ?? engine.color,
          tokens: p.tokens,
        })),
      },
    ];
  });
}

/** Who started the tokens: the parts add up to the period's total. */
export function chatParts(period: UsagePeriod): { label: string; tokens: number }[] {
  const pixies = (period.pixies ?? []).reduce((sum, p) => sum + p.tokens, 0);
  const own = period.chats ?? period.tokens.total - period.subagents.total;
  return [
    { label: "Your chats", tokens: own },
    { label: "Subagents", tokens: period.tokens.total - own - pixies },
  ];
}
