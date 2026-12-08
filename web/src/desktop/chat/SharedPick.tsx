// Which chat takes a shared file in an in-place review (B177.3): Nest's own menu, as the
// composer's selectors.
import type { FileDiff } from "../../api/types.ts";
import type { Review } from "../../screens/approvals/hooks.ts";
import { ownerChoices, ownerTitle } from "../../screens/approvals/shared.ts";
import { QuietMenu } from "../ui/Menu.tsx";

export function SharedPick({
  file,
  review,
  disabled = false,
}: {
  file: FileDiff;
  review: Review;
  disabled?: boolean;
}) {
  const shared = file.shared;
  if (shared == null) return null;
  return (
    <QuietMenu
      title={ownerTitle(shared, review.sessionId)}
      help={`Chat to take ${file.path}`}
      chevron
      disabled={disabled || review.claiming.has(file.path)}
      items={() =>
        ownerChoices(shared, review.sessionId).map((choice) => ({
          title: choice.title,
          checked: choice.owner === shared.taken_by,
          onSelect: () => {
            if (choice.owner !== shared.taken_by) {
              void review.claimSharedFile(file.path, choice.owner, shared.content_oid);
            }
          },
        }))
      }
    />
  );
}
