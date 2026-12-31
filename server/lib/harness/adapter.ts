import type { HarnessEvent } from "../../routes/claude.js";

export type RunHarness = "claude" | "codex" | "agy" | "omp" | "dsh";

export type RunMode = "plan" | "build";

export interface PendingPermission {
  requestID: string;
  label: string;
  detail: string;
}

// MCP server injected into a harness session. Stdio when `command` is set;
// HTTP when `url` is set.
export interface HarnessMcpServer {
  name: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}

export interface RunHarnessOptions {
  harness: RunHarness;
  directory: string;
  prompt: string;
  model?: string;
  resume?: string;
  mode?: RunMode;
  env?: Record<string, string>;
  mcpServers?: HarnessMcpServer[];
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
