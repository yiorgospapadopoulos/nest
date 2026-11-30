import { useState } from "react";
import { useBridge } from "../context.ts";

const TEST_TITLE = "Nest";
const TEST_BODY = "Notifications work.";

/** A real notification sent through the app, and whether it went. */
export function useTestNotification(onSent?: () => void) {
  const bridge = useBridge();
  const [sent, setSent] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const send = () => {
    bridge.notify(TEST_TITLE, TEST_BODY).then(
      () => {
        setSent(true);
        setFailure(null);
        onSent?.();
      },
      (error: unknown) => {
        setSent(false);
        setFailure(error instanceof Error ? error.message : String(error));
      },
    );
  };
  return { send, sent, failure };
}
