import { getHarnessAdapter } from "./harness/index.js";
import type {
  RunHarnessOptions,
  RunHarnessResult,
} from "./harness/adapter.js";

export type {
  PendingPermission,
  RunHarness,
  RunHarnessOptions,
  RunHarnessResult,
  RunMode,
} from "./harness/adapter.js";
export { claudeAdapter, codexAdapter, getHarnessAdapter } from "./harness/index.js";

export function buildArgs(opts: RunHarnessOptions, streaming: boolean): string[] {
  return getHarnessAdapter(opts.harness).buildArgs(opts, streaming);
}

export async function runHarnessStream(opts: RunHarnessOptions): Promise<RunHarnessResult> {
  return getHarnessAdapter(opts.harness).run(opts);
}
