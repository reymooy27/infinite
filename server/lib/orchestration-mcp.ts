import { prisma } from "./prisma.js";
import type { McpAuthContext } from "./orchestrator.js";
import {
  answerWorkerPermission,
  answerWorkerQuestion,
  finishOrchestration,
  getWorkerDiff,
  getWorkerOutput,
  listWorkers,
  pushOrchestrationEvent,
  retryWorker,
  sendWorkerMessage,
  spawnWorker,
  stopWorker,
  waitForWorkerEvents,
} from "./orchestrator.js";

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const objectSchema = (
  properties: Record<string, unknown>,
  required: string[] = [],
): Record<string, unknown> => ({
  type: "object",
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
});

export const LEAD_TOOLS: McpToolDef[] = [
  {
    name: "spawn_worker",
    description:
      "Create a worker agent with its own isolated task worktree (or shared workspace for read-only work) and start it within the concurrency limit.",
    inputSchema: objectSchema(
      {
        name: { type: "string", description: "Short worker name" },
        role: { type: "string", description: "Worker role, e.g. implementer, reviewer" },
        prompt: { type: "string", description: "Task instructions for the worker" },
        harnessId: { type: "string", description: "Harness id (defaults to orchestration lead harness)" },
        model: { type: "string", description: "Optional model label" },
        workspace: {
          type: "string",
          enum: ["task", "shared"],
          description: "task = isolated git worktree (default), shared = project root read-only",
        },
      },
      ["prompt"],
    ),
  },
  {
    name: "list_workers",
    description: "List workers in this orchestration with status, harness/model, timing and result summary.",
    inputSchema: objectSchema({}),
  },
  {
    name: "send_worker_message",
    description:
      "Send a follow-up instruction to a worker. Queued while the worker is running; starts a new turn if idle.",
    inputSchema: objectSchema(
      {
        workerId: { type: "string" },
        message: { type: "string" },
      },
      ["workerId", "message"],
    ),
  },
  {
    name: "wait_for_workers",
    description:
      "Long-poll for worker feedback events (done/error/cancelled/feedback/question/permission). Returns when an event arrives or the timeout elapses (max 55s).",
    inputSchema: objectSchema({
      workerIds: { type: "array", items: { type: "string" } },
      timeoutSeconds: { type: "number", minimum: 0, maximum: 55 },
    }),
  },
  {
    name: "get_worker_output",
    description: "Get the tail of a worker's transcript/output.",
    inputSchema: objectSchema(
      {
        workerId: { type: "string" },
        tailChars: { type: "number", minimum: 200, maximum: 50000 },
      },
      ["workerId"],
    ),
  },
  {
    name: "get_worker_diff",
    description: "Get git status and diff stat of a worker's worktree.",
    inputSchema: objectSchema(
      { workerId: { type: "string" } },
      ["workerId"],
    ),
  },
  {
    name: "answer_worker",
    description:
      "Resolve a worker permission request (`reply`: once/always/reject) or question (`answers`: string arrays matching questions).",
    inputSchema: objectSchema(
      {
        workerId: { type: "string" },
        requestId: { type: "string" },
        reply: { type: "string", enum: ["once", "always", "reject"] },
        answers: {
          type: "array",
          items: { type: "array", items: { type: "string" } },
        },
      },
      ["workerId", "requestId"],
    ),
  },
  {
    name: "stop_worker",
    description: "Interrupt and cancel a worker. Its worktree and branch are kept.",
    inputSchema: objectSchema(
      {
        workerId: { type: "string" },
        reason: { type: "string" },
      },
      ["workerId"],
    ),
  },
  {
    name: "retry_worker",
    description: "Requeue a failed or cancelled worker, optionally with a new instruction.",
    inputSchema: objectSchema(
      {
        workerId: { type: "string" },
        prompt: { type: "string" },
      },
      ["workerId"],
    ),
  },
  {
    name: "finish_orchestration",
    description:
      "Declare the orchestration done. Fails if workers are still active unless force=true.",
    inputSchema: objectSchema(
      {
        summary: { type: "string" },
        force: { type: "boolean" },
      },
      ["summary"],
    ),
  },
];

export const WORKER_TOOLS: McpToolDef[] = [
  {
    name: "feedback_to_orchestrator",
    description:
      "Report progress, a blocker, a question, or completion to the lead orchestrator. Non-blocking.",
    inputSchema: objectSchema(
      {
        kind: {
          type: "string",
          enum: ["progress", "blocker", "question", "done"],
        },
        message: { type: "string" },
        data: {},
      },
      ["kind", "message"],
    ),
  },
];

export function toolsForRole(role: "lead" | "worker"): McpToolDef[] {
  return role === "lead" ? LEAD_TOOLS : WORKER_TOOLS;
}

export function isToolAllowed(role: "lead" | "worker", name: string): boolean {
  return toolsForRole(role).some((tool) => tool.name === name);
}

export interface McpRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: unknown;
}

export interface McpResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export class McpToolError extends Error {}

function requireString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new McpToolError(`${field} is required`);
  }
  return value;
}

function requireArgs(params: unknown): Record<string, unknown> {
  if (!params || typeof params !== "object" || Array.isArray(params)) return {};
  return params as Record<string, unknown>;
}

async function workerInOrchestration(orchestrationId: string, workerId: string) {
  const worker = await prisma.worker.findFirst({
    where: { id: workerId, orchestrationId },
  });
  if (!worker) throw new McpToolError(`Worker not found in this orchestration: ${workerId}`);
  return worker;
}

async function callLeadTool(
  ctx: McpAuthContext,
  name: string,
  args: Record<string, unknown>,
  opts: { signal?: AbortSignal } = {},
): Promise<unknown> {
  switch (name) {
    case "spawn_worker": {
      const workspace =
        args.workspace === "shared" ? "shared" : args.workspace === "task" ? "task" : undefined;
      return spawnWorker({
        orchestrationId: ctx.orchestrationId,
        name: typeof args.name === "string" ? args.name : undefined,
        role: typeof args.role === "string" ? args.role : undefined,
        prompt: requireString(args.prompt, "prompt"),
        harnessId: typeof args.harnessId === "string" ? args.harnessId : undefined,
        model: typeof args.model === "string" ? args.model : null,
        workspace,
        by: "lead",
      });
    }
    case "list_workers": {
      const workers = await listWorkers(ctx.orchestrationId);
      const pending = await prisma.orchestrationEvent.findMany({
        where: {
          orchestrationId: ctx.orchestrationId,
          workerId: { not: null },
          consumedAt: null,
        },
        select: { workerId: true },
      });
      const pendingByWorker = new Map<string, number>();
      for (const event of pending) {
        if (!event.workerId) continue;
        pendingByWorker.set(event.workerId, (pendingByWorker.get(event.workerId) ?? 0) + 1);
      }
      return workers.map((w) => ({
        ...w,
        pendingFeedback: pendingByWorker.get(w.id) ?? 0,
      }));
    }
    case "send_worker_message": {
      const workerId = requireString(args.workerId, "workerId");
      await workerInOrchestration(ctx.orchestrationId, workerId);
      return sendWorkerMessage(workerId, requireString(args.message, "message"));
    }
    case "wait_for_workers": {
      const workerIds = Array.isArray(args.workerIds)
        ? args.workerIds.filter((id): id is string => typeof id === "string")
        : undefined;
      const timeoutSeconds =
        typeof args.timeoutSeconds === "number" && Number.isFinite(args.timeoutSeconds)
          ? args.timeoutSeconds
          : 30;
      return waitForWorkerEvents(
        ctx.orchestrationId,
        workerIds,
        timeoutSeconds * 1000,
        opts.signal,
      );
    }
    case "get_worker_output": {
      const workerId = requireString(args.workerId, "workerId");
      await workerInOrchestration(ctx.orchestrationId, workerId);
      const tailChars = typeof args.tailChars === "number" ? args.tailChars : undefined;
      return getWorkerOutput(workerId, tailChars);
    }
    case "get_worker_diff": {
      const workerId = requireString(args.workerId, "workerId");
      await workerInOrchestration(ctx.orchestrationId, workerId);
      return getWorkerDiff(workerId);
    }
    case "answer_worker": {
      const workerId = requireString(args.workerId, "workerId");
      const requestId = requireString(args.requestId, "requestId");
      await workerInOrchestration(ctx.orchestrationId, workerId);
      if (typeof args.reply === "string") {
        const reply =
          args.reply === "always" ? "always" : args.reply === "reject" ? "reject" : "once";
        return answerWorkerPermission(workerId, requestId, reply);
      }
      if (Array.isArray(args.answers)) {
        const answers = (args.answers as unknown[]).map((group) =>
          Array.isArray(group) ? group.map(String) : [String(group ?? "")],
        );
        return answerWorkerQuestion(workerId, requestId, answers);
      }
      throw new McpToolError("answer_worker requires reply or answers");
    }
    case "stop_worker": {
      const workerId = requireString(args.workerId, "workerId");
      await workerInOrchestration(ctx.orchestrationId, workerId);
      return stopWorker(
        workerId,
        typeof args.reason === "string" && args.reason ? args.reason : "stopped by lead",
      );
    }
    case "retry_worker": {
      const workerId = requireString(args.workerId, "workerId");
      await workerInOrchestration(ctx.orchestrationId, workerId);
      return retryWorker(
        workerId,
        typeof args.prompt === "string" ? args.prompt : undefined,
      );
    }
    case "finish_orchestration": {
      const summary = requireString(args.summary, "summary");
      const detail = await finishOrchestration(
        ctx.orchestrationId,
        summary,
        args.force === true,
      );
      return {
        ok: true,
        status: detail?.status ?? "done",
        finalSummary: detail?.finalSummary ?? summary,
      };
    }
    default:
      throw new McpToolError(`Unknown lead tool: ${name}`);
  }
}

