import type {
  HarnessEvent,
  HarnessMessagePart,
  HarnessQuestionInfo,
} from "@infinite/shared";
import {
  mergeToolResultIn,
  type OcMessageEntry,
} from "../apps/opencode-parts";

// ---------------------------------------------------------------------------
// Types (mirror server/lib/orchestrator.ts DTOs + SSE bus payloads)
// ---------------------------------------------------------------------------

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

export interface OrchestrationListItem extends OrchestrationDto {
  workerCount: number;
  workerCounts: Record<string, number>;
}

export interface WorkerTaskLink {
  id: string;
  name: string;
  branch: string;
  directory: string;
  port: number | null;
}

export interface WorkerThreadLink {
  id: string;
  status: string;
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
  task?: WorkerTaskLink | null;
  thread?: WorkerThreadLink | null;
}

export interface OrchestrationEventDto {
  id: string;
  orchestrationId: string;
  workerId: string | null;
  kind: string;
  payload: Record<string, unknown>;
  consumedAt: string | null;
  createdAt: string;
}

export interface OrchestrationDetail extends OrchestrationDto {
  leadThread: {
    id: string;
    status: string;
    title: string;
    harnessId: string;
    modelLabel: string | null;
  } | null;
  workers: WorkerDto[];
  events: OrchestrationEventDto[];
}

export type OrchestrationSseEvent =
  | { type: "snapshot"; data: OrchestrationDetail }
  | { type: "orchestration"; data: Partial<OrchestrationDto> & { id: string } }
  | { type: "worker"; data: WorkerDto }
  | { type: "worker-output"; data: { workerId: string; event: HarnessEvent } }
  | { type: "lead-output"; data: { event: HarnessEvent } }
  | { type: "event"; data: OrchestrationEventDto };

export interface WorkerOutputResponse {
  workerId: string;
  name: string;
  status: string;
  chars: number;
  text: string;
}

export interface WorkerDiffResponse {
  workerId: string;
  name: string;
  directory: string;
  status: string;
  diffStat: string;
}

export interface CreateOrchestrationInput {
  goal: string;
  title?: string;
  harnessId?: string;
  modelLabel?: string | null;
  maxConcurrency?: number;
  maxWorkers?: number;
}

export interface SpawnWorkerInput {
  name?: string;
  role?: string;
  prompt: string;
  harnessId?: string;
  model?: string | null;
  workspace?: "task" | "shared";
}

export interface CreatePrResponse {
  ok: boolean;
  url: string | null;
  pullRequest?: unknown;
}

// ---------------------------------------------------------------------------
// REST / SSE client (direct fetch so pure helpers stay check-friendly)
// ---------------------------------------------------------------------------

function apiBase(): string {
  const meta = import.meta as unknown as {
    env?: Record<string, string | undefined>;
  };
  return meta.env?.VITE_API_URL || "";
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${apiBase()}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || `Request failed: ${res.status}`);
  }
  return (await res.json()) as T;
}

const enc = encodeURIComponent;

