import { spawn } from "child_process";
import { logger } from "./logger.js";
import { hostdConfigured, hostdExec, HOSTD_UNREACHABLE } from "./hostd.js";
import { resolveHarnessBin } from "./harness-bin.js";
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
  onPermission?: (req: PendingPermission) => void;
  onResolveReady?: (resolve: (requestId: string, reply: "once" | "always" | "reject") => void) => void;
}

export interface PendingPermission {
  requestID: string;
  label: string;
  detail: string;
}

export interface RunHarnessResult {
  exitCode: number | null;
  stderr: string;
}

export function buildArgs(opts: RunHarnessOptions, streaming: boolean): string[] {
  if (opts.harness === "claude") {
    const args = streaming
      ? [
          "-p",
          "--input-format",
          "stream-json",
          "--output-format",
          "stream-json",
          "--verbose",
          "--permission-prompt-tool",
          "stdio",
        ]
      : ["-p", opts.prompt, "--output-format", "stream-json", "--verbose"];
    if (opts.model) args.push("--model", opts.model);
    if (opts.resume) args.push("--resume", opts.resume);
    if (opts.mode === "plan") args.push("--permission-mode", "plan");
    else if (opts.mode === "build") args.push("--permission-mode", "acceptEdits");
    return args;
  }
  const sandbox = opts.mode === "plan" ? "read-only" : "workspace-write";
  const approval = opts.mode === "plan" ? "on-request" : "never";
  if (opts.resume) {
    const args = ["exec", "resume", opts.resume, opts.prompt, "--json"];
    args.push("-c", `sandbox_mode=${sandbox}`);
    args.push("-c", `approval_policy=${approval}`);
    if (opts.model) args.push("-c", `model=${opts.model}`);
    return args;
  }
  const args = ["exec", opts.prompt, "--json", "--skip-git-repo-check", "--sandbox", sandbox];
  args.push("-c", `approval_policy=${approval}`);
  if (opts.model) args.push("-c", `model=${opts.model}`);
  return args;
}

function permissionDetail(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const i = input as Record<string, unknown>;
  const pick =
    (typeof i.command === "string" && i.command) ||
    (typeof i.file_path === "string" && i.file_path) ||
    (typeof i.path === "string" && i.path) ||
    (typeof i.pattern === "string" && i.pattern) ||
    "";
  return String(pick).slice(0, 200);
}

