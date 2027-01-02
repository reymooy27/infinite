import { spawn } from "child_process";
import path from "node:path";
import { logger } from "../logger.js";
import { hostdConfigured, hostdExec, HOSTD_UNREACHABLE } from "../hostd.js";
import { resolveHarnessBin, type HarnessBin } from "../harness-bin.js";
import { withTaskEnv } from "../task-env.js";
import type { RunHarnessResult } from "./adapter.js";

export interface ExecHandle {
  write: (line: string) => void;
  close: () => void;
}

export interface ExecOptions {
  bin: HarnessBin;
  args: string[];
  directory: string;
  signal: AbortSignal;
  interactive: boolean;
  env?: Record<string, string>;
  onLine: (line: string) => void;
  onStart?: (handle: ExecHandle) => void;
  onError?: (message: string) => void;
}

export async function execHarness(opts: ExecOptions): Promise<RunHarnessResult> {
  let buffer = "";
  let stderr = "";
  let exitCode: number | null = null;

  const feedChunk = (chunk: string) => {
    buffer += chunk;
    let nl: number;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) opts.onLine(line);
    }
  };

  if (hostdConfigured) {
    const queued: string[] = [];
    let send: ((line: string) => void) | null = null;
    let end: (() => void) | null = null;
    let wantClose = false;
    const handle: ExecHandle = {
      write: (line) => {
        if (wantClose) return;
        if (send) send(line);
        else queued.push(line);
      },
      close: () => {
        if (wantClose) return;
        wantClose = true;
        end?.();
      },
    };
    if (opts.interactive) opts.onStart?.(handle);
    try {
      for await (const frame of hostdExec(
        opts.bin,
        opts.args,
        opts.directory,
        opts.signal,
        opts.interactive
          ? (write, close) => {
              send = write;
              end = close;
              for (const line of queued) write(line);
              queued.length = 0;
              if (wantClose) close();
            }
          : undefined,
        opts.env,
      )) {
        if (frame.t === "out") feedChunk(frame.d ?? "");
        else if (frame.t === "err") stderr = (stderr + (frame.d ?? "")).slice(-1000);
        else if (frame.t === "error") opts.onError?.(frame.message ?? `${opts.bin} error`);
        else if (frame.t === "exit") exitCode = frame.code ?? 1;
      }
    } catch (err) {
      if (!opts.signal.aborted) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error(`[${opts.bin}] host daemon exec failed`, {
          directory: opts.directory,
          error: message,
        });
        opts.onError?.(HOSTD_UNREACHABLE);
      }
    }
    if (exitCode !== null && exitCode !== 0 && stderr.trim()) opts.onError?.(stderr.trim());
    return { exitCode, stderr };
  }

  await new Promise<void>((resolve) => {
    const bin = resolveHarnessBin(opts.bin);
    const env = withTaskEnv(process.env, opts.env);
    if (path.isAbsolute(bin)) {
      env.PATH = [path.dirname(bin), env.PATH].filter(Boolean).join(path.delimiter);
    }
    const proc = spawn(bin, opts.args, {
      cwd: opts.directory,
      env,
      stdio: [opts.interactive ? "pipe" : "ignore", "pipe", "pipe"],
    });

    let inputClosed = false;
    if (opts.interactive) {
      proc.stdin?.on("error", () => {});
      opts.onStart?.({
        write: (line) => {
          if (inputClosed) return;
          try {
            proc.stdin?.write(line);
          } catch {
            /* child closed */
          }
        },
        close: () => {
          if (inputClosed) return;
          inputClosed = true;
          try {
            proc.stdin?.end();
          } catch {
            /* child closed */
          }
        },
      });
    }

    const onAbort = () => {
      if (proc.exitCode === null) proc.kill("SIGTERM");
    };
    if (opts.signal.aborted) onAbort();
    else opts.signal.addEventListener("abort", onAbort, { once: true });

    proc.stdout?.on("data", (chunk: Buffer) => feedChunk(chunk.toString()));
    proc.stderr?.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-1000);
    });
    proc.on("error", (err) => {
      const message = err.message.includes("ENOENT")
        ? `${opts.bin} CLI not found on PATH`
        : err.message;
      logger.error(`[${opts.bin}] spawn error`, { error: message });
      opts.onError?.(message);
      resolve();
    });
    proc.on("close", (code) => {
      opts.signal.removeEventListener("abort", onAbort);
      exitCode = code;
      if (code !== 0 && stderr.trim()) opts.onError?.(stderr.trim());
      resolve();
    });
  });

  return { exitCode, stderr };
}
