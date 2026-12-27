import type { ProxyHarnessId } from "./harness-registry.js";
import { renameOpencodeSession } from "./opencode-server.js";

export interface ProxySessionRenameContext {
  scopeId: string;
  providerSessionId: string | null;
  title: string;
}

export const PROXY_SESSION_RENAME: Record<
  ProxyHarnessId,
  (ctx: ProxySessionRenameContext) => Promise<void>
> = {
  opencode: async ({ scopeId, providerSessionId, title }) => {
    if (providerSessionId) await renameOpencodeSession(scopeId, providerSessionId, title);
  },
};
