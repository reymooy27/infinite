import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import { logger } from "./logger.js";
import { createTask } from "./task-create.js";
import { executeThreadTurn } from "./thread-runner.js";
import type { ExecuteThreadTurnOptions } from "./thread-runner.js";
import type { ThreadDto } from "./thread-store.js";
import {
  createThread,
  getThread,
  loadThreadMessages,
  updateThread,
} from "./thread-store.js";
import {
  createRun,
  interruptRun,
  pendingPermissions,
  pendingQuestions,
  replyPermission,
  replyQuestion,
  type ThreadRun,
} from "./thread-runs.js";
import { getHarness, isHarnessId, type HarnessId, type ThreadHarnessId } from "./harness-registry.js";
import type { HarnessMcpServer } from "./harness/adapter.js";
import type { HarnessEvent } from "../routes/claude.js";
import { projectHost } from "./task-create.js";
import { removeWorktree } from "./task-worktree.js";

export type OrchestrationStatus =
  | "idle"
  | "running"
  | "waiting"
  | "done"
  | "error"
  | "cancelled";

export type WorkerStatus =
  | "queued"
  | "running"
  | "waiting"
  | "done"
  | "error"
  | "cancelled";

export const MAX_CONCURRENCY_CAP = 4;
export const DEFAULT_MAX_CONCURRENCY = 2;
export const DEFAULT_MAX_WORKERS = 8;
export const MAX_WORKERS_CAP = 32;
export const WAKE_DELAY_MS = 500;
export const WAIT_TIMEOUT_CAP_MS = 55_000;

export function isWorkerActive(status: string): boolean {
  return status === "queued" || status === "running" || status === "waiting";
}

export function isOrchestrationActive(status: string): boolean {
  return status === "idle" || status === "running" || status === "waiting";
}

export function canRetryWorker(status: string): boolean {
  return status === "error" || status === "cancelled";
}

export function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

export function normalizeLimits(input: {
  maxConcurrency?: unknown;
  maxWorkers?: unknown;
}): { maxConcurrency: number; maxWorkers: number } {
  return {
    maxConcurrency: clampNumber(
      input.maxConcurrency,
      DEFAULT_MAX_CONCURRENCY,
      1,
      MAX_CONCURRENCY_CAP,
    ),
    maxWorkers: clampNumber(input.maxWorkers, DEFAULT_MAX_WORKERS, 1, MAX_WORKERS_CAP),
  };
}

export function newToken(): string {
  return randomBytes(24).toString("base64url");
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return value.slice(0, max - 1) + "…";
}

// ---------- DTOs ----------

