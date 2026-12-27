import { claudeAdapter } from "./claude.js";
import { codexAdapter } from "./codex.js";
import { agyAdapter } from "./agy.js";
import { ompAdapter } from "./omp.js";
import { dshAdapter } from "./dsh.js";
import type { HarnessAdapter, RunHarness } from "./adapter.js";

const adapters: Record<RunHarness, HarnessAdapter> = {
  claude: claudeAdapter,
  codex: codexAdapter,
  agy: agyAdapter,
  omp: ompAdapter,
  dsh: dshAdapter,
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
export { claudeAdapter, codexAdapter, agyAdapter, ompAdapter, dshAdapter };
