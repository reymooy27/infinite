import { Router, type Request, type Response } from "express";
import { spawn } from "child_process";
import { prisma } from "../lib/prisma.js";
import { logger } from "../lib/logger.js";
import { hostdConfigured, hostdExec, HOSTD_UNREACHABLE } from "../lib/hostd.js";
import { resolveHarnessBin } from "../lib/harness-bin.js";
import { agentPreflight, missingBinaryMessage } from "../lib/agent-preflight.js";
import { resolveScope } from "../lib/scope.js";
import { scopeEnv, withTaskEnv } from "../lib/task-env.js";

const LOCAL_USER_ID = "local-user";

// Mirrors @infinite/shared harness.ts (server build cannot reach the workspace
// package). Keep in sync with packages/shared/src/harness.ts.
export type HarnessMessagePart =
  | { kind: "text"; text: string }
  | { kind: "tool"; id?: string; name: string; input?: unknown; output?: unknown; isError?: boolean };

export type HarnessEvent =
  | { type: "session"; sessionId: string; model?: string }
  | { type: "message"; sessionId: string; role: "assistant" | "user"; parts: HarnessMessagePart[] }
  | { type: "result"; sessionId: string; isError: boolean; text?: string; costUsd?: number; durationMs?: number }
  | { type: "error"; sessionId?: string; message: string };

const TOOL_ITEM_TYPES = new Set(["command_execution", "mcp_tool_call", "file_change", "tool_call"]);

// Codex reports config/metadata warnings as `item.type: "error"`. These are not
// turn failures, so drop them instead of showing an error bubble every turn.
const BENIGN_WARNING = /is ignoring .*unrecognized configuration|Model metadata for .* not found/;

// Maps one Codex `exec --json` line to a normalized HarnessEvent. Codex only
// puts the thread id on `thread.started`, so the caller passes the current
// threadId for the events that follow.
export function normalizeCodexEvent(raw: unknown, threadId = ""): HarnessEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const ev = raw as Record<string, any>;

  if (ev.type === "thread.started") {
    return { type: "session", sessionId: String(ev.thread_id ?? threadId) };
  }

  if (ev.type === "item.completed") {
    const item = (ev.item ?? {}) as Record<string, any>;
    if (item.type === "agent_message" && typeof item.text === "string") {
      return { type: "message", sessionId: threadId, role: "assistant", parts: [{ kind: "text", text: item.text }] };
    }
    if (item.type === "error") {
      const message = String(item.message ?? "Codex error");
      if (BENIGN_WARNING.test(message)) return null;
      return { type: "error", sessionId: threadId, message };
    }
    if (typeof item.type === "string" && TOOL_ITEM_TYPES.has(item.type)) {
      return { type: "message", sessionId: threadId, role: "assistant", parts: [{ kind: "tool", name: item.type, input: item }] };
    }
    return null;
  }

  if (ev.type === "turn.completed") {
    return { type: "result", sessionId: threadId, isError: false };
  }

  if (ev.type === "turn.failed") {
    return { type: "error", sessionId: threadId, message: String(ev.error?.message ?? "Codex turn failed") };
  }

  if (ev.type === "error") {
    return { type: "error", sessionId: threadId, message: String(ev.message ?? "Codex error") };
  }

  return null;
}

const router = Router();

router.post("/:projectId/run", async (req: Request, res: Response) => {
  const projectId = String(req.params.projectId);
  const scope = await resolveScope(projectId);
  if (!scope || !scope.directory) {
    res.status(400).json({ error: "Project not found or has no directory" });
    return;
  }
  const project = { directory: scope.directory, connectionId: scope.connectionId };
  const directory = scope.directory;
  const env = await scopeEnv(scope.kind === "task" ? scope.id : undefined);

  const problem = agentPreflight(project, "codex", { checkLocalDirectory: !hostdConfigured });
  if (problem) {
    res.status(400).json({ error: problem });
    return;
  }

  const body = (req.body ?? {}) as { prompt?: unknown; model?: unknown };
  const prompt = typeof body.prompt === "string" ? body.prompt : "";
  if (!prompt.trim()) {
    res.status(400).json({ error: "prompt is required" });
    return;
  }

  const args = ["exec", prompt, "--json", "--skip-git-repo-check", "--sandbox", "workspace-write", "-c", "approval_policy=never"];
  if (typeof body.model === "string" && body.model) args.push("-c", `model=${body.model}`);

  res.setHeader("content-type", "text/event-stream");
  res.setHeader("cache-control", "no-cache, no-transform");
  res.setHeader("x-accel-buffering", "no");
  res.flushHeaders();

  const send = (event: HarnessEvent) => {
    if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  let closed = false;
  const finish = () => {
    if (closed) return;
    closed = true;
    if (!res.writableEnded) {
      res.write("data: [DONE]\n\n");
      res.end();
    }
  };

  let threadId = "";
  let buffer = "";
  const feed = (chunk: string) => {
    buffer += chunk;
    let nl: number;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      let event: HarnessEvent | null = null;
      try {
        event = normalizeCodexEvent(JSON.parse(line), threadId);
      } catch {
        event = null;
      }
      if (event?.type === "session") threadId = event.sessionId;
      if (event) send(event);
    }
  };

  let stderr = "";
  const onExit = (code: number | null) => {
    if (code !== 0 && stderr.trim()) {
      logger.warn("[Codex] nonzero exit", { projectId, code, stderr: stderr.trim() });
      send({ type: "error", message: stderr.trim() });
    }
    finish();
  };

  // In Docker the codex binary and its auth live on the host, not in the
  // container, so run it through the host daemon there.
  if (hostdConfigured) {
    const controller = new AbortController();
    req.on("close", () => controller.abort());
    void (async () => {
      try {
        for await (const frame of hostdExec("codex", args, directory, controller.signal, undefined, env)) {
          if (frame.t === "out") feed(frame.d ?? "");
          else if (frame.t === "err") stderr = (stderr + (frame.d ?? "")).slice(-1000);
          else if (frame.t === "error") send({ type: "error", message: frame.message ?? "codex error" });
          else if (frame.t === "exit") onExit(frame.code ?? 1);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          const message = err instanceof Error ? err.message : String(err);
          logger.error("[Codex] host daemon exec failed", { projectId, error: message });
          send({ type: "error", message: HOSTD_UNREACHABLE });
        }
      } finally {
        finish();
      }
    })();
    return;
  }

  const proc = spawn(resolveHarnessBin("codex"), args, {
    cwd: directory,
    env: withTaskEnv(process.env, env),
    stdio: ["ignore", "pipe", "pipe"],
  });

  proc.stdout.on("data", (chunk: Buffer) => feed(chunk.toString()));

  proc.stderr.on("data", (chunk: Buffer) => {
    stderr = (stderr + chunk.toString()).slice(-1000);
  });

  proc.on("error", (err) => {
    const message = err.message.includes("ENOENT")
      ? missingBinaryMessage("codex")
      : err.message;
    logger.error("[Codex] spawn error", { projectId, error: message });
    send({ type: "error", message });
    finish();
  });

  proc.on("close", (code) => onExit(code));

  req.on("close", () => {
    if (proc.exitCode === null) proc.kill("SIGTERM");
  });
});

export default router;