export const orchestratorApi = {
  list(projectId: string) {
    return requestJson<OrchestrationListItem[]>(
      `/api/projects/${enc(projectId)}/orchestrations`,
    );
  },

  create(projectId: string, input: CreateOrchestrationInput) {
    return requestJson<OrchestrationDto>(
      `/api/projects/${enc(projectId)}/orchestrations`,
      { method: "POST", body: JSON.stringify(input) },
    );
  },

  get(id: string) {
    return requestJson<OrchestrationDetail>(`/api/orchestrations/${enc(id)}`);
  },

  start(id: string) {
    return requestJson<OrchestrationDetail>(
      `/api/orchestrations/${enc(id)}/start`,
      { method: "POST", body: "{}" },
    );
  },

  message(id: string, prompt: string) {
    return requestJson<{ ok: boolean; queued: boolean }>(
      `/api/orchestrations/${enc(id)}/message`,
      { method: "POST", body: JSON.stringify({ prompt }) },
    );
  },

  pause(id: string, interrupt = false) {
    return requestJson<OrchestrationDetail>(
      `/api/orchestrations/${enc(id)}/pause`,
      { method: "POST", body: JSON.stringify({ interrupt }) },
    );
  },

  resume(id: string) {
    return requestJson<OrchestrationDetail>(
      `/api/orchestrations/${enc(id)}/resume`,
      { method: "POST", body: "{}" },
    );
  },

  cancel(id: string) {
    return requestJson<OrchestrationDetail>(
      `/api/orchestrations/${enc(id)}/cancel`,
      { method: "POST", body: "{}" },
    );
  },

  finish(id: string, summary: string, force = false) {
    return requestJson<OrchestrationDetail>(
      `/api/orchestrations/${enc(id)}/finish`,
      { method: "POST", body: JSON.stringify({ summary, force }) },
    );
  },

  remove(id: string, deleteTasks = false) {
    return requestJson<{ ok: boolean }>(
      `/api/orchestrations/${enc(id)}${deleteTasks ? "?tasks=1" : ""}`,
      { method: "DELETE" },
    );
  },

  spawnWorker(id: string, input: SpawnWorkerInput) {
    return requestJson<WorkerDto>(`/api/orchestrations/${enc(id)}/workers`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  messageWorker(id: string, workerId: string, message: string) {
    return requestJson<{ ok: boolean; queued?: boolean }>(
      `/api/orchestrations/${enc(id)}/workers/${enc(workerId)}/message`,
      { method: "POST", body: JSON.stringify({ message }) },
    );
  },

  stopWorker(id: string, workerId: string, reason?: string) {
    return requestJson<{ ok: boolean; status?: string }>(
      `/api/orchestrations/${enc(id)}/workers/${enc(workerId)}/interrupt`,
      { method: "POST", body: JSON.stringify({ reason }) },
    );
  },

  retryWorker(id: string, workerId: string, prompt?: string) {
    return requestJson<WorkerDto>(
      `/api/orchestrations/${enc(id)}/workers/${enc(workerId)}/retry`,
      { method: "POST", body: JSON.stringify({ prompt }) },
    );
  },

  replyPermission(
    id: string,
    workerId: string,
    requestId: string,
    reply: "once" | "always" | "reject",
  ) {
    return requestJson<{ ok: boolean }>(
      `/api/orchestrations/${enc(id)}/workers/${enc(workerId)}/permission/${enc(requestId)}`,
      { method: "POST", body: JSON.stringify({ reply }) },
    );
  },

  replyQuestion(
    id: string,
    workerId: string,
    requestId: string,
    answers: string[][],
  ) {
    return requestJson<{ ok: boolean }>(
      `/api/orchestrations/${enc(id)}/workers/${enc(workerId)}/question/${enc(requestId)}`,
      { method: "POST", body: JSON.stringify({ answers }) },
    );
  },

  workerOutput(id: string, workerId: string, tailChars?: number) {
    const query =
      tailChars && tailChars > 0 ? `?tailChars=${Math.floor(tailChars)}` : "";
    return requestJson<WorkerOutputResponse>(
      `/api/orchestrations/${enc(id)}/workers/${enc(workerId)}/output${query}`,
    );
  },

  workerDiff(id: string, workerId: string) {
    return requestJson<WorkerDiffResponse>(
      `/api/orchestrations/${enc(id)}/workers/${enc(workerId)}/diff`,
    );
  },

  leadMessages(threadId: string) {
    return requestJson<OcMessageEntry[]>(
      `/api/threads/${enc(threadId)}/messages`,
    );
  },

  leadEventsUrl(threadId: string) {
    return `${apiBase()}/api/threads/${enc(threadId)}/events`;
  },

  replyLeadPermission(
    threadId: string,
    requestId: string,
    reply: "once" | "always" | "reject",
  ) {
    return requestJson<{ ok: boolean }>(
      `/api/threads/${enc(threadId)}/permission/${enc(requestId)}`,
      { method: "POST", body: JSON.stringify({ reply }) },
    );
  },

  replyLeadQuestion(threadId: string, requestId: string, answers: string[][]) {
    return requestJson<{ ok: boolean }>(
      `/api/threads/${enc(threadId)}/question/${enc(requestId)}`,
      { method: "POST", body: JSON.stringify({ answers }) },
    );
  },

  createPr(
    projectId: string,
    taskId: string,
    input: { title: string; body?: string; baseBranch?: string; draft?: boolean },
  ) {
    return requestJson<CreatePrResponse>(
      `/api/projects/${enc(projectId)}/tasks/${enc(taskId)}/pr`,
      { method: "POST", body: JSON.stringify(input) },
    );
  },

  eventsUrl(id: string) {
    return `${apiBase()}/api/orchestrations/${enc(id)}/events`;
  },
};

// ---------------------------------------------------------------------------
// SSE parsing + stream consumer
// ---------------------------------------------------------------------------

/**
 * Extract complete SSE event payloads from a text buffer. `rest` holds any
 * trailing partial block for the next chunk. Comment lines (`: ping`) and
 * non-data fields are ignored.
 */
export function parseSseFrames(input: string): { events: string[]; rest: string } {
  const events: string[] = [];
  let buffer = input;
  for (;;) {
    const match = /\r?\n\r?\n/.exec(buffer);
    if (!match || match.index === undefined) break;
    const block = buffer.slice(0, match.index);
    buffer = buffer.slice(match.index + match[0].length);
    const dataLines = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""));
    if (dataLines.length > 0) events.push(dataLines.join("\n"));
  }
  return { events, rest: buffer };
}

