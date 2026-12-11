import { Router, type Request, type Response } from "express";
import { spawn } from "child_process";
import { prisma } from "../lib/prisma.js";
import { logger } from "../lib/logger.js";

const LOCAL_USER_ID = "local-user";
const PERMISSION_MODES = new Set(["default", "acceptEdits", "bypassPermissions", "plan"]);

// Mirrors @infinite/shared harness.ts (server build cannot reach the workspace
// package). Keep in sync with packages/shared/src/harness.ts.
export type HarnessMessagePart =
  | { kind: "text"; text: string }
  | { kind: "tool"; name: string; input?: unknown; output?: unknown };

export type HarnessEvent =
  | { type: "session"; sessionId: string; model?: string }
  | { type: "message"; sessionId: string; role: "assistant" | "user"; parts: HarnessMessagePart[] }
  | { type: "result"; sessionId: string; isError: boolean; text?: string; costUsd?: number; durationMs?: number }
  | { type: "error"; sessionId?: string; message: string };

function contentParts(content: unknown): HarnessMessagePart[] {
  if (!Array.isArray(content)) return [];
  const parts: HarnessMessagePart[] = [];
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const b = block as Record<string, unknown>;
    if (b.type === "text" && typeof b.text === "string") {
      parts.push({ kind: "text", text: b.text });
    } else if (b.type === "tool_use") {
      parts.push({ kind: "tool", name: String(b.name ?? "tool"), input: b.input });
    } else if (b.type === "tool_result") {
      parts.push({ kind: "tool", name: "tool_result", output: b.content });
    }
  }
  return parts;
}

// Maps one Claude Code `--output-format stream-json` line to a normalized
// HarnessEvent. Unknown lines return null.
export function normalizeClaudeEvent(raw: unknown): HarnessEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const ev = raw as Record<string, any>;
  const sessionId = String(ev.session_id ?? "");

  if (ev.type === "system") {
    if (ev.subtype !== "init") return null;
    return { type: "session", sessionId, model: typeof ev.model === "string" ? ev.model : undefined };
  }

  if (ev.type === "assistant" || ev.type === "user") {
    const parts = contentParts(ev.message?.content);
    if (ev.type === "assistant" && (ev.error || ev.is_api_error_message)) {
      const reason = parts.find((p) => p.kind === "text");
      const text = reason && reason.kind === "text" ? reason.text : undefined;
      return { type: "error", sessionId, message: text || String(ev.error ?? "Claude error") };
    }
    if (parts.length === 0) return null;
    return { type: "message", sessionId, role: ev.type, parts };
  }

  if (ev.type === "result") {
    return {
      type: "result",
      sessionId,
      isError: Boolean(ev.is_error),
      text: typeof ev.result === "string" ? ev.result : undefined,
      costUsd: typeof ev.total_cost_usd === "number" ? ev.total_cost_usd : undefined,
      durationMs: typeof ev.duration_ms === "number" ? ev.duration_ms : undefined,
    };
  }

  return null;
}

const router = Router();

router.post("/:projectId/run", async (req: Request, res: Response) => {
  const projectId = String(req.params.projectId);
  const project = await prisma.project.findFirst({ where: { id: projectId, userId: LOCAL_USER_ID } });
  if (!project?.directory) {
    res.status(400).json({ error: "Project not found or has no directory" });
    return;
  }

  const body = (req.body ?? {}) as {
    prompt?: unknown;
    sessionId?: unknown;
    model?: unknown;
    permissionMode?: unknown;
  };
  const prompt = typeof body.prompt === "string" ? body.prompt : "";
  if (!prompt.trim()) {
    res.status(400).json({ error: "prompt is required" });
    return;
  }

  const args = ["-p", prompt, "--output-format", "stream-json", "--verbose"];
  if (typeof body.model === "string" && body.model) args.push("--model", body.model);
  if (typeof body.sessionId === "string" && body.sessionId) args.push("--resume", body.sessionId);
  if (typeof body.permissionMode === "string" && PERMISSION_MODES.has(body.permissionMode)) {
    args.push("--permission-mode", body.permissionMode);
  }

  res.setHeader("content-type", "text/event-stream");
  res.setHeader("cache-control", "no-cache, no-transform");
  res.setHeader("x-accel-buffering", "no");
  res.flushHeaders();

  const send = (event: HarnessEvent) => {
    if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  const proc = spawn("claude", args, {
    cwd: project.directory,
    stdio: ["ignore", "pipe", "pipe"],
  });

  let closed = false;
  const finish = () => {
    if (closed) return;
    closed = true;
    if (!res.writableEnded) {
      res.write("data: [DONE]\n\n");
      res.end();
    }
  };

  let buffer = "";
  proc.stdout.on("data", (chunk: Buffer) => {
    buffer += chunk.toString();
    let nl: number;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      let event: HarnessEvent | null = null;
      try {
        event = normalizeClaudeEvent(JSON.parse(line));
      } catch {
        event = null;
      }
      if (event) send(event);
    }
  });

  let stderr = "";
  proc.stderr.on("data", (chunk: Buffer) => {
    stderr = (stderr + chunk.toString()).slice(-1000);
  });

  proc.on("error", (err) => {
    const message = err.message.includes("ENOENT")
      ? 'claude CLI not found on PATH — install Claude Code and run "claude /login"'
      : err.message;
    logger.error("[Claude] spawn error", { projectId, error: message });
    send({ type: "error", message });
    finish();
  });

  proc.on("close", (code) => {
    if (code !== 0 && stderr.trim()) {
      logger.warn("[Claude] nonzero exit", { projectId, code, stderr: stderr.trim() });
      send({ type: "error", message: stderr.trim() });
    }
    finish();
  });

  req.on("close", () => {
    if (proc.exitCode === null) proc.kill("SIGTERM");
  });
});

export default router;
