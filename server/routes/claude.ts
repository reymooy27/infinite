import { Router, type Request, type Response } from "express";
import { spawn } from "child_process";
import { prisma } from "../lib/prisma.js";
import { logger } from "../lib/logger.js";
import { hostdConfigured, hostdExec, HOSTD_UNREACHABLE } from "../lib/hostd.js";
import { resolveHarnessBin } from "../lib/harness-bin.js";
import { agentPreflight, missingBinaryMessage } from "../lib/agent-preflight.js";

const LOCAL_USER_ID = "local-user";
const PERMISSION_MODES = new Set(["default", "acceptEdits", "bypassPermissions", "plan"]);

// Mirrors @infinite/shared harness.ts (server build cannot reach the workspace
// package). Keep in sync with packages/shared/src/harness.ts.
export type HarnessMessagePart =
  | { kind: "text"; text: string }
  | { kind: "tool"; id?: string; name: string; input?: unknown; output?: unknown; isError?: boolean };

export interface HarnessQuestionInfo {
  question: string;
  header?: string;
  options: { label: string; description?: string }[];
  multiple?: boolean;
  custom?: boolean;
}

export interface HarnessQuestion {
  requestID: string;
  sessionID: string;
  questions: HarnessQuestionInfo[];
}

export type HarnessEvent =
  | { type: "session"; sessionId: string; model?: string }
  | { type: "message"; sessionId: string; role: "assistant" | "user"; parts: HarnessMessagePart[] }
  | { type: "result"; sessionId: string; isError: boolean; text?: string; costUsd?: number; durationMs?: number }
  | { type: "question"; sessionId: string; question: HarnessQuestion }
  | { type: "permission"; sessionId: string; requestID: string; label: string; detail?: string }
  | { type: "error"; sessionId?: string; message: string };

const QUESTION_TOOL = "AskUserQuestion";

function questionFromToolUse(block: Record<string, unknown>, sessionId: string): HarnessEvent | null {
  const input = block.input as { questions?: unknown } | undefined;
  const raw = Array.isArray(input?.questions) ? (input!.questions as Record<string, unknown>[]) : [];
  if (raw.length === 0) return null;
  const id = typeof block.id === "string" ? block.id : `q-${Date.now()}`;
  return {
    type: "question",
    sessionId,
    question: {
      requestID: id,
      sessionID: sessionId,
      questions: raw.map((q) => ({
        question: String(q?.question ?? ""),
        header: q?.header ? String(q.header) : undefined,
        options: Array.isArray(q?.options)
          ? (q!.options as Record<string, unknown>[]).map((o) => ({
              label: String(o?.label ?? ""),
              description: o?.description ? String(o.description) : undefined,
            }))
          : [],
        multiple: Boolean(q?.multiSelect ?? q?.multiple),
        custom: q?.custom === undefined ? true : Boolean(q.custom),
      })),
    },
  };
}

function contentParts(content: unknown): HarnessMessagePart[] {
  if (!Array.isArray(content)) return [];
  const parts: HarnessMessagePart[] = [];
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const b = block as Record<string, unknown>;
    if (b.type === "text" && typeof b.text === "string") {
      parts.push({ kind: "text", text: b.text });
    } else if (b.type === "tool_use") {
      parts.push({
        kind: "tool",
        id: typeof b.id === "string" ? b.id : undefined,
        name: String(b.name ?? "tool"),
        input: b.input,
      });
    } else if (b.type === "tool_result") {
      parts.push({
        kind: "tool",
        id: typeof b.tool_use_id === "string" ? b.tool_use_id : undefined,
        name: "tool_result",
        output: b.content,
        isError: Boolean(b.is_error),
      });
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
    const content = ev.message?.content;
    if (ev.type === "assistant" && Array.isArray(content)) {
      for (const block of content as Record<string, unknown>[]) {
        if (block && block.type === "tool_use" && block.name === QUESTION_TOOL) {
          const q = questionFromToolUse(block, sessionId);
          if (q) return q;
        }
      }
    }
    const parts = contentParts(content);
    if (ev.type === "assistant" && (ev.error || ev.is_api_error_message)) {
      const reason = parts.find((p) => p.kind === "text");
      const text = reason && reason.kind === "text" ? reason.text : undefined;
      return { type: "error", sessionId, message: text || String(ev.error ?? "Claude error") };
    }
    if (parts.length === 0) return null;
    // Claude's `user` stream lines are tool_result echoes, not user turns —
    // keep them on the assistant lane so they don't render as "You" cards.
    const role = ev.type === "user" && parts.every((p) => p.kind === "tool") ? "assistant" : ev.type;
    return { type: "message", sessionId, role, parts };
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
  const directory = project.directory;

  const problem = agentPreflight(project, "claude", { checkLocalDirectory: !hostdConfigured });
  if (problem) {
    res.status(400).json({ error: problem });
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

  const heartbeat = setInterval(() => {
    if (!res.writableEnded) res.write(": ping\n\n");
  }, 15_000);
  res.on("close", () => clearInterval(heartbeat));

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
  const feed = (chunk: string) => {
    buffer += chunk;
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
  };

  let stderr = "";
  const onExit = (code: number | null) => {
    if (code !== 0 && stderr.trim()) {
      logger.warn("[Claude] nonzero exit", { projectId, code, stderr: stderr.trim() });
      send({ type: "error", message: stderr.trim() });
    }
    finish();
  };

  // In Docker the claude binary and its auth live on the host, not in the
  // container, so run it through the host daemon there.
  if (hostdConfigured) {
    const controller = new AbortController();
    req.on("close", () => controller.abort());
    void (async () => {
      try {
        for await (const frame of hostdExec("claude", args, directory, controller.signal)) {
          if (frame.t === "out") feed(frame.d ?? "");
          else if (frame.t === "err") stderr = (stderr + (frame.d ?? "")).slice(-1000);
          else if (frame.t === "error") send({ type: "error", message: frame.message ?? "Claude error" });
          else if (frame.t === "exit") onExit(frame.code ?? 1);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          const message = err instanceof Error ? err.message : String(err);
          logger.error("[Claude] host daemon exec failed", { projectId, error: message });
          send({ type: "error", message: HOSTD_UNREACHABLE });
        }
      } finally {
        finish();
      }
    })();
    return;
  }

  const proc = spawn(resolveHarnessBin("claude"), args, {
    cwd: project.directory,
    stdio: ["ignore", "pipe", "pipe"],
  });

  proc.stdout.on("data", (chunk: Buffer) => feed(chunk.toString()));

  proc.stderr.on("data", (chunk: Buffer) => {
    stderr = (stderr + chunk.toString()).slice(-1000);
  });

  proc.on("error", (err) => {
    const message = err.message.includes("ENOENT")
      ? missingBinaryMessage("claude")
      : err.message;
    logger.error("[Claude] spawn error", { projectId, error: message });
    send({ type: "error", message });
    finish();
  });

  proc.on("close", (code) => onExit(code));

  req.on("close", () => {
    if (proc.exitCode === null) proc.kill("SIGTERM");
  });
});

export default router;