export interface OrchestrationDto {
  id: string;
  projectId: string;
  title: string;
  goal: string;
  harnessId: string;
  modelLabel: string | null;
  leadThreadId: string | null;
  status: string;
  maxConcurrency: number;
  maxWorkers: number;
  finalSummary: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export function toOrchestrationDto(row: {
  id: string;
  projectId: string;
  title: string;
  goal: string;
  harnessId: string;
  modelLabel: string | null;
  leadThreadId: string | null;
  status: string;
  maxConcurrency: number;
  maxWorkers: number;
  finalSummary: string | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}): OrchestrationDto {
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    goal: row.goal,
    harnessId: row.harnessId,
    modelLabel: row.modelLabel,
    leadThreadId: row.leadThreadId,
    status: row.status,
    maxConcurrency: row.maxConcurrency,
    maxWorkers: row.maxWorkers,
    finalSummary: row.finalSummary,
    lastError: row.lastError,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface WorkerDto {
  id: string;
  orchestrationId: string;
  taskId: string | null;
  threadId: string | null;
  name: string;
  role: string;
  harnessId: string;
  modelLabel: string | null;
  prompt: string;
  status: string;
  lastError: string | null;
  resultSummary: string | null;
  orderIndex: number;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  task?: { id: string; name: string; branch: string; directory: string; port: number | null } | null;
  thread?: { id: string; status: string } | null;
}

export function toWorkerDto(row: {
  id: string;
  orchestrationId: string;
  taskId: string | null;
  threadId: string | null;
  name: string;
  role: string;
  harnessId: string;
  modelLabel: string | null;
  prompt: string;
  status: string;
  lastError: string | null;
  resultSummary: string | null;
  orderIndex: number;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): WorkerDto {
  return {
    id: row.id,
    orchestrationId: row.orchestrationId,
    taskId: row.taskId,
    threadId: row.threadId,
    name: row.name,
    role: row.role,
    harnessId: row.harnessId,
    modelLabel: row.modelLabel,
    prompt: row.prompt,
    status: row.status,
    lastError: row.lastError,
    resultSummary: row.resultSummary,
    orderIndex: row.orderIndex,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toEventDto(row: {
  id: string;
  orchestrationId: string;
  workerId: string | null;
  kind: string;
  payload: unknown;
  consumedAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    orchestrationId: row.orchestrationId,
    workerId: row.workerId,
    kind: row.kind,
    payload: row.payload,
    consumedAt: row.consumedAt ? row.consumedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

// ---------- Event bus + waiters ----------

type BusEvent = { type: string; data: unknown };
type BusListener = (event: BusEvent) => void;
const buses = new Map<string, Set<BusListener>>();

export function subscribeOrchestration(
  orchestrationId: string,
  listener: BusListener,
): () => void {
  let set = buses.get(orchestrationId);
  if (!set) {
    set = new Set();
    buses.set(orchestrationId, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set && set.size === 0) buses.delete(orchestrationId);
  };
}

export function publishOrchestration(
  orchestrationId: string,
  type: string,
  data: unknown,
): void {
  const set = buses.get(orchestrationId);
  if (!set) return;
  for (const listener of [...set]) {
    try {
      listener({ type, data });
    } catch {
      /* subscriber gone */
    }
  }
}

// ---------- Runtime state ----------

interface WorkerRuntime {
  running: boolean;
  queue: string[];
  cancelled: boolean;
  done: Promise<void> | null;
}

interface OrchRuntime {
  leadRunning: boolean;
  leadStarting: boolean;
  leadQueue: string[];
  wakeTimer: ReturnType<typeof setTimeout> | null;
  waiters: Set<() => void>;
  paused: boolean;
  scheduling: boolean;
  scheduleAgain: boolean;
  workers: Map<string, WorkerRuntime>;
}

const runtimes = new Map<string, OrchRuntime>();

function getRuntime(orchestrationId: string): OrchRuntime {
  let rt = runtimes.get(orchestrationId);
  if (!rt) {
    rt = {
      leadRunning: false,
      leadStarting: false,
      leadQueue: [],
      wakeTimer: null,
      waiters: new Set(),
      paused: false,
      scheduling: false,
      scheduleAgain: false,
      workers: new Map(),
    };
    runtimes.set(orchestrationId, rt);
  }
  return rt;
}

function getWorkerRuntime(orchestrationId: string, workerId: string): WorkerRuntime {
  const rt = getRuntime(orchestrationId);
  let wr = rt.workers.get(workerId);
  if (!wr) {
    wr = { running: false, queue: [], cancelled: false, done: null };
    rt.workers.set(workerId, wr);
  }
  return wr;
}

export function isLeadRunning(orchestrationId: string): boolean {
  const rt = runtimes.get(orchestrationId);
  return Boolean(rt && (rt.leadRunning || rt.leadStarting));
}

// ---------- Test seams ----------

export interface OrchestratorDeps {
  executeTurn: (
    thread: ThreadDto,
    run: ThreadRun,
    input: { prompt: string; model?: string; mode?: "plan" | "build" },
    options?: ExecuteThreadTurnOptions,
  ) => Promise<{ hadError: boolean; assistantText: string; error: string | null }>;
  createTask: typeof createTask;
  backendBaseUrl: () => string;
}

function defaultBackendBaseUrl(): string {
  if (process.env.INFINITE_BACKEND_URL) return process.env.INFINITE_BACKEND_URL.replace(/\/$/, "");
  return `http://127.0.0.1:${process.env.WS_PORT || 7891}`;
}

let deps: OrchestratorDeps = {
  executeTurn: executeThreadTurn,
  createTask,
  backendBaseUrl: defaultBackendBaseUrl,
};

export function setOrchestratorDepsForTests(partial: Partial<OrchestratorDeps>): void {
  deps = { ...deps, ...partial };
}

export function resetOrchestratorDepsForTests(): void {
  deps = {
    executeTurn: executeThreadTurn,
    createTask,
    backendBaseUrl: defaultBackendBaseUrl,
  };
}

function bridgePath(): string {
  const local = fileURLToPath(new URL("./orchestration-mcp-bridge.mjs", import.meta.url));
  if (existsSync(local)) return local;
  const repo = path.resolve(process.cwd(), "server/lib/orchestration-mcp-bridge.mjs");
  if (existsSync(repo)) return repo;
  return local;
}

export function orchestratorMcpServer(token: string): HarnessMcpServer {
  return {
    name: "infinite-orchestrator",
    command: process.execPath,
    args: [bridgePath()],
    env: {
      INFINITE_MCP_URL: `${deps.backendBaseUrl()}/api/orchestrator/mcp`,
      INFINITE_MCP_TOKEN: token,
    },
  };
}

// ---------- Token auth ----------

export interface McpAuthContext {
  role: "lead" | "worker";
  orchestrationId: string;
  workerId?: string;
}

export async function resolveMcpToken(token: string): Promise<McpAuthContext | null> {
  if (!token) return null;
  const worker = await prisma.worker.findUnique({ where: { mcpToken: token } });
  if (worker) {
    return { role: "worker", orchestrationId: worker.orchestrationId, workerId: worker.id };
  }
  const orch = await prisma.orchestration.findUnique({ where: { mcpToken: token } });
  if (orch) return { role: "lead", orchestrationId: orch.id };
  return null;
}

// ---------- Events ----------

export async function pushOrchestrationEvent(
  orchestrationId: string,
  kind: string,
  payload: Record<string, unknown>,
  workerId?: string | null,
) {
  const row = await prisma.orchestrationEvent.create({
    data: {
      orchestrationId,
      workerId: workerId ?? null,
      kind,
      payload: payload as Prisma.InputJsonValue,
    },
  });
  const dto = toEventDto(row);
  publishOrchestration(orchestrationId, "event", dto);
  notifyWaiters(orchestrationId);
  void maybeScheduleWake(orchestrationId);
  return dto;
}

function notifyWaiters(orchestrationId: string): void {
  const rt = runtimes.get(orchestrationId);
  if (!rt || rt.waiters.size === 0) return;
  for (const fn of [...rt.waiters]) {
    try {
      fn();
    } catch {
      /* gone */
    }
  }
}

export function waitForOrchestrationEvent(
  orchestrationId: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<boolean> {
  const rt = getRuntime(orchestrationId);
  return new Promise((resolve) => {
    let done = false;
    const finish = (notified: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      rt.waiters.delete(onNotify);
      signal?.removeEventListener("abort", onAbort);
      resolve(notified);
    };
    const onNotify = () => finish(true);
    const onAbort = () => finish(false);
    const timer = setTimeout(() => finish(false), Math.max(0, timeoutMs));
    timer.unref?.();
    rt.waiters.add(onNotify);
    if (signal) {
      if (signal.aborted) {
        finish(false);
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });
}

export async function waitForWorkerEvents(
  orchestrationId: string,
  workerIds: string[] | undefined,
  timeoutMsInput: number | undefined,
  signal?: AbortSignal,
): Promise<{ events: ReturnType<typeof toEventDto>[]; timedOut: boolean }> {
  const timeoutMs = clampNumber(timeoutMsInput, 30_000, 0, WAIT_TIMEOUT_CAP_MS);
  const deadline = Date.now() + timeoutMs;
  const ignoredKinds = ["worker_spawned", "user_message"];
  const whereBase = {
    orchestrationId,
    consumedAt: null,
    kind: { notIn: ignoredKinds },
    ...(workerIds && workerIds.length > 0 ? { workerId: { in: workerIds } } : {}),
  };
  for (;;) {
    const rows = await prisma.orchestrationEvent.findMany({
      where: whereBase,
      orderBy: { createdAt: "asc" },
      take: 100,
    });
    if (rows.length > 0) {
      await prisma.orchestrationEvent.updateMany({
        where: { id: { in: rows.map((r) => r.id) } },
        data: { consumedAt: new Date() },
      });
      return { events: rows.map(toEventDto), timedOut: false };
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0 || signal?.aborted) return { events: [], timedOut: true };
    const notified = await waitForOrchestrationEvent(orchestrationId, remaining, signal);
    if (!notified && Date.now() >= deadline) return { events: [], timedOut: true };
  }
}

export function formatEventDigest(
  events: Array<{ kind: string; payload: unknown; workerId?: string | null }>,
): string {
  const lines = events.map((event) => {
    const payload = (event.payload ?? {}) as Record<string, unknown>;
    const name =
      (typeof payload.name === "string" && payload.name) ||
      (typeof payload.workerName === "string" && payload.workerName) ||
      event.workerId ||
      "worker";
    const detail =
      (typeof payload.summary === "string" && payload.summary) ||
      (typeof payload.resultSummary === "string" && payload.resultSummary) ||
      (typeof payload.message === "string" && payload.message) ||
      (typeof payload.error === "string" && payload.error) ||
      (typeof payload.status === "string" && payload.status) ||
      JSON.stringify(payload);
    return `- ${event.kind} · ${name}: ${truncate(String(detail), 500)}`;
  });
  return lines.join("\n");
}

// ---------- Lead auto-wake + turn scheduling ----------

async function maybeScheduleWake(orchestrationId: string): Promise<void> {
  const orch = await prisma.orchestration.findUnique({ where: { id: orchestrationId } });
  if (!orch || !isOrchestrationActive(orch.status) || !orch.leadThreadId) return;
  const rt = getRuntime(orchestrationId);
  if (rt.paused || rt.leadRunning || rt.leadStarting || rt.wakeTimer) return;
  rt.wakeTimer = setTimeout(() => {
    rt.wakeTimer = null;
    void wakeLeadWithPendingEvents(orchestrationId);
  }, WAKE_DELAY_MS);
  rt.wakeTimer.unref?.();
}

async function wakeLeadWithPendingEvents(orchestrationId: string): Promise<void> {
  const orch = await prisma.orchestration.findUnique({ where: { id: orchestrationId } });
  if (!orch || !isOrchestrationActive(orch.status) || !orch.leadThreadId) return;
  const rt = getRuntime(orchestrationId);
  if (rt.paused || rt.leadRunning || rt.leadStarting) return;
  const rows = await prisma.orchestrationEvent.findMany({
    where: {
      orchestrationId,
      consumedAt: null,
      kind: { notIn: ["worker_spawned", "user_message"] },
    },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  if (rows.length === 0) return;
  await prisma.orchestrationEvent.updateMany({
    where: { id: { in: rows.map((r) => r.id) } },
    data: { consumedAt: new Date() },
  });
  const digest = formatEventDigest(rows);
  launchLeadTurn(
    orchestrationId,
    `Worker updates arrived:\n${digest}\n\nReview the updates (use list_workers / wait_for_workers / get_worker_output as needed), act if needed, and call finish_orchestration when the goal is done.`,
  );
}

function leadSystemPrompt(goal: string): string {
  return [
    "You are the lead orchestrator agent for Infinite.",
    "Your job is to plan, delegate, and supervise workers — do not edit project files yourself.",
    "Use the `infinite-orchestrator` MCP tools to manage workers:",
    "- spawn_worker to create workers (they work in isolated git worktrees by default; use workspace:\"shared\" for read-only review workers)",
    "- wait_for_workers to receive worker done/error/feedback/question/permission events",
    "- send_worker_message for follow-ups, get_worker_output/get_worker_diff to inspect progress, answer_worker to resolve questions/permissions",
    "- stop_worker / retry_worker to control failures, list_workers to inspect status",
    "Workers can call feedback_to_orchestrator to report progress/blockers/questions.",
    "Finish by calling finish_orchestration with a concise summary of what was done and anything left open.",
    "",
    `Goal: ${goal}`,
  ].join("\n");
}

function launchLeadTurn(orchestrationId: string, prompt: string): boolean {
  const rt = getRuntime(orchestrationId);
  if (rt.leadRunning || rt.leadStarting) {
    rt.leadQueue.push(prompt);
    return false;
  }
  rt.leadStarting = true;
  void runLeadTurn(orchestrationId, prompt).catch((err) => {
    logger.error("[Orchestrator] lead turn crashed", {
      orchestrationId,
      error: err instanceof Error ? err.message : String(err),
    });
  });
  return true;
}

async function runLeadTurn(orchestrationId: string, prompt: string): Promise<void> {
  const rt = getRuntime(orchestrationId);
  let result: { hadError: boolean; assistantText: string; error: string | null } | null = null;
  try {
    const orch = await prisma.orchestration.findUnique({ where: { id: orchestrationId } });
    if (!orch || !orch.leadThreadId) return;
    const thread = await getThread(orch.leadThreadId);
    if (!thread) throw new Error("Lead thread not found");
    const run = createRun(thread.id);
    if (!run) throw new Error("Lead thread is already running");
    rt.leadStarting = false;
    rt.leadRunning = true;
    logger.info("[Orchestrator] lead turn start", { orchestrationId });
    result = await deps.executeTurn(
      thread,
      run,
      { prompt, model: orch.modelLabel ?? undefined, mode: "build" },
      {
        mcpServers: [orchestratorMcpServer(orch.mcpToken)],
        onEvent: (event) => {
          publishOrchestration(orchestrationId, "lead-output", { event });
        },
      },
    );
  } catch (err) {
    result = {
      hadError: true,
      assistantText: "",
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    rt.leadStarting = false;
    rt.leadRunning = false;
  }

  const row = await prisma.orchestration.findUnique({ where: { id: orchestrationId } }).catch(() => null);
  if (row && isOrchestrationActive(row.status)) {
    if (result?.hadError) {
      const aborted = row.status === "cancelled";
      if (!aborted) {
        await prisma.orchestration.update({
          where: { id: orchestrationId },
          data: { status: "error", lastError: result.error ?? "Lead turn failed" },
        });
        publishOrchestration(orchestrationId, "orchestration", {
          id: orchestrationId,
          status: "error",
          lastError: result.error ?? "Lead turn failed",
        });
      }
    } else if (rt.leadQueue.length > 0) {
      // handled below
    } else {
      await settleAfterLeadTurn(orchestrationId, result?.assistantText ?? "");
    }
  }

  if (rt.leadQueue.length > 0) {
    const next = rt.leadQueue.shift() as string;
    launchLeadTurn(orchestrationId, next);
  } else if (result && !result.hadError) {
    void maybeScheduleWake(orchestrationId);
  }
}

async function settleAfterLeadTurn(orchestrationId: string, assistantText: string): Promise<void> {
  const orch = await prisma.orchestration.findUnique({ where: { id: orchestrationId } });
  if (!orch || !isOrchestrationActive(orch.status)) return;
  const activeWorkers = await prisma.worker.count({
    where: { orchestrationId, status: { in: ["queued", "running", "waiting"] } },
  });
  const pendingEvents = await prisma.orchestrationEvent.count({
    where: {
      orchestrationId,
      consumedAt: null,
      kind: { notIn: ["worker_spawned", "user_message"] },
    },
  });
  if (activeWorkers > 0 || pendingEvents > 0) {
    await prisma.orchestration.update({
      where: { id: orchestrationId },
      data: { status: "waiting" },
    });
    publishOrchestration(orchestrationId, "orchestration", {
      id: orchestrationId,
      status: "waiting",
    });
    return;
  }
  const summary = assistantText.trim() || null;
  await prisma.orchestration.update({
    where: { id: orchestrationId },
    data: { status: "done", finalSummary: summary },
  });
  publishOrchestration(orchestrationId, "orchestration", {
    id: orchestrationId,
    status: "done",
    finalSummary: summary,
  });
}

// ---------- Orchestration CRUD ----------

export async function listOrchestrations(projectId: string) {
  const rows = await prisma.orchestration.findMany({
    where: { projectId },
    orderBy: { createdAt: "desc" },
    include: { workers: { select: { status: true } } },
  });
  return rows.map((row) => {
    const counts: Record<string, number> = {};
    for (const w of row.workers) counts[w.status] = (counts[w.status] ?? 0) + 1;
    return { ...toOrchestrationDto(row), workerCounts: counts, workerCount: row.workers.length };
  });
}

export async function getOrchestrationRow(id: string) {
  return prisma.orchestration.findUnique({ where: { id } });
}

export interface CreateOrchestrationInput {
  projectId: string;
  goal: string;
  title?: string;
  harnessId?: string;
  modelLabel?: string | null;
  maxConcurrency?: number;
  maxWorkers?: number;
}

export async function createOrchestration(input: CreateOrchestrationInput) {
  const goal = input.goal?.trim();
  if (!goal) throw new Error("goal is required");
  const project = await prisma.project.findFirst({
    where: { id: input.projectId, userId: "local-user" },
  });
  if (!project) throw new Error("Project not found");
  const harnessId = (input.harnessId?.trim() || "claude") as string;
  if (!isHarnessId(harnessId)) throw new Error(`Unknown harness: ${harnessId}`);
  const harness = getHarness(harnessId);
  if (!harness || harness.protocol !== "thread") {
    throw new Error(`${harness?.label ?? harnessId} is not available for orchestration yet`);
  }
  if (!harness.capabilities.mcp) {
    throw new Error(
      `${harness.label} has no verified MCP support and cannot be the orchestration lead yet`,
    );
  }
  const limits = normalizeLimits(input);
  const title = truncate(input.title?.trim() || goal.replace(/\s+/g, " "), 80);
  const row = await prisma.orchestration.create({
    data: {
      projectId: input.projectId,
      title,
      goal,
      harnessId,
      modelLabel: input.modelLabel?.trim() || null,
      maxConcurrency: limits.maxConcurrency,
      maxWorkers: limits.maxWorkers,
      mcpToken: newToken(),
      status: "idle",
    },
  });
  const dto = toOrchestrationDto(row);
  publishOrchestration(dto.id, "orchestration", dto);
  return dto;
}

export async function getOrchestrationDetail(id: string) {
  const orch = await prisma.orchestration.findUnique({
    where: { id },
    include: {
      workers: { orderBy: { orderIndex: "asc" } },
      events: { orderBy: { createdAt: "desc" }, take: 100 },
    },
  });
  if (!orch) return null;
  const taskIds = orch.workers.map((w) => w.taskId).filter((v): v is string => Boolean(v));
  const threadIds = orch.workers.map((w) => w.threadId).filter((v): v is string => Boolean(v));
  const [tasks, threads, leadThread] = await Promise.all([
    taskIds.length
      ? prisma.task.findMany({
          where: { id: { in: taskIds } },
          select: { id: true, name: true, branch: true, directory: true, port: true },
        })
      : Promise.resolve([]),
    threadIds.length
      ? prisma.agentThread.findMany({
          where: { id: { in: threadIds } },
          select: { id: true, status: true },
        })
      : Promise.resolve([]),
    orch.leadThreadId
      ? prisma.agentThread.findUnique({
          where: { id: orch.leadThreadId },
          select: { id: true, status: true, title: true, harnessId: true, modelLabel: true },
        })
      : Promise.resolve(null),
  ]);
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const threadById = new Map(threads.map((t) => [t.id, t]));
  return {
    ...toOrchestrationDto(orch),
    leadThread,
    workers: orch.workers.map((w) => ({
      ...toWorkerDto(w),
      task: w.taskId ? taskById.get(w.taskId) ?? null : null,
      thread: w.threadId ? threadById.get(w.threadId) ?? null : null,
    })),
    events: [...orch.events].reverse().map(toEventDto),
  };
}

export async function startOrchestration(id: string) {
  const orch = await prisma.orchestration.findUnique({ where: { id } });
  if (!orch) throw new Error("Orchestration not found");
  if (!isOrchestrationActive(orch.status)) {
    throw new Error(`Orchestration is ${orch.status}`);
  }
  let leadThreadId = orch.leadThreadId;
  let isNew = false;
  if (!leadThreadId) {
    const thread = await createThread({
      scopeId: orch.projectId,
      harnessId: orch.harnessId as ThreadHarnessId,
      title: truncate(orch.title, 80),
      modelLabel: orch.modelLabel,
    });
    leadThreadId = thread.id;
    isNew = true;
  }
  const updated = await prisma.orchestration.update({
    where: { id },
    data: { status: "running", leadThreadId, lastError: null },
  });
  const rt = getRuntime(id);
  rt.paused = false;
  publishOrchestration(id, "orchestration", toOrchestrationDto(updated));
  const prompt = isNew
    ? leadSystemPrompt(orch.goal)
    : "Continue orchestrating. Review the current workers and events, act as needed, and call finish_orchestration when the goal is done.";
  launchLeadTurn(id, prompt);
  void scheduleWorkers(id);
  return getOrchestrationDetail(id);
}

export async function sendLeadMessage(id: string, promptInput: string) {
  const prompt = promptInput.trim();
  if (!prompt) throw new Error("prompt is required");
  const orch = await prisma.orchestration.findUnique({ where: { id } });
  if (!orch) throw new Error("Orchestration not found");
  if (!isOrchestrationActive(orch.status)) throw new Error(`Orchestration is ${orch.status}`);
  if (!orch.leadThreadId) throw new Error("Start the orchestration before sending messages");
  const rt = getRuntime(id);
  rt.paused = false;
  if (orch.status !== "running") {
    await prisma.orchestration.update({ where: { id }, data: { status: "running" } });
    publishOrchestration(id, "orchestration", { id, status: "running" });
  }
  const queued = isLeadRunning(id);
  launchLeadTurn(id, prompt);
  return { ok: true, queued };
}

export async function pauseOrchestration(id: string, interrupt = false) {
  const orch = await prisma.orchestration.findUnique({ where: { id } });
  if (!orch) throw new Error("Orchestration not found");
  if (!isOrchestrationActive(orch.status)) throw new Error(`Orchestration is ${orch.status}`);
  const rt = getRuntime(id);
  rt.paused = true;
  if (rt.wakeTimer) {
    clearTimeout(rt.wakeTimer);
    rt.wakeTimer = null;
  }
  await prisma.orchestration.update({ where: { id }, data: { status: "waiting" } });
  publishOrchestration(id, "orchestration", { id, status: "waiting" });
  if (interrupt) {
    const active = await prisma.worker.findMany({
      where: { orchestrationId: id, status: { in: ["running", "waiting"] } },
    });
    for (const w of active) await stopWorker(w.id, "paused");
  }
  return getOrchestrationDetail(id);
}

export async function resumeOrchestration(id: string) {
  const orch = await prisma.orchestration.findUnique({ where: { id } });
  if (!orch) throw new Error("Orchestration not found");
  if (!isOrchestrationActive(orch.status)) throw new Error(`Orchestration is ${orch.status}`);
  const rt = getRuntime(id);
  rt.paused = false;
  await prisma.orchestration.update({ where: { id }, data: { status: "running" } });
  publishOrchestration(id, "orchestration", { id, status: "running" });
  void scheduleWorkers(id);
  if (orch.leadThreadId) {
    launchLeadTurn(
      id,
      "The orchestration was resumed. Review worker status and events, continue supervising, and call finish_orchestration when the goal is done.",
    );
  }
  return getOrchestrationDetail(id);
}

export async function cancelOrchestration(id: string) {
  const orch = await prisma.orchestration.findUnique({ where: { id } });
  if (!orch) throw new Error("Orchestration not found");
  const rt = getRuntime(id);
  rt.paused = true;
  if (rt.wakeTimer) {
    clearTimeout(rt.wakeTimer);
    rt.wakeTimer = null;
  }
  rt.leadQueue.length = 0;
  if (orch.leadThreadId) interruptRun(orch.leadThreadId);
  await prisma.orchestration.update({
    where: { id },
    data: { status: "cancelled" },
  });
  const workers = await prisma.worker.findMany({
    where: { orchestrationId: id, status: { in: ["queued", "running", "waiting"] } },
  });
  for (const w of workers) await stopWorker(w.id, "orchestration cancelled");
  publishOrchestration(id, "orchestration", { id, status: "cancelled" });
  return getOrchestrationDetail(id);
}

export async function finishOrchestration(id: string, summary: string, force = false) {
  const orch = await prisma.orchestration.findUnique({ where: { id } });
  if (!orch) throw new Error("Orchestration not found");
  const active = await prisma.worker.findMany({
    where: { orchestrationId: id, status: { in: ["queued", "running", "waiting"] } },
  });
  if (active.length > 0 && !force) {
    throw new Error(
      `Cannot finish: ${active.length} worker(s) still active (${active
        .map((w) => `${w.name}:${w.status}`)
        .join(", ")})`,
    );
  }
  for (const w of active) await stopWorker(w.id, "orchestration finished");
  const rt = getRuntime(id);
  rt.paused = true;
  if (rt.wakeTimer) {
    clearTimeout(rt.wakeTimer);
    rt.wakeTimer = null;
  }
  rt.leadQueue.length = 0;
  const finalSummary = summary.trim() || null;
  await prisma.orchestration.update({
    where: { id },
    data: { status: "done", finalSummary, lastError: null },
  });
  publishOrchestration(id, "orchestration", { id, status: "done", finalSummary });
  return getOrchestrationDetail(id);
}

export async function deleteOrchestration(id: string, deleteTasks = false) {
  const orch = await prisma.orchestration.findUnique({
    where: { id },
    include: { workers: true },
  });
  if (!orch) return false;
  if (isOrchestrationActive(orch.status)) {
    await cancelOrchestration(id).catch(() => null);
  }
  if (deleteTasks) {
    for (const w of orch.workers) {
      if (!w.taskId) continue;
      const task = await prisma.task.findUnique({ where: { id: w.taskId } });
      if (!task) continue;
      try {
        const host = await projectHost(task.projectId);
        if (host) await removeWorktree(host.git, task.directory, true);
      } catch {
        /* best effort */
      }
      await prisma.$transaction([
        prisma.agentThread.deleteMany({ where: { taskId: task.id } }),
        prisma.task.deleteMany({ where: { id: task.id } }),
      ]);
    }
  }
  await prisma.orchestration.delete({ where: { id } });
  runtimes.delete(id);
  return true;
}

// ---------- Workers ----------

export interface SpawnWorkerInput {
  orchestrationId: string;
  name?: string;
  role?: string;
  prompt: string;
  harnessId?: string;
  model?: string | null;
  workspace?: "task" | "shared";
  by?: "lead" | "user";
}

export async function spawnWorker(input: SpawnWorkerInput) {
  const orch = await prisma.orchestration.findUnique({ where: { id: input.orchestrationId } });
  if (!orch) throw new Error("Orchestration not found");
  if (orch.status === "done" || orch.status === "cancelled") {
    throw new Error(`Orchestration is ${orch.status}`);
  }
  const prompt = input.prompt?.trim();
  if (!prompt) throw new Error("prompt is required");
  const count = await prisma.worker.count({ where: { orchestrationId: orch.id } });
  if (count >= orch.maxWorkers) {
    throw new Error(`Worker limit reached (${orch.maxWorkers})`);
  }
  const harnessId = (input.harnessId?.trim() || orch.harnessId) as string;
  if (!isHarnessId(harnessId)) throw new Error(`Unknown harness: ${harnessId}`);
  const harness = getHarness(harnessId);
  if (!harness || harness.protocol !== "thread") {
    throw new Error(`${harness?.label ?? harnessId} is not available for orchestration workers yet`);
  }
  const workspace = input.workspace === "shared" ? "shared" : "task";
  const name = input.name?.trim() || `worker-${count + 1}`;
  const role = input.role?.trim() || "worker";
  let taskId: string | null = null;
  let threadTaskId: string | null = null;
  let createdTaskId: string | null = null;
  let taskDirectory: string | null = null;
  if (workspace === "task") {
    const task = await deps.createTask({ projectId: orch.projectId, name });
    taskId = task.id;
    threadTaskId = task.id;
    createdTaskId = task.id;
    taskDirectory = task.directory;
  }
  let thread;
  try {
    thread = await createThread({
      scopeId: threadTaskId ?? orch.projectId,
      harnessId: harnessId,
      title: name,
      modelLabel: input.model ?? null,
      taskId: threadTaskId,
    });
  } catch (err) {
    // Don't leave an orphan task/branch/worktree behind when thread creation fails.
    if (createdTaskId) {
      try {
        const host = await projectHost(orch.projectId);
        if (host && taskDirectory) await removeWorktree(host.git, taskDirectory, true);
      } catch {
        /* best effort */
      }
      await prisma.agentThread.deleteMany({ where: { taskId: createdTaskId } }).catch(() => {});
      await prisma.task.deleteMany({ where: { id: createdTaskId } }).catch(() => {});
    }
    throw err;
  }
  const row = await prisma.worker.create({
    data: {
      orchestrationId: orch.id,
      taskId,
      threadId: thread.id,
      mcpToken: newToken(),
      name,
      role,
      harnessId,
      modelLabel: input.model?.trim() || null,
      prompt,
      status: "queued",
      orderIndex: count,
    },
  });
  const dto = toWorkerDto(row);
  await pushOrchestrationEvent(
    orch.id,
    "worker_spawned",
    { workerId: dto.id, name: dto.name, status: dto.status, taskId, workspace },
    dto.id,
  );
  publishOrchestration(orch.id, "worker", dto);
  void scheduleWorkers(orch.id);
  return dto;
}

export async function listWorkers(orchestrationId: string) {
  const workers = await prisma.worker.findMany({
    where: { orchestrationId },
    orderBy: { orderIndex: "asc" },
  });
  const taskIds = workers.map((w) => w.taskId).filter((v): v is string => Boolean(v));
  const tasks = taskIds.length
    ? await prisma.task.findMany({
        where: { id: { in: taskIds } },
        select: { id: true, name: true, branch: true, directory: true, port: true },
      })
    : [];
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  return workers.map((w) => ({
    ...toWorkerDto(w),
    task: w.taskId ? taskById.get(w.taskId) ?? null : null,
  }));
}

export async function getWorkerRow(workerId: string) {
  return prisma.worker.findUnique({ where: { id: workerId } });
}

export async function scheduleWorkers(orchestrationId: string): Promise<void> {
  const rt = getRuntime(orchestrationId);
  if (rt.scheduling) {
    rt.scheduleAgain = true;
    return;
  }
  rt.scheduling = true;
  try {
    do {
      rt.scheduleAgain = false;
      if (rt.paused) break;
      const orch = await prisma.orchestration.findUnique({ where: { id: orchestrationId } });
      if (!orch || !isOrchestrationActive(orch.status)) break;
      let active = await prisma.worker.count({
        where: { orchestrationId, status: { in: ["running", "waiting"] } },
      });
      const queued = await prisma.worker.findMany({
        where: { orchestrationId, status: "queued" },
        orderBy: { orderIndex: "asc" },
      });
      for (const worker of queued) {
        if (active >= orch.maxConcurrency) break;
        const wr = getWorkerRuntime(orchestrationId, worker.id);
        if (wr.running) continue;
        active += 1;
        const wasStarted = Boolean(worker.startedAt);
        // Mark running synchronously so a stop() racing the DB update below
        // cannot cancel a queued worker and then have the loop start it anyway.
        wr.running = true;
        wr.cancelled = false;
        let resolveDone: () => void = () => {};
        wr.done = new Promise<void>((resolve) => {
          resolveDone = resolve;
        });
        let updated;
        try {
          updated = await prisma.worker.update({
            where: { id: worker.id },
            data: {
              status: "running",
              startedAt: worker.startedAt ?? new Date(),
              finishedAt: null,
              lastError: null,
            },
          });
        } catch (err) {
          wr.running = false;
          wr.done = null;
          resolveDone();
          throw err;
        }
        publishOrchestration(orchestrationId, "worker", toWorkerDto(updated));
        void runWorkerLoop(worker.id, wasStarted, resolveDone);
      }
    } while (rt.scheduleAgain);
  } finally {
    rt.scheduling = false;
  }
}

async function runWorkerLoop(
  workerId: string,
  wasStarted: boolean,
  resolveDone: () => void,
): Promise<void> {
  let loopOrchestrationId: string | null = null;
  let wr: WorkerRuntime | null = null;
  try {
    const initial = await prisma.worker.findUnique({ where: { id: workerId } });
    if (!initial) return;
    const orchestrationId = initial.orchestrationId;
    loopOrchestrationId = orchestrationId;
    wr = getWorkerRuntime(orchestrationId, workerId);

    if (wr.cancelled) {
      await finishWorker(workerId, orchestrationId, "cancelled", {
        message: "stopped",
      });
      return;
    }

    // Pick the first prompt: a queued follow-up replaces the initial prompt
    // only when this worker already ran before.
    let prompt = initial.prompt;
    if (wasStarted && wr.queue.length > 0) {
      prompt = wr.queue.shift() as string;
    }

    for (;;) {
      if (wr.cancelled) {
        await finishWorker(workerId, orchestrationId, "cancelled", {
          message: "stopped",
        });
        wr.queue.length = 0;
        break;
      }
      const worker = await prisma.worker.findUnique({ where: { id: workerId } });
      if (!worker || !worker.threadId) break;
      const thread = await getThread(worker.threadId);
      if (!thread) throw new Error("Worker thread not found");
      if (wr.cancelled) {
        await finishWorker(workerId, orchestrationId, "cancelled", {
          message: "stopped",
        });
        wr.queue.length = 0;
        break;
      }
      const run = createRun(thread.id);
      if (!run) throw new Error("Worker thread is already running");
      const mcpServers = [orchestratorMcpServer(worker.mcpToken)];
      const result = await deps.executeTurn(
        thread,
        run,
        { prompt, model: worker.modelLabel ?? undefined, mode: "build" },
        {
          mcpServers,
          onEvent: (event: HarnessEvent) => {
            publishOrchestration(orchestrationId, "worker-output", { workerId, event });
            if (event.type === "permission") {
              void markWorkerWaiting(workerId, "worker_permission", {
                workerId,
                name: worker.name,
                requestId: event.requestID,
                label: event.label,
                detail: event.detail,
              });
            } else if (event.type === "question") {
              const q = event.question;
              void markWorkerWaiting(workerId, "worker_question", {
                workerId,
                name: worker.name,
                requestId: q.requestID,
                questions: q.questions,
              });
            }
          },
        },
      );

      if (wr.cancelled) {
        await finishWorker(workerId, orchestrationId, "cancelled", {
          cancelled: true,
        });
        wr.queue.length = 0;
        break;
      }
      if (wr.cancelled) {
        await finishWorker(workerId, orchestrationId, "cancelled", {
          message: "stopped",
        });
        wr.queue.length = 0;
        break;
      }
      if (result.hadError) {
        const error = result.error ?? "Worker turn failed";
        const summary = result.assistantText.trim() || null;
        await prisma.worker.update({
          where: { id: workerId },
          data: { resultSummary: summary ?? undefined },
        });
        if (wr.cancelled) {
          await finishWorker(workerId, orchestrationId, "cancelled", {
            message: "stopped",
          });
          break;
        }
        await finishWorker(workerId, orchestrationId, "error", {
          error,
          resultSummary: summary,
          message: error,
        });
        break;
      }

      // Keep follow-ups queued while this turn ran.
      if (wr.queue.length > 0) {
        prompt = wr.queue.shift() as string;
        await prisma.worker.update({
          where: { id: workerId },
          data: { status: "running", lastError: null },
        });
        continue;
      }

      const summary = truncate(result.assistantText.trim(), 4000);
      await prisma.worker.update({
        where: { id: workerId },
        data: { resultSummary: summary || null },
      });
      if (wr.cancelled) {
        await finishWorker(workerId, orchestrationId, "cancelled", {
          message: "stopped",
        });
        break;
      }
      await finishWorker(workerId, orchestrationId, "done", {
        resultSummary: summary || null,
        summary: summary || null,
      });
      break;
    }
  } catch (err) {
    if (!loopOrchestrationId) {
      logger.error("[Orchestrator] worker loop crashed before start", {
        workerId,
        error: err instanceof Error ? err.message : String(err),
      });
    } else if (wr?.cancelled) {
      await finishWorker(workerId, loopOrchestrationId, "cancelled", {
        message: "stopped",
      });
    } else {
      const message = err instanceof Error ? err.message : String(err);
      await finishWorker(workerId, loopOrchestrationId, "error", {
        error: message,
        message,
      });
    }
  } finally {
    if (wr) {
      wr.running = false;
      wr.cancelled = false;
      wr.done = null;
    }
    resolveDone();
    if (loopOrchestrationId) {
      const orch = await prisma.orchestration
        .findUnique({ where: { id: loopOrchestrationId } })
        .catch(() => null);
      if (orch && isOrchestrationActive(orch.status)) {
        void scheduleWorkers(loopOrchestrationId);
      }
    }
  }
}

function workerHasPendingInteraction(threadId: string | null): boolean {
  if (!threadId) return false;
  return pendingPermissions(threadId).length > 0 || pendingQuestions(threadId).length > 0;
}

async function markWorkerWaiting(
  workerId: string,
  kind: "worker_permission" | "worker_question",
  payload: Record<string, unknown>,
): Promise<void> {
  const worker = await prisma.worker.findUnique({ where: { id: workerId } });
  if (!worker) return;
  const requestId = typeof payload.requestId === "string" ? payload.requestId : "";
  const stillPending = () => {
    if (!worker.threadId) return false;
    if (kind === "worker_permission") {
      return pendingPermissions(worker.threadId).some((p) => p.requestID === requestId);
    }
    return pendingQuestions(worker.threadId).some((q) => q.requestID === requestId);
  };
  if (!stillPending()) return;

  const current = await prisma.worker.findUnique({ where: { id: workerId } });
  if (!current) return;
  if (current.status !== "waiting") {
    const changed = await prisma.worker.updateMany({
      where: { id: workerId, status: { in: ["running", "waiting"] } },
      data: { status: "waiting" },
    });
    if (changed.count === 0) return;
  }
  // The request could have been answered while the update was in flight; only
  // keep the waiting state while the thread still has a pending interaction.
  if (!workerHasPendingInteraction(worker.threadId)) {
    const restored = await prisma.worker.updateMany({
      where: { id: workerId, status: "waiting" },
      data: { status: "running" },
    });
    if (restored.count > 0) {
      const updated = await prisma.worker.findUnique({ where: { id: workerId } });
      if (updated) {
        publishOrchestration(worker.orchestrationId, "worker", toWorkerDto(updated));
      }
    }
    return;
  }
  const updated = await prisma.worker.findUnique({ where: { id: workerId } });
  if (updated && updated.status === "waiting") {
    publishOrchestration(worker.orchestrationId, "worker", toWorkerDto(updated));
  }
  if (!stillPending()) return;
  await pushOrchestrationEvent(worker.orchestrationId, kind, payload, workerId);
}

async function finishWorker(
  workerId: string,
  orchestrationId: string,
  status: "done" | "error" | "cancelled",
  extra: {
    error?: string;
    resultSummary?: string | null;
    summary?: string | null;
    message?: string;
    cancelled?: boolean;
  },
): Promise<void> {
  const row = await prisma.worker.findUnique({ where: { id: workerId } });
  if (!row) return;
  const updated = await prisma.worker.update({
    where: { id: workerId },
    data: {
      status,
      lastError: extra.error ?? null,
      finishedAt: new Date(),
    },
  });
  publishOrchestration(orchestrationId, "worker", toWorkerDto(updated));
  const kind = status === "done" ? "worker_done" : status === "error" ? "worker_error" : "worker_cancelled";
  await pushOrchestrationEvent(
    orchestrationId,
    kind,
    {
      workerId,
      name: row.name,
      status,
      ...(extra.error ? { error: extra.error } : {}),
      ...(extra.resultSummary ? { resultSummary: extra.resultSummary } : {}),
      ...(extra.summary ? { summary: extra.summary } : {}),
      ...(extra.message ? { message: extra.message } : {}),
    },
    workerId,
  );
}

export async function sendWorkerMessage(workerId: string, messageInput: string) {
  const message = messageInput.trim();
  if (!message) throw new Error("message is required");
  const worker = await prisma.worker.findUnique({ where: { id: workerId } });
  if (!worker) throw new Error("Worker not found");
  if (worker.status === "cancelled") {
    throw new Error("Worker was cancelled — use retry_worker first");
  }
  const wr = getWorkerRuntime(worker.orchestrationId, workerId);
  if (worker.status === "running" || worker.status === "waiting") {
    wr.queue.push(message);
    return { ok: true, queued: true };
  }
  if (worker.status === "queued") {
    wr.queue.push(message);
    void scheduleWorkers(worker.orchestrationId);
    return { ok: true, queued: true };
  }
  // Terminal worker: start a new follow-up turn.
  const updated = await prisma.worker.update({
    where: { id: workerId },
    data: { status: "queued", lastError: null, finishedAt: null },
  });
  wr.queue.push(message);
  publishOrchestration(worker.orchestrationId, "worker", toWorkerDto(updated));
  void scheduleWorkers(worker.orchestrationId);
  return { ok: true, queued: true };
}

export async function stopWorker(workerId: string, reason = "stopped") {
  const worker = await prisma.worker.findUnique({ where: { id: workerId } });
  if (!worker) throw new Error("Worker not found");
  const wr = getWorkerRuntime(worker.orchestrationId, workerId);
  if (worker.status === "queued") {
    wr.queue.length = 0;
    if (!wr.running) {
      await finishWorker(workerId, worker.orchestrationId, "cancelled", {
        message: reason,
      });
      return { ok: true, status: "cancelled" };
    }
    // scheduleWorkers already marked the runtime running but hasn't updated
    // the row yet; the loop will observe the cancel flag and finish as cancelled.
    wr.cancelled = true;
    return { ok: true, status: "cancelled" };
  }
  if (worker.status === "running" || worker.status === "waiting") {
    wr.cancelled = true;
    wr.queue.length = 0;
    if (worker.threadId) interruptRun(worker.threadId);
    if (!wr.running) {
      await finishWorker(workerId, worker.orchestrationId, "cancelled", { message: reason });
    }
    return { ok: true, status: "cancelled" };
  }
  return { ok: true, status: worker.status };
}

export async function retryWorker(workerId: string, promptInput?: string) {
  const worker = await prisma.worker.findUnique({ where: { id: workerId } });
  if (!worker) throw new Error("Worker not found");
  const wr = getWorkerRuntime(worker.orchestrationId, workerId);
  if (worker.status === "running" || worker.status === "waiting" || worker.status === "queued") {
    throw new Error(`Worker is ${worker.status}; stop it before retrying`);
  }
  if (!canRetryWorker(worker.status)) {
    throw new Error(
      `Worker is ${worker.status}; only failed or cancelled workers can be retried (use send_worker_message for follow-ups)`,
    );
  }
  if (wr.running && wr.done) await wr.done;
  const prompt = promptInput?.trim();
  wr.cancelled = false;
  wr.queue.length = 0;
  const updated = await prisma.worker.update({
    where: { id: workerId },
    data: {
      status: "queued",
      ...(prompt ? { prompt } : {}),
      lastError: null,
      finishedAt: null,
    },
  });
  publishOrchestration(worker.orchestrationId, "worker", toWorkerDto(updated));
  await scheduleWorkers(worker.orchestrationId);
  return toWorkerDto(updated);
}

export async function answerWorkerPermission(
  workerId: string,
  requestId: string,
  reply: "once" | "always" | "reject",
  by: "lead" | "user" = "lead",
) {
  const worker = await prisma.worker.findUnique({ where: { id: workerId } });
  if (!worker || !worker.threadId) throw new Error("Worker not found");
  if (!replyPermission(worker.threadId, requestId, reply)) {
    throw new Error("Permission request is not pending");
  }
  if (worker.status === "waiting" && !workerHasPendingInteraction(worker.threadId)) {
    const updated = await prisma.worker.update({
      where: { id: workerId },
      data: { status: "running" },
    });
    publishOrchestration(worker.orchestrationId, "worker", toWorkerDto(updated));
  }
  await pushOrchestrationEvent(
    worker.orchestrationId,
    "worker_permission_resolved",
    { workerId, name: worker.name, requestId, reply, by },
    workerId,
  );
  return { ok: true };
}

export async function answerWorkerQuestion(
  workerId: string,
  requestId: string,
  answers: string[][],
  by: "lead" | "user" = "lead",
) {
  const worker = await prisma.worker.findUnique({ where: { id: workerId } });
  if (!worker || !worker.threadId) throw new Error("Worker not found");
  if (!replyQuestion(worker.threadId, requestId, answers)) {
    throw new Error("Question request is not pending");
  }
  if (worker.status === "waiting" && !workerHasPendingInteraction(worker.threadId)) {
    const updated = await prisma.worker.update({
      where: { id: workerId },
      data: { status: "running" },
    });
    publishOrchestration(worker.orchestrationId, "worker", toWorkerDto(updated));
  }
  await pushOrchestrationEvent(
    worker.orchestrationId,
    "worker_question_resolved",
    { workerId, name: worker.name, requestId, answers, by },
    workerId,
  );
  return { ok: true };
}

export async function getWorkerOutput(workerId: string, tailChars = 4000) {
  const worker = await prisma.worker.findUnique({ where: { id: workerId } });
  if (!worker || !worker.threadId) throw new Error("Worker not found");
  const thread = await getThread(worker.threadId);
  if (!thread) throw new Error("Worker thread not found");
  const messages = await loadThreadMessages(thread);
  const lines: string[] = [];
  for (const message of messages) {
    const parts = Array.isArray(message.parts) ? message.parts : [];
    for (const rawPart of parts) {
      const part = rawPart as Record<string, unknown>;
      if (part.type === "text" && typeof part.text === "string" && part.text.trim()) {
        lines.push(`${message.info.role}: ${part.text}`);
      }
    }
  }
  const full = lines.join("\n");
  const tail = clampNumber(tailChars, 4000, 200, 50_000);
  return {
    workerId,
    name: worker.name,
    status: worker.status,
    chars: full.length,
    text: full.slice(-tail),
  };
}

export async function getWorkerDiff(workerId: string) {
  const worker = await prisma.worker.findUnique({ where: { id: workerId } });
  if (!worker) throw new Error("Worker not found");
  const orch = await prisma.orchestration.findUnique({ where: { id: worker.orchestrationId } });
  if (!orch) throw new Error("Orchestration not found");
  const scopeId = worker.taskId ?? orch.projectId;
  const { createExecutionContext } = await import("../routes/git-lib.js");
  const ctx = await createExecutionContext(scopeId);
  const [status, stat] = await Promise.all([
    ctx.runGit(["status", "--short"]),
    ctx.runGit(["diff", "--stat"]),
  ]);
  return {
    workerId,
    name: worker.name,
    directory: ctx.directory,
    status: status.stdout.trim(),
    diffStat: stat.stdout.trim(),
  };
}

export async function emitUserMessageEvent(orchestrationId: string, prompt: string) {
  return pushOrchestrationEvent(orchestrationId, "user_message", { prompt });
}

// ---------- Recovery ----------

export async function recoverOrchestrations(): Promise<{ workers: number; orchestrations: number }> {
  const workers = await prisma.worker.updateMany({
    where: { status: { in: ["running", "waiting"] } },
    data: { status: "error", lastError: "Interrupted by server restart", finishedAt: new Date() },
  });
  const orchestrations = await prisma.orchestration.updateMany({
    where: { status: "running" },
    data: { status: "waiting" },
  });
  return { workers: workers.count, orchestrations: orchestrations.count };
}

export async function updateOrchestrationTitle(id: string, title: string) {
  const trimmed = title.trim();
  if (!trimmed) throw new Error("title is required");
  const updated = await prisma.orchestration.update({
    where: { id },
    data: { title: truncate(trimmed, 80) },
  });
  if (updated.leadThreadId) await updateThread(updated.leadThreadId, { title: truncate(trimmed, 80) }).catch(() => {});
  return toOrchestrationDto(updated);
}
