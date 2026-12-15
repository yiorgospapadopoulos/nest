import { useEffect, useState } from "react";
import type { GithubState } from "../../../api/types.ts";
import { useWeekUsage } from "../../../screens/settings/useWeekUsage.ts";
import { useStore } from "../../../store/context.ts";
import { EngineMark } from "../../../ui/EngineMark.tsx";
import { Fireflies } from "../../../ui/Fireflies.tsx";
import { Button } from "../../ui/controls.tsx";
import { EngineAccounts } from "../accounts/EngineAccounts.tsx";
import { otherEngines, OWN_SECTION } from "../accounts/engineSetup.ts";
import { LocalModelsSection } from "../accounts/LocalModels.tsx";
import { OtherEnginesSection } from "../accounts/OtherEngines.tsx";
import { AccountsSection } from "../accounts/parts.tsx";

/**
 * Settings > Accounts: each engine's accounts, one in use per engine (B98), every other
 * engine (B107), the local models (B106), first when the user chose them only, and the `gh`
 * login (B81), each with the week's tokens.
 */
export function AccountsPage() {
  const { state, actions } = useStore();
  const week = useWeekUsage();
  const local = state.local.list;
  const localFirst = local?.local_only === true;
  // With local models, signing in to an engine is a choice, not a need.
  const optional = local !== null && (local.local_only || local.models.length > 0);
  const engines = otherEngines(state.providers ?? []);
  const antigravity = engines.some((setup) => setup.name === "antigravity");
  const others = engines.filter((setup) => !OWN_SECTION.has(setup.name));
  useEffect(() => {
    void actions.loadAccounts();
    void actions.loadLocalModels();
  }, [actions]);
  const localModels = <LocalModelsSection week={week} />;
  return (
    <div className="dka-page">
      {localFirst && localModels}
      <EngineAccounts provider="claude" optional={optional} week={week} columns />
      <EngineAccounts provider="codex" optional={optional} week={week} />
      {antigravity && <EngineAccounts provider="antigravity" optional={optional} week={week} />}
      {others.length > 0 && <OtherEnginesSection setups={others} week={week} />}
      {!localFirst && localModels}
      <GitHubSection />
    </div>
  );
}

const GITHUB: Record<GithubState, string> = {
  signed_in: "Signed in",
  signed_out: "Signed out",
  unavailable: "gh is not installed",
};

function GitHubSection() {
  const { state, actions } = useStore();
  const github = state.settings.github;
  const [checking, setChecking] = useState(false);
  return (
    <AccountsSection title="GitHub">
      <div className="dka-r wide">
        <span className="dka-name in">
          <EngineMark provider="copilot" size={14} />
          {github?.login ?? "GitHub"}
        </span>
        <span className="dka-end">
          {checking && <Fireflies />}
          {github !== null && <span>{GITHUB[github.state]}</span>}
          <Button
            disabled={checking}
            onClick={() => {
              setChecking(true);
              void actions.checkGithub().finally(() => {
                setChecking(false);
              });
            }}
          >
            Check again
          </Button>
        </span>
      </div>
    </AccountsSection>
  );
}
