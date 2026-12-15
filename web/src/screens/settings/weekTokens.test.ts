// @vitest-environment node
import { describe, expect, it } from "vitest";
import { usagePeriod } from "../../test/fixtures.ts";
import { accountTokens } from "./weekTokens.ts";

describe("an account's tokens", () => {
  const home = { id: "home", provider: "claude" };
  const work = { id: "work", provider: "claude" };
  // Part of it from before Nest kept the account.
  const week = usagePeriod({
    accounts: [
      { provider: "claude", id: "home", tokens: 30 },
      { provider: "claude", id: null, tokens: 5 },
    ],
  });

  it("takes the tokens without an account when it is the engine's only one", () => {
    expect(accountTokens(week, home, [home])).toBe(35);
  });

  it("gives them to no account when there are several", () => {
    expect(accountTokens(week, home, [home, work])).toBe(30);
    expect(accountTokens(week, work, [home, work])).toBe(0);
  });
});
