import {
  normalizeClaudeEvent,
  questionsFromInput,
  type HarnessQuestionInfo,
} from "../../routes/claude.js";
import type {
  HarnessAdapter,
  RunHarnessOptions,
  RunHarnessResult,
} from "./adapter.js";
import { runAcp } from "./acp.js";
import { execHarness, type ExecHandle } from "./exec.js";

interface PendingPrompt {
  requestId: string;
  toolUseID?: string;
  input: unknown;
}

interface PendingQuestion {
  requestId: string;
  toolUseID?: string;
  input: unknown;
  questions: HarnessQuestionInfo[];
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

export function buildArgs(opts: RunHarnessOptions, streaming: boolean): string[] {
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
  if (opts.mcpServers?.length) {
    const mcpServers: Record<string, unknown> = {};
    for (const server of opts.mcpServers) {
      mcpServers[server.name] = server.url
        ? { type: "http", url: server.url, headers: server.headers ?? {} }
        : { command: server.command, args: server.args ?? [], env: server.env ?? {} };
    }
    args.push("--mcp-config", JSON.stringify({ mcpServers }));
  }
  if (opts.mode === "plan") {
    args.push("--permission-mode", "plan");
  } else {
    args.push("--dangerously-skip-permissions", "--permission-mode", "bypassPermissions");
  }
  return args;
}

async function runBatch(opts: RunHarnessOptions): Promise<RunHarnessResult> {
  return execHarness({
    bin: "claude",
    args: buildArgs(opts, false),
    directory: opts.directory,
    env: opts.env,
    signal: opts.signal,
    interactive: false,
    onLine: (line) => {
      try {
        const event = normalizeClaudeEvent(JSON.parse(line));
        if (event) opts.onEvent(event);
      } catch {
        /* not JSON */
      }
    },
    onError: (message) => opts.onEvent({ type: "error", message }),
  });
}

async function runStreaming(opts: RunHarnessOptions): Promise<RunHarnessResult> {
  const pending = new Map<string, PendingPrompt>();
  const pendingQuestions = new Map<string, PendingQuestion>();
  let sessionId = "";
  let handle: ExecHandle | null = null;
  let inputClosed = false;

  const writeFrame = (frame: unknown) => {
    if (!handle || inputClosed) return;
    handle.write(JSON.stringify(frame) + "\n");
  };
  const closeInput = () => {
    if (inputClosed) return;
    inputClosed = true;
    handle?.close();
  };

  const answer = (requestId: string, reply: "once" | "always" | "reject") => {
    const req = pending.get(requestId);
    if (!req) return;
    pending.delete(requestId);
    const inner =
      reply === "reject"
        ? { behavior: "deny", message: "User denied this action", toolUseID: req.toolUseID }
        : { behavior: "allow", toolUseID: req.toolUseID, updatedInput: req.input };
    writeFrame({
      type: "control_response",
      response: { subtype: "success", request_id: requestId, response: inner },
    });
  };
  opts.onResolveReady?.(answer);

  const answerQuestion = (requestId: string, answers: string[][]) => {
    const req = pendingQuestions.get(requestId);
    if (!req) return;
    pendingQuestions.delete(requestId);
    const answersMap = Object.fromEntries(
      req.questions.map((q, i) => [q.question, (answers[i] ?? []).join(", ")]),
    );
    const rawQuestions = (req.input as { questions?: unknown } | undefined)?.questions;
    writeFrame({
      type: "control_response",
      response: {
        subtype: "success",
        request_id: requestId,
        response: {
          behavior: "allow",
          updatedInput: { questions: rawQuestions, answers: answersMap },
          toolUseID: req.toolUseID,
        },
      },
    });
  };
  opts.onQuestionResolveReady?.(answerQuestion);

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
      const toolUseID = typeof req.tool_use_id === "string" ? req.tool_use_id : undefined;
      if (req.tool_name === "AskUserQuestion") {
        const questions = questionsFromInput(req.input);
        if (questions.length === 0) return;
        pendingQuestions.set(requestId, { requestId, toolUseID, input: req.input, questions });
        opts.onEvent({
          type: "question",
          sessionId,
          question: { requestID: requestId, sessionID: sessionId, questions },
        });
        return;
      }
      const label = String(req.tool_name ?? "tool");
      pending.set(requestId, { requestId, toolUseID, input: req.input });
      opts.onPermission?.({ requestID: requestId, label, detail: permissionDetail(req.input) });
      return;
    }
    if (raw.type === "control_cancel_request") {
      const id = String(raw.request_id ?? "");
      pending.delete(id);
      pendingQuestions.delete(id);
      return;
    }
    const event = normalizeClaudeEvent(raw);
    if (event?.type === "session") sessionId = event.sessionId;
    if (event) opts.onEvent(event);
    if (event?.type === "result") closeInput();
  };

  return execHarness({
    bin: "claude",
    args: buildArgs(opts, true),
    directory: opts.directory,
    env: opts.env,
    signal: opts.signal,
    interactive: true,
    onStart: (h) => {
      handle = h;
      writeFrame({
        type: "user",
        message: { role: "user", content: opts.prompt },
        parent_tool_use_id: null,
      });
    },
    onLine: feed,
    onError: (message) => opts.onEvent({ type: "error", message }),
  });
}

export const claudeAdapter: HarnessAdapter = {
  id: "claude",
  buildArgs,
  run: (opts) => {
    if (process.env.CLAUDE_TRANSPORT !== "cli") return runAcp("claude-agent-acp", opts);
    return opts.onPermission ? runStreaming(opts) : runBatch(opts);
  },
};