export function parseOrchestrationSseEvent(
  raw: string,
): OrchestrationSseEvent | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    if (typeof record.type !== "string" || !("data" in record)) return null;
    return parsed as OrchestrationSseEvent;
  } catch {
    return null;
  }
}

export interface StreamHandlers {
  onEvent: (event: OrchestrationSseEvent) => void;
  onStatus?: (status: "connecting" | "open" | "closed") => void;
  onError?: (message: string) => void;
}

/**
 * Fetch-based SSE consumer with simple reconnect. Returns a close function.
 */
export function openOrchestrationStream(
  url: string,
  handlers: StreamHandlers,
): () => void {
  let closed = false;
  let controller: AbortController | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const connect = async () => {
    if (closed) return;
    handlers.onStatus?.("connecting");
    controller = new AbortController();
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: "text/event-stream" },
      });
      if (!res.ok || !res.body) {
        throw new Error(`Stream failed (${res.status})`);
      }
      handlers.onStatus?.("open");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parsed = parseSseFrames(buffer);
        buffer = parsed.rest;
        for (const raw of parsed.events) {
          const event = parseOrchestrationSseEvent(raw);
          if (event) handlers.onEvent(event);
        }
      }
    } catch (err) {
      if (!closed) {
        handlers.onError?.(
          err instanceof Error ? err.message : "Stream connection failed",
        );
      }
    }
    if (closed) return;
    handlers.onStatus?.("closed");
    retryTimer = setTimeout(() => {
      void connect();
    }, 1500);
  };

  void connect();
  return () => {
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    controller?.abort();
  };
}

// ---------------------------------------------------------------------------
// Pure state helpers
// ---------------------------------------------------------------------------

export function isWorkerActiveStatus(status: string): boolean {
  return status === "queued" || status === "running" || status === "waiting";
}

export function isOrchestrationActiveStatus(status: string): boolean {
  return status === "idle" || status === "running" || status === "waiting";
}

export function canRetryWorkerStatus(status: string): boolean {
  return status === "error" || status === "cancelled";
}

export function orchestrationStatusLabel(status: string): string {
  switch (status) {
    case "idle":
      return "Idle";
    case "running":
      return "Running";
    case "waiting":
      return "Waiting";
    case "done":
      return "Done";
    case "error":
      return "Error";
    case "cancelled":
      return "Cancelled";
    default:
      return status;
  }
}

