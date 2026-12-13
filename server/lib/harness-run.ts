import { spawn } from "child_process";
import { logger } from "./logger.js";
import { hostdConfigured, hostdExec, HOSTD_UNREACHABLE } from "./hostd.js";
import { normalizeClaudeEvent, type HarnessEvent } from "../routes/claude.js";
import { normalizeCodexEvent } from "../routes/codex.js";

export type RunHarness = "claude" | "codex";

export type RunMode = "plan" | "build";

export interface RunHarnessOptions {
  harness: RunHarness;
  directory: string;
  prompt: string;
  model?: string;
  resume?: string;
  mode?: RunMode;
  signal: AbortSignal;
  onEvent: (event: HarnessEvent) => void;
}

export interface RunHarnessResult {
  exitCode: number | null;
  stderr: string;
}

function buildArgs(opts: RunHarnessOptions): string[] {
  if (opts.harness === "claude") {
    const args = ["-p", opts.prompt, "--output-format", "stream-json", "--verbose"];
    if (opts.model) args.push("--model", opts.model);
    if (opts.resume) args.push("--resume", opts.resume);
    if (opts.mode === "plan") args.push("--permission-mode", "plan");
    else if (opts.mode === "build") args.push("--permission-mode", "acceptEdits");
    return args;
  }
  const sandbox = opts.mode === "plan" ? "read-only" : "workspace-write";
  const approval = opts.mode === "plan" ? "on-request" : "never";
  const args = ["exec"];
  if (opts.resume) args.push("resume", opts.resume);
  args.push(opts.prompt, "--json", "--skip-git-repo-check", "--sandbox", sandbox);
  args.push("-c", `approval_policy=${approval}`);
  if (opts.model) args.push("-c", `model=${opts.model}`);
  return args;
}

export async function runHarnessStream(opts: RunHarnessOptions): Promise<RunHarnessResult> {
  const args = buildArgs(opts);
  let threadId = opts.harness === "codex" ? (opts.resume ?? "") : "";
  let buffer = "";

  const emit = (event: HarnessEvent | null) => {
    if (!event) return;
    if (event.type === "session") threadId = event.sessionId;
    opts.onEvent(event);
  };

  const feed = (chunk: string) => {
    buffer += chunk;
    let nl: number;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      let event: HarnessEvent | null = null;
      try {
        const raw = JSON.parse(line);
        event =
          opts.harness === "claude"
            ? normalizeClaudeEvent(raw)
            : normalizeCodexEvent(raw, threadId);
      } catch {
        event = null;
      }
      emit(event);
    }
  };

  let stderr = "";
  let exitCode: number | null = null;

  const finishWith = (code: number | null) => {
    exitCode = code;
    if (code !== 0 && stderr.trim()) opts.onEvent({ type: "error", message: stderr.trim() });
  };

  if (hostdConfigured) {
    try {
      for await (const frame of hostdExec(opts.harness, args, opts.directory, opts.signal)) {
        if (frame.t === "out") feed(frame.d ?? "");
        else if (frame.t === "err") stderr = (stderr + (frame.d ?? "")).slice(-1000);
        else if (frame.t === "error") opts.onEvent({ type: "error", message: frame.message ?? "Harness error" });
        else if (frame.t === "exit") finishWith(frame.code ?? 1);
      }
    } catch (err) {
      if (!opts.signal.aborted) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error(`[${opts.harness}] host daemon exec failed`, {
          directory: opts.directory,
          error: message,
        });
        opts.onEvent({ type: "error", message: HOSTD_UNREACHABLE });
      }
    }
    return { exitCode, stderr };
  }

  await new Promise<void>((resolve) => {
    const proc = spawn(opts.harness, args, {
      cwd: opts.directory,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const onAbort = () => {
      if (proc.exitCode === null) proc.kill("SIGTERM");
    };
    if (opts.signal.aborted) onAbort();
    else opts.signal.addEventListener("abort", onAbort, { once: true });

    proc.stdout.on("data", (chunk: Buffer) => feed(chunk.toString()));
    proc.stderr.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-1000);
    });
    proc.on("error", (err) => {
      const message = err.message.includes("ENOENT")
        ? `${opts.harness} CLI not found on PATH`
        : err.message;
      logger.error(`[${opts.harness}] spawn error`, { error: message });
      opts.onEvent({ type: "error", message });
      resolve();
    });
    proc.on("close", (code) => {
      opts.signal.removeEventListener("abort", onAbort);
      finishWith(code);
      resolve();
    });
  });

  return { exitCode, stderr };
}