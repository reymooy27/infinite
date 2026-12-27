import type { HarnessEvent } from "../../routes/claude.js";

export type RunHarness = "claude" | "codex" | "agy" | "omp" | "dsh";

export type RunMode = "plan" | "build";

export interface PendingPermission {
  requestID: string;
  label: string;
  detail: string;
}

export interface RunHarnessOptions {
  harness: RunHarness;
  directory: string;
  prompt: string;
  model?: string;
  resume?: string;
  mode?: RunMode;
  env?: Record<string, string>;
  signal: AbortSignal;
  onEvent: (event: HarnessEvent) => void;
  onPermission?: (req: PendingPermission) => void;
  onResolveReady?: (resolve: (requestId: string, reply: "once" | "always" | "reject") => void) => void;
  onQuestionResolveReady?: (resolve: (requestId: string, answers: string[][]) => void) => void;
}

export interface RunHarnessResult {
  exitCode: number | null;
  stderr: string;
}

export interface HarnessAdapter {
  readonly id: RunHarness;
  buildArgs(opts: RunHarnessOptions, streaming: boolean): string[];
  run(opts: RunHarnessOptions): Promise<RunHarnessResult>;
}
