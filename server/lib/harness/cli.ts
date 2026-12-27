import type { HarnessEvent } from "../../routes/claude.js";
import type { HarnessBin } from "../harness-bin.js";
import type { HarnessAdapter, RunHarness, RunHarnessOptions } from "./adapter.js";
import { execHarness } from "./exec.js";

// Shared runner for one-shot CLI harnesses that emit newline-delimited JSON.
// Each harness supplies its argv builder and its line normalizer; everything
// else (hostd vs local spawn, abort, error surface) is the same as claude/codex.
export interface CliHarnessSpec {
  bin: HarnessBin;
  buildArgs(opts: RunHarnessOptions): string[];
  normalize(raw: Record<string, unknown>, sessionId: string): HarnessEvent | null;
}

export function createCliHarnessAdapter(
  id: RunHarness,
  spec: CliHarnessSpec,
): HarnessAdapter {
  return {
    id,
    buildArgs: (opts) => spec.buildArgs(opts),
    run: async (opts) => {
      let sessionId = opts.resume ?? "";
      return execHarness({
        bin: spec.bin,
        args: spec.buildArgs(opts),
        directory: opts.directory,
        env: opts.env,
        signal: opts.signal,
        interactive: false,
        onLine: (line) => {
          let raw: Record<string, unknown>;
          try {
            raw = JSON.parse(line) as Record<string, unknown>;
          } catch {
            return; // diagnostic line, not an event
          }
          const event = spec.normalize(raw, sessionId);
          if (!event) return;
          if (event.type === "session" && event.sessionId) sessionId = event.sessionId;
          opts.onEvent(event);
        },
        onError: (message) => opts.onEvent({ type: "error", message }),
      });
    },
  };
}

/** Model id "default" means "let the CLI pick" — never pass it as a flag. */
export function modelFlag(model: string | undefined): string | undefined {
  return model && model !== "default" ? model : undefined;
}