async function callWorkerTool(
  ctx: McpAuthContext,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  if (name !== "feedback_to_orchestrator") {
    throw new McpToolError(`Unknown worker tool: ${name}`);
  }
  if (!ctx.workerId) throw new McpToolError("Worker identity missing");
  const kind = requireString(args.kind, "kind");
  if (!["progress", "blocker", "question", "done"].includes(kind)) {
    throw new McpToolError("kind must be progress, blocker, question or done");
  }
  const message = requireString(args.message, "message");
  const worker = await prisma.worker.findUnique({ where: { id: ctx.workerId } });
  if (!worker || worker.orchestrationId !== ctx.orchestrationId) {
    throw new McpToolError("Worker not found");
  }
  await pushOrchestrationEvent(
    ctx.orchestrationId,
    "worker_feedback",
    {
      workerId: worker.id,
      name: worker.name,
      workerName: worker.name,
      feedbackKind: kind,
      message,
      data: args.data,
    },
    worker.id,
  );
  return { ok: true };
}

function errorResponse(id: string | number | null, code: number, message: string): McpResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

export async function handleMcpMessage(
  raw: unknown,
  ctx: McpAuthContext,
  opts: { signal?: AbortSignal } = {},
): Promise<McpResponse | null> {
  if (
    !raw ||
    typeof raw !== "object" ||
    Array.isArray(raw) ||
    typeof (raw as McpRequest).method !== "string"
  ) {
    const id = raw && typeof raw === "object" && !Array.isArray(raw)
      ? ((raw as McpRequest).id ?? null)
      : null;
    return errorResponse(id as string | number | null, -32600, "Invalid Request");
  }
  const req = raw as McpRequest;
  const id = req.id ?? null;
  const isNotification = typeof req.id === "undefined";
  const method = req.method as string;

  if (method === "notifications/initialized" || method.startsWith("notifications/")) {
    return null;
  }
  if (method === "initialize") {
    const params = requireArgs(req.params);
    const protocolVersion =
      typeof params.protocolVersion === "string" ? params.protocolVersion : "2024-11-05";
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "infinite-orchestrator", version: "1.0.0" },
      },
    };
  }
  if (method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }
  if (method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: { tools: toolsForRole(ctx.role) },
    };
  }
  if (method === "tools/call") {
    const params = requireArgs(req.params);
    const name = typeof params.name === "string" ? params.name : "";
    if (!name) return errorResponse(id, -32602, "tools/call requires a tool name");
    if (!isToolAllowed(ctx.role, name)) {
      return errorResponse(id, -32602, `Tool not available for ${ctx.role} token: ${name}`);
    }
    const args = requireArgs(params.arguments);
    try {
      const result =
        ctx.role === "lead"
          ? await callLeadTool(ctx, name, args, opts)
          : await callWorkerTool(ctx, name, args);
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(result) }],
          isError: false,
        },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: message }],
          isError: true,
        },
      };
    }
  }
  if (isNotification) return null;
  return errorResponse(id, -32601, `Method not found: ${method}`);
}

export async function handleMcpPayload(
  payload: unknown,
  ctx: McpAuthContext,
  opts: { signal?: AbortSignal } = {},
): Promise<McpResponse | McpResponse[] | null> {
  if (Array.isArray(payload)) {
    const responses: McpResponse[] = [];
    for (const item of payload) {
      const response = await handleMcpMessage(item, ctx, opts);
      if (response) responses.push(response);
    }
    return responses.length > 0 ? responses : null;
  }
  return handleMcpMessage(payload, ctx, opts);
}
