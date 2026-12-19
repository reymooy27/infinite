import { claudeAdapter } from "./claude.js";
import { codexAdapter } from "./codex.js";
import type { HarnessAdapter, RunHarness } from "./adapter.js";

const adapters: Record<RunHarness, HarnessAdapter> = {
  claude: claudeAdapter,
  codex: codexAdapter,
};

export function getHarnessAdapter(id: RunHarness): HarnessAdapter {
  return adapters[id];
}

export type {
  HarnessAdapter,
  PendingPermission,
  RunHarness,
  RunHarnessOptions,
  RunHarnessResult,
  RunMode,
} from "./adapter.js";
export { claudeAdapter, codexAdapter };
