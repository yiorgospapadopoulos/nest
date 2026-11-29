import type { PixieAsk } from "../../api/payloads.ts";
import type { Approval } from "../../api/types.ts";
import { usePixieAsk } from "../../screens/approvals/hooks.ts";
import { effortLabel, PERMISSIONS } from "../../screens/chat/options.ts";
import { PROJECT_ACCESS } from "../../screens/pixies/options.ts";
import { DEFAULT_COLOR } from "../../screens/pixies/templates.ts";
import { Fireflies } from "../../ui/Fireflies.tsx";
import { Sprite } from "../pixies/Sprite.tsx";
import { Button } from "../ui/controls.tsx";

/** A chat's new pixie (B171), shown whole before it exists: Create pixie or Don't create. */
export function PixieAskBody({ approval, ask }: { approval: Approval; ask: PixieAsk }) {
  const { busy, decide } = usePixieAsk(approval);
  const mode = PERMISSIONS.find((option) => option.value === ask.permission_mode);
  return (
    <>
      <p className="dc-ask-t strong">{ask.question}</p>
      <div className="dc-pixie">
        <div className="dc-pixie-who">
          <Sprite mascot={ask.mascot} color={DEFAULT_COLOR} size={20} />
          <b>{ask.name}</b>
          <span>@{ask.slug}</span>
        </div>
        <p className="dc-pixie-soul">{ask.soul}</p>
        <div className="dc-pixie-chips">
          <span>Project files: {PROJECT_ACCESS[ask.project_access].label}</span>
          {ask.effort !== null && <span>Thinking: {effortLabel(ask.effort)}</span>}
          <span>Permissions: {mode?.label ?? ask.permission_mode}</span>
        </div>
      </div>
      <div className="dc-ask-acts">
        <Button kind="primary" disabled={busy} onClick={() => void decide("allow")}>
          Create pixie
        </Button>
        <Button disabled={busy} onClick={() => void decide("deny")}>
          Don't create
        </Button>
        {busy && <Fireflies size={9} />}
      </div>
    </>
  );
}