export function workerStatusLabel(status: string): string {
  switch (status) {
    case "queued":
      return "Queued";
    case "running":
      return "Running";
    case "waiting":
      return "Waiting";
    case "done":
      return "Done";
    case "error":
      return "Failed";
    case "cancelled":
      return "Cancelled";
    default:
      return status;
  }
}

export interface WorkerCounts {
  total: number;
  queued: number;
  running: number;
  waiting: number;
  done: number;
  error: number;
  cancelled: number;
  active: number;
}

export function countWorkers(workers: readonly WorkerDto[]): WorkerCounts {
  const counts: WorkerCounts = {
    total: workers.length,
    queued: 0,
    running: 0,
    waiting: 0,
    done: 0,
    error: 0,
    cancelled: 0,
    active: 0,
  };
  for (const worker of workers) {
    switch (worker.status) {
      case "queued":
        counts.queued += 1;
        break;
      case "running":
        counts.running += 1;
        break;
      case "waiting":
        counts.waiting += 1;
        break;
      case "done":
        counts.done += 1;
        break;
      case "error":
        counts.error += 1;
        break;
      case "cancelled":
        counts.cancelled += 1;
        break;
      default:
        break;
    }
  }
  counts.active = counts.queued + counts.running + counts.waiting;
  return counts;
}

export function workerElapsedMs(
  worker: Pick<WorkerDto, "startedAt" | "finishedAt" | "status">,
  now = Date.now(),
): number | null {
  if (!worker.startedAt) return null;
  const start = Date.parse(worker.startedAt);
  if (Number.isNaN(start)) return null;
  const end = worker.finishedAt ? Date.parse(worker.finishedAt) : now;
  if (Number.isNaN(end)) return Math.max(0, now - start);
  return Math.max(0, end - start);
}

export function formatElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0s";
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  return `${hours}h ${String(remaining).padStart(2, "0")}m`;
}

export function workerElapsedLabel(
  worker: Pick<WorkerDto, "startedAt" | "finishedAt" | "status">,
  now = Date.now(),
): string {
  const ms = workerElapsedMs(worker, now);
  if (ms == null) return "";
  if (!worker.finishedAt && !isWorkerActiveStatus(worker.status)) return "";
  return formatElapsed(ms);
}

function payloadString(payload: Record<string, unknown>, key: string): string {
  const value = payload[key];
  if (typeof value === "string") return value;
  if (value == null) return "";
  return String(value);
}

function payloadNumber(payload: Record<string, unknown>, key: string): number | null {
  const value = payload[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function toQuestionInfos(raw: unknown): HarnessQuestionInfo[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const record = (item && typeof item === "object"
      ? item
      : {}) as Record<string, unknown>;
    const optionsRaw = Array.isArray(record.options) ? record.options : [];
    return {
      question: typeof record.question === "string" ? record.question : "",
      ...(typeof record.header === "string" ? { header: record.header } : {}),
      options: optionsRaw.map((option) => {
        const o = (option && typeof option === "object"
          ? option
          : {}) as Record<string, unknown>;
        return {
          label: typeof o.label === "string" ? o.label : String(o.label ?? ""),
          ...(typeof o.description === "string"
            ? { description: o.description }
            : {}),
        };
      }),
      ...(typeof record.multiple === "boolean"
        ? { multiple: record.multiple }
        : {}),
      ...(typeof record.custom === "boolean" ? { custom: record.custom } : {}),
    };
  });
}

export interface PendingPermission {
  workerId: string;
  requestId: string;
  workerName: string;
  label: string;
  detail?: string;
}

export interface PendingQuestion {
  workerId: string;
  requestId: string;
  workerName: string;
  questions: HarnessQuestionInfo[];
}

export interface PendingInteractions {
  permissions: PendingPermission[];
  questions: PendingQuestion[];
}

/**
 * Reconstruct currently-unanswered worker permissions/questions from the
 * chronological orchestration event log.
 */
export function derivePendingInteractions(
  events: readonly OrchestrationEventDto[],
): PendingInteractions {
  const permissions = new Map<string, PendingPermission>();
  const questions = new Map<string, PendingQuestion>();

  const keyOf = (workerId: string, requestId: string) =>
    `${workerId}:${requestId}`;

  for (const event of events) {
    const p = event.payload ?? {};
    const workerId = payloadString(p, "workerId") || event.workerId || "";
    const requestId = payloadString(p, "requestId");
    if (event.kind === "worker_permission" && workerId && requestId) {
      const detail = payloadString(p, "detail");
      permissions.set(keyOf(workerId, requestId), {
        workerId,
        requestId,
        workerName: payloadString(p, "name") || "Worker",
        label: payloadString(p, "label") || "permission",
        ...(detail ? { detail } : {}),
      });
    } else if (event.kind === "worker_permission_resolved" && workerId && requestId) {
      permissions.delete(keyOf(workerId, requestId));
    } else if (event.kind === "worker_question" && workerId && requestId) {
      questions.set(keyOf(workerId, requestId), {
        workerId,
        requestId,
        workerName: payloadString(p, "name") || "Worker",
        questions: toQuestionInfos(p.questions),
      });
    } else if (event.kind === "worker_question_resolved" && workerId && requestId) {
      questions.delete(keyOf(workerId, requestId));
    } else if (
      (event.kind === "worker_done" ||
        event.kind === "worker_error" ||
        event.kind === "worker_cancelled") &&
      workerId
    ) {
      for (const key of [...permissions.keys()]) {
        if (key.startsWith(`${workerId}:`)) permissions.delete(key);
      }
      for (const key of [...questions.keys()]) {
        if (key.startsWith(`${workerId}:`)) questions.delete(key);
      }
    }
  }
  return {
    permissions: [...permissions.values()],
    questions: [...questions.values()],
  };
}

export type FeedbackTone =
  | "info"
  | "progress"
  | "success"
  | "warning"
  | "error"
  | "question"
  | "user";

export interface FeedbackItem {
  id: string;
  kind: string;
  tone: FeedbackTone;
  workerId: string | null;
  title: string;
  body: string;
  at: string;
}

export function deriveFeedbackItems(
  events: readonly OrchestrationEventDto[],
): FeedbackItem[] {
  const items: FeedbackItem[] = [];
  for (const event of events) {
    const p = event.payload ?? {};
    const workerName =
      payloadString(p, "name") || payloadString(p, "workerName") || "Worker";
    let tone: FeedbackTone | null = null;
    let title = "";
    let body = "";

    switch (event.kind) {
      case "worker_spawned": {
        tone = "info";
        title = `${workerName} spawned`;
        const workspace = payloadString(p, "workspace") || "task";
        body = `Workspace: ${workspace}`;
        break;
      }
      case "worker_feedback": {
        const kind = payloadString(p, "feedbackKind") || "progress";
        tone =
          kind === "blocker"
            ? "warning"
            : kind === "question"
              ? "question"
              : kind === "done"
                ? "success"
                : "progress";
        title = `${workerName} · ${kind}`;
        body = payloadString(p, "message");
        break;
      }
      case "worker_done": {
        tone = "success";
        title = `${workerName} finished`;
        body =
          payloadString(p, "resultSummary") ||
          payloadString(p, "summary") ||
          payloadString(p, "message");
        break;
      }
      case "worker_error": {
        tone = "error";
        title = `${workerName} failed`;
        body = payloadString(p, "error") || payloadString(p, "message");
        break;
      }
      case "worker_cancelled": {
        tone = "warning";
        title = `${workerName} cancelled`;
        body = payloadString(p, "message") || payloadString(p, "reason");
        break;
      }
      case "worker_permission": {
        tone = "warning";
        title = `${workerName} needs permission`;
        const label = payloadString(p, "label");
        const detail = payloadString(p, "detail");
        body = [label, detail].filter(Boolean).join(" — ");
        break;
      }
      case "worker_question": {
        tone = "question";
        title = `${workerName} asked a question`;
        body = toQuestionInfos(p.questions)
          .map((q) => q.question)
          .filter(Boolean)
          .join(" | ");
        break;
      }
      case "worker_permission_resolved": {
        tone = "info";
        title = `${workerName} permission ${payloadString(p, "reply") || "resolved"}`;
        body = `Answered by ${payloadString(p, "by") || "lead"}`;
        break;
      }
      case "worker_question_resolved": {
        tone = "info";
        title = `${workerName} question answered`;
        const rawAnswers = Array.isArray(p.answers) ? p.answers : [];
        const flat = rawAnswers
          .flatMap((group) => (Array.isArray(group) ? group.map(String) : [String(group)]))
          .filter(Boolean)
          .join(", ");
        body = [flat, `by ${payloadString(p, "by") || "lead"}`]
          .filter(Boolean)
          .join(" · ");
        break;
      }
      case "user_message": {
        tone = "user";
        title = "You";
        body = payloadString(p, "prompt");
        break;
      }
      default:
        break;
    }

    if (!tone) continue;
    items.push({
      id: event.id,
      kind: event.kind,
      tone,
      workerId: event.workerId,
      title,
      body,
      at: event.createdAt,
    });
  }
  return items;
}

