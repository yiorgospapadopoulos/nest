import type { Connector } from "../../../api/types.ts";

export const needsSignIn = (c: Connector) => c.status === "needs-auth" || c.status === "needs_auth";
