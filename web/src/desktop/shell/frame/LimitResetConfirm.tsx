import { LIMIT_RESET, limitResetTitle } from "../../../screens/settings/accountText.ts";
import { useStore } from "../../../store/context.ts";
import { Confirm } from "../../sheets/Alert.tsx";

/** Asks before opening Claude Code's limit reset in the terminal (B161). */
export function LimitResetConfirm({
  accountId,
  onClose,
}: {
  accountId: string;
  onClose: () => void;
}) {
  const { state, actions } = useStore();
  const account = state.settings.accounts?.find((a) => a.id === accountId);
  if (account === undefined) return null;
  return (
    <Confirm
      title={limitResetTitle(account)}
      message={LIMIT_RESET.message}
      action={LIMIT_RESET.action}
      onConfirm={() => void actions.openLimitReset(account.id)}
      onClose={onClose}
    />
  );
}