/**
 * Merge a partial orchestration update (SSE) while keeping the rest of the
 * detail snapshot intact. Ignores updates for a different orchestration.
 */
export function mergeOrchestrationDetail(
  prev: OrchestrationDetail | null,
  patch: Partial<OrchestrationDto> & { id: string },
): OrchestrationDetail | null {
  if (!prev) return prev;
  if (patch.id !== prev.id) return prev;
  const next: Record<string, unknown> = { ...prev };
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) next[key] = value;
  }
  return next as unknown as OrchestrationDetail;
}

/**
 * Upsert a worker update while preserving task/thread links from the snapshot
 * when the partial SSE payload omits them.
 */
export function upsertWorker(
  workers: readonly WorkerDto[],
  update: WorkerDto,
): WorkerDto[] {
  const index = workers.findIndex((w) => w.id === update.id);
  if (index === -1) {
    return [...workers, update].sort((a, b) => a.orderIndex - b.orderIndex);
  }
  const prev = workers[index];
  const merged: WorkerDto = {
    ...prev,
    ...update,
    task: Object.prototype.hasOwnProperty.call(update, "task")
      ? update.task
      : prev.task,
    thread: Object.prototype.hasOwnProperty.call(update, "thread")
      ? update.thread
      : prev.thread,
  };
  const next = workers.slice();
  next[index] = merged;
  return next.sort((a, b) => a.orderIndex - b.orderIndex);
}

export function upsertEvent(
  events: readonly OrchestrationEventDto[],
  event: OrchestrationEventDto,
): OrchestrationEventDto[] {
  const index = events.findIndex((e) => e.id === event.id);
  if (index === -1) return [...events, event];
  const next = events.slice();
  next[index] = event;
  return next;
}

export function applyOrchestrationStreamEvent(
  detail: OrchestrationDetail | null,
  event: OrchestrationSseEvent,
): OrchestrationDetail | null {
  if (event.type === "snapshot") return event.data;
  if (!detail) return detail;
  switch (event.type) {
    case "orchestration":
      return mergeOrchestrationDetail(detail, event.data);
    case "worker":
      return { ...detail, workers: upsertWorker(detail.workers, event.data) };
    case "event":
      return { ...detail, events: upsertEvent(detail.events, event.data) };
    case "lead-output":
    case "worker-output":
      return detail;
    default:
      return detail;
  }
}

// ---------------------------------------------------------------------------
// Lead/worker harness event -> transcript entries (ported from AgentChat)
// ---------------------------------------------------------------------------

