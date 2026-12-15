import type { EngineAccount, UsagePeriod } from "../../api/types.ts";

// How many tokens each row of Accounts used in a period (B177.8.9).

type Account = Pick<EngineAccount, "id" | "provider">;

/**
 * An account's tokens. Those from before Nest kept the account count for an engine's only
 * account, and for none when it has several.
 */
export function accountTokens(
  period: UsagePeriod,
  account: Account,
  accounts: readonly Account[],
): number {
  const only = accounts.filter((a) => a.provider === account.provider).length === 1;
  return (period.accounts ?? [])
    .filter(
      (row) =>
        row.provider === account.provider && (row.id === account.id || (only && row.id === null)),
    )
    .reduce((sum, row) => sum + row.tokens, 0);
}

/** The tokens of an engine without accounts in Nest. */
export function engineTokens(period: UsagePeriod, provider: string): number {
  return period.engines?.find((engine) => engine.provider === provider)?.tokens ?? 0;
}

/** The tokens of one local model, which the daemon keeps by its name. */
export function localModelTokens(period: UsagePeriod, name: string): number {
  const models = period.engines?.find((engine) => engine.provider === "local")?.models ?? [];
  return models.find((model) => model.model === name)?.tokens ?? 0;
}