export async function runHarnessStream(opts: RunHarnessOptions): Promise<RunHarnessResult> {
  const streaming = opts.harness === "claude" && opts.onPermission !== undefined;
  if (streaming) return runClaudeStreaming(opts);
  const args = buildArgs(opts, false);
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
    const proc = spawn(resolveHarnessBin(opts.harness), args, {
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

interface PendingPrompt {
  requestId: string;
  toolUseID?: string;
  input: unknown;
}

// Claude `--input-format stream-json` keeps stdin open and emits
// `control_request` frames for tool approvals. The SDK answers each with a
// `control_response`; we surface them to the UI and replay the user's reply.
async function runClaudeStreaming(opts: RunHarnessOptions): Promise<RunHarnessResult> {
  const args = buildArgs(opts, true);
  const pending = new Map<string, PendingPrompt>();
  let buffer = "";
  let stderr = "";
  let exitCode: number | null = null;

  const emit = (event: HarnessEvent | null) => {
    if (event) opts.onEvent(event);
  };

  let writer: ((frame: unknown) => void) | null = null;
  let endInput: () => void = () => {};
  let inputClosed = false;
  const closeInput = () => {
    if (inputClosed) return;
    inputClosed = true;
    endInput();
  };
  const queued: unknown[] = [];
  const setWriter = (fn: (frame: unknown) => void, end?: () => void) => {
    writer = fn;
    if (end) endInput = end;
    for (const frame of queued) fn(frame);
    queued.length = 0;
  };
  const write = (frame: unknown) => {
    if (inputClosed) return;
    if (writer) writer(frame);
    else queued.push(frame);
  };

  const answer = (requestId: string, reply: "once" | "always" | "reject") => {
    const req = pending.get(requestId);
    if (!req) return;
    pending.delete(requestId);
    const inner =
      reply === "reject"
        ? { behavior: "deny", message: "User denied this action", toolUseID: req.toolUseID }
        : { behavior: "allow", toolUseID: req.toolUseID, updatedInput: req.input };
    write({
      type: "control_response",
      response: { subtype: "success", request_id: requestId, response: inner },
    });
  };
  opts.onResolveReady?.(answer);

  const feed = (line: string) => {
    let raw: Record<string, unknown>;
    try {
      raw = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return;
    }
    if (raw.type === "control_request") {
      const requestId = String(raw.request_id ?? "");
      const req = (raw.request ?? {}) as Record<string, unknown>;
      if (!requestId || req.subtype !== "can_use_tool") return;
      const label = String(req.tool_name ?? "tool");
      const toolUseID = typeof req.tool_use_id === "string" ? req.tool_use_id : undefined;
      pending.set(requestId, { requestId, toolUseID, input: req.input });
      opts.onPermission?.({ requestID: requestId, label, detail: permissionDetail(req.input) });
      return;
    }
    if (raw.type === "control_cancel_request") {
      pending.delete(String(raw.request_id ?? ""));
      return;
    }
    const event = normalizeClaudeEvent(raw);
    emit(event);
    if (event?.type === "result") closeInput();
  };

  const feedChunk = (chunk: string) => {
    buffer += chunk;
    let nl: number;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) feed(line);
    }
  };

  write({
    type: "user",
    message: { role: "user", content: opts.prompt },
    parent_tool_use_id: null,
  });

  if (hostdConfigured) {
    try {
      for await (const frame of hostdExec(
        opts.harness,
        args,
        opts.directory,
        opts.signal,
        (line, close) => setWriter((frame) => line(JSON.stringify(frame) + "\n"), close),
      )) {
        if (frame.t === "out") feedChunk(frame.d ?? "");
        else if (frame.t === "err") stderr = (stderr + (frame.d ?? "")).slice(-1000);
        else if (frame.t === "error") opts.onEvent({ type: "error", message: frame.message ?? "claude error" });
        else if (frame.t === "exit") exitCode = frame.code ?? 1;
      }
    } catch (err) {
      if (!opts.signal.aborted) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error("[claude] host daemon exec failed", {
          directory: opts.directory,
          error: message,
        });
        opts.onEvent({ type: "error", message: HOSTD_UNREACHABLE });
      }
    }
    if (exitCode !== null && exitCode !== 0 && stderr.trim()) {
      opts.onEvent({ type: "error", message: stderr.trim() });
    }
    return { exitCode, stderr };
  }

  const proc = spawn(resolveHarnessBin(opts.harness), args, {
    cwd: opts.directory,
    stdio: ["pipe", "pipe", "pipe"],
  });
  proc.stdin.on("error", () => {});
  setWriter(
    (frame) => {
      try {
        proc.stdin.write(JSON.stringify(frame) + "\n");
      } catch {
        /* child closed */
      }
    },
    () => {
      try {
        proc.stdin.end();
      } catch {
        /* child closed */
      }
    },
  );

  const onAbort = () => {
    if (proc.exitCode === null) proc.kill("SIGTERM");
  };
  if (opts.signal.aborted) onAbort();
  else opts.signal.addEventListener("abort", onAbort, { once: true });

  await new Promise<void>((resolve) => {
    proc.stdout.on("data", (chunk: Buffer) => feedChunk(chunk.toString()));
    proc.stderr.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-1000);
    });
    proc.on("error", (err) => {
      const message = err.message.includes("ENOENT")
        ? "claude CLI not found on PATH"
        : err.message;
      logger.error("[claude] streaming spawn error", { error: message });
      opts.onEvent({ type: "error", message });
      resolve();
    });
    proc.on("close", (code) => {
      opts.signal.removeEventListener("abort", onAbort);
      exitCode = code;
      if (code !== 0 && stderr.trim()) opts.onEvent({ type: "error", message: stderr.trim() });
      resolve();
    });
  });

  return { exitCode, stderr };
}