function harnessEntry(ev: HarnessEvent, seq: number): OcMessageEntry | null {
  const id = `harness-${seq}-${Date.now()}`;
  const created = Date.now();
  if (ev.type === "message") {
    return {
      info: { id, role: ev.role, time: { created } },
      parts: ev.parts.map((p, i) =>
        p.kind === "text"
          ? { id: `${id}-p${i}`, type: "text", text: p.text }
          : {
              id: `${id}-p${i}`,
              type: "tool",
              tool: p.name,
              toolUseId: p.id,
              state: {
                status: p.isError ? "error" : "completed",
                input: p.input,
                output:
                  typeof p.output === "string"
                    ? p.output
                    : p.output === undefined
                      ? undefined
                      : JSON.stringify(p.output),
              },
            },
      ),
    };
  }
  if (ev.type === "error") {
    return {
      info: {
        id,
        role: "assistant",
        time: { created },
        error: { name: "Error", data: { message: ev.message } },
      },
      parts: [],
    };
  }
  return null;
}

export function applyHarnessEvent(
  prev: OcMessageEntry[],
  ev: HarnessEvent,
  seq: number,
): OcMessageEntry[] {
  if (ev.type !== "message") {
    const entry = harnessEntry(ev, seq);
    return entry ? [...prev, entry] : prev;
  }
  let next = prev;
  const parts: HarnessMessagePart[] = [];
  for (const p of ev.parts) {
    if (p.kind === "tool" && p.name === "tool_result" && p.id) {
      const output =
        typeof p.output === "string"
          ? p.output
          : p.output === undefined
            ? undefined
            : JSON.stringify(p.output);
      const merged = mergeToolResultIn(next, p.id, output, p.isError);
      if (merged) {
        next = merged;
        continue;
      }
    }
    parts.push(p);
  }
  if (parts.length === 0) return next;
  const entry = harnessEntry({ ...ev, parts }, seq);
  return entry ? [...next, entry] : next;
}

/** Plain text view of transcript entries (assistant/user text + errors). */
export function entriesToText(entries: readonly OcMessageEntry[]): string {
  const chunks: string[] = [];
  for (const entry of entries) {
    const text = entry.parts
      .filter((p) => p.type === "text" && p.text)
      .map((p) => p.text ?? "")
      .join("\n")
      .trim();
    if (text) {
      chunks.push(entry.info.role === "user" ? `user: ${text}` : text);
      continue;
    }
    const err = entry.info.error?.data?.message;
    if (typeof err === "string" && err.trim()) chunks.push(`error: ${err.trim()}`);
  }
  return chunks.join("\n");
}

/** Tail of the assistant output only, used for compact worker cards. */
export function workerLiveText(entries: readonly OcMessageEntry[]): string {
  const chunks: string[] = [];
  for (const entry of entries) {
    if (entry.info.role === "user") continue;
    const text = entry.parts
      .filter((p) => p.type === "text" && p.text)
      .map((p) => p.text ?? "")
      .join("\n")
      .trim();
    if (text) chunks.push(text);
    const err = entry.info.error?.data?.message;
    if (typeof err === "string" && err.trim()) chunks.push(`error: ${err.trim()}`);
  }
  return chunks.join("\n");
}

export function clipTail(text: string, maxChars = 800): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `…${trimmed.slice(trimmed.length - maxChars)}`;
}

/** Number of unread-ish events/newest event timestamp helper for lists. */
export function latestEventAt(events: readonly OrchestrationEventDto[]): string | null {
  if (events.length === 0) return null;
  return events[events.length - 1]?.createdAt ?? null;
}

export function parseLimits(input: {
  maxConcurrency?: string | number;
  maxWorkers?: string | number;
}): { maxConcurrency: number; maxWorkers: number } {
  const clamp = (value: string | number | undefined, fallback: number, min: number, max: number) => {
    const n = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.floor(n)));
  };
  return {
    maxConcurrency: clamp(input.maxConcurrency, 2, 1, 4),
    maxWorkers: clamp(input.maxWorkers, 8, 1, 32),
  };
}

export { payloadNumber };
