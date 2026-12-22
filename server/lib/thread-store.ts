import { randomUUID } from "node:crypto";
import { prisma } from "./prisma.js";
import { listSessions, loadTranscript } from "./opencodeDb.js";
import { listDiskHarnessSessions, loadDiskTranscript } from "./harness-sessions.js";
import { resolveScope } from "./scope.js";

type HarnessId = "opencode" | "claude" | "codex";
type HarnessMessagePart =
  | { kind: "text"; text: string }
  | { kind: "tool"; name: string; input?: unknown; output?: unknown };

export interface ThreadDto {
  id: string;
  projectId: string;
  taskId: string | null;
  harnessId: HarnessId;
  providerSessionId: string | null;
  title: string;
  status: "idle" | "running" | "error";
  modelLabel: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ThreadMessageDto {
  info: { id: string; role: string; time: { created: number } };
  parts: unknown[];
}

export interface ThreadCheckpointDto {
  id: string;
  threadId: string;
  commit: string;
  label: string;
  createdAt: string;
}

function toThreadDto(row: {
  id: string;
  projectId: string;
  taskId?: string | null;
  harnessId: string;
  providerSessionId: string | null;
  title: string;
  status: string;
  modelLabel: string | null;
  createdAt: Date;
  updatedAt: Date;
}): ThreadDto {
  return {
    id: row.id,
    projectId: row.projectId,
    taskId: row.taskId ?? null,
    harnessId: row.harnessId as HarnessId,
    providerSessionId: row.providerSessionId,
    title: row.title,
    status: row.status === "running" || row.status === "error" ? row.status : "idle",
    modelLabel: row.modelLabel,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function partsFromHarness(parts: HarnessMessagePart[], idPrefix: string): unknown[] {
  return parts.map((part, i) =>
    part.kind === "text"
      ? { id: `${idPrefix}-p${i}`, type: "text", text: part.text }
      : {
          id: `${idPrefix}-p${i}`,
          type: "tool",
          tool: part.name,
          state: {
            status: "completed",
            input: part.input,
            output:
              typeof part.output === "string"
                ? part.output
                : part.output === undefined
                  ? undefined
                  : JSON.stringify(part.output),
          },
        },
  );
}

// `scopeId` is a project id (project root) or a task id (worktree). Threads
// store the owning projectId plus taskId; task threads belong to the task dir.
export async function scopeDirectory(scopeId: string): Promise<string | null> {
  const scope = await resolveScope(scopeId);
  return scope?.directory || null;
}

async function importOpencodeThreads(scopeId: string, projectId: string, taskId: string | null): Promise<void> {
  const directory = await scopeDirectory(scopeId);
  if (!directory) return;
  let sessions: ReturnType<typeof listSessions>;
  try {
    sessions = listSessions(directory, { limit: 200, excludeSubagents: true });
  } catch {
    return;
  }
  if (sessions.length === 0) return;
  const existing = await prisma.agentThread.findMany({
    where: { projectId, taskId, harnessId: "opencode" },
    select: { id: true, providerSessionId: true, title: true },
  });
  const known = new Map(existing.map((row) => [row.providerSessionId, row]));
  const missing = sessions.filter((session) => !known.has(session.id));
  if (missing.length > 0) {
    try {
      await prisma.agentThread.createMany({
        data: missing.map((session) => ({
          projectId,
          taskId,
          harnessId: "opencode",
          providerSessionId: session.id,
          title: session.title ?? "Untitled",
          modelLabel: session.model ?? null,
        })),
      });
    } catch {
      // a concurrent import already inserted one of these sessions
    }
  }
  const stale = sessions
    .map((session) => ({ session, row: known.get(session.id) }))
    .filter(
      (x): x is { session: (typeof sessions)[number]; row: NonNullable<typeof x.row> } =>
        !!x.row && !!x.session.title && x.row.title !== x.session.title,
    );
  for (const { session, row } of stale) {
    await prisma.agentThread
      .update({ where: { id: row.id }, data: { title: session.title as string } })
      .catch(() => {});
  }
}

async function importDiskHarnessThreads(
  scopeId: string,
  projectId: string,
  taskId: string | null,
  harnessId: "claude" | "codex",
): Promise<void> {
  const directory = await scopeDirectory(scopeId);
  if (!directory) return;
  const sessions = listDiskHarnessSessions(harnessId, directory, 200);
  if (sessions.length === 0) return;
  const existing = await prisma.agentThread.findMany({
    where: { projectId, taskId, harnessId },
    select: { providerSessionId: true },
  });
  const known = new Set(existing.map((row) => row.providerSessionId));
  const missing = sessions.filter((s) => !known.has(s.providerSessionId));
  if (missing.length === 0) return;
  const idBySession = new Map<string, string>();
  try {
    await prisma.agentThread.createMany({
      data: missing.map((s) => {
        const id = randomUUID();
        idBySession.set(s.providerSessionId, id);
        return {
          id,
          projectId,
          taskId,
          harnessId,
          providerSessionId: s.providerSessionId,
          title: s.title?.trim() || "Untitled",
          modelLabel: s.model ?? null,
          createdAt: s.created ? new Date(s.created) : undefined,
          updatedAt: s.updated ? new Date(s.updated) : undefined,
        };
      }),
    });
  } catch {
    // concurrent import won the unique (project, harness, session) race
    return;
  }
  // Backfill timestamps so the sidebar orders by real activity, not import time.
  const backfills = missing
    .map((s) => ({ id: s.providerSessionId, created: s.created, updated: s.updated }))
    .filter((s) => s.created || s.updated);
  for (const s of backfills) {
    const id = idBySession.get(s.id);
    if (!id) continue;
    await prisma.agentThread
      .update({
        where: { id },
        data: {
          ...(s.created ? { createdAt: new Date(s.created) } : {}),
          ...(s.updated ? { updatedAt: new Date(s.updated) } : {}),
        },
      })
      .catch(() => {});
  }
}

const IMPORT_TTL_MS = 15_000;
const lastImport = new Map<string, number>();

export async function listThreads(
  scopeId: string,
  limit = 200,
  opts: { includeTasks?: boolean } = {},
): Promise<ThreadDto[]> {
  const scope = await resolveScope(scopeId);
  if (!scope) return [];
  const projectId = scope.projectId;
  const taskId = scope.kind === "task" ? scope.id : null;
  const now = Date.now();
  if (now - (lastImport.get(scopeId) ?? 0) >= IMPORT_TTL_MS) {
    lastImport.set(scopeId, now);
    await Promise.all([
      importOpencodeThreads(scopeId, projectId, taskId),
      importDiskHarnessThreads(scopeId, projectId, taskId, "claude"),
      importDiskHarnessThreads(scopeId, projectId, taskId, "codex"),
    ]);
  }
  const where =
    scope.kind === "task"
      ? { projectId, taskId: scope.id, userId: "local-user" }
      : opts.includeTasks
        ? { projectId, userId: "local-user" }
        : { projectId, taskId: null, userId: "local-user" };
  const rows = await prisma.agentThread.findMany({
    where,
    orderBy: { updatedAt: "desc" },
    take: Math.max(1, Math.min(Math.floor(limit), 500)),
  });
  return rows.map(toThreadDto);
}

export async function getThread(threadId: string): Promise<ThreadDto | null> {
  const row = await prisma.agentThread.findFirst({
    where: { id: threadId, userId: "local-user" },
  });
  return row ? toThreadDto(row) : null;
}

export async function createThread(input: {
  scopeId: string;
  harnessId: HarnessId;
  title?: string;
  modelLabel?: string | null;
  taskId?: string | null;
}): Promise<ThreadDto> {
  const scope = await resolveScope(input.scopeId);
  if (!scope) throw new Error("Project or task not found");
  const taskId = input.taskId ?? (scope.kind === "task" ? scope.id : null);
  // A taskId passed alongside a project id must belong to that project.
  if (taskId && taskId !== scope.id) {
    const task = await prisma.task.findFirst({
      where: { id: taskId, projectId: scope.projectId },
      select: { id: true },
    });
    if (!task) throw new Error("Task not found for this project");
  }
  const row = await prisma.agentThread.create({
    data: {
      projectId: scope.projectId,
      taskId,
      harnessId: input.harnessId,
      title: input.title?.trim() || "New task",
      modelLabel: input.modelLabel ?? null,
    },
  });
  return toThreadDto(row);
}

export async function updateThread(
  threadId: string,
  patch: {
    title?: string;
    status?: "idle" | "running" | "error";
    modelLabel?: string | null;
  },
): Promise<void> {
  await prisma.agentThread.update({
    where: { id: threadId },
    data: {
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.modelLabel !== undefined ? { modelLabel: patch.modelLabel } : {}),
    },
  });
}

export async function deleteThread(threadId: string): Promise<void> {
  await prisma.agentThread.deleteMany({ where: { id: threadId, userId: "local-user" } });
}

export async function listCheckpoints(threadId: string): Promise<ThreadCheckpointDto[]> {
  const rows = await prisma.threadCheckpoint.findMany({
    where: { threadId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return rows.map((row) => ({
    id: row.id,
    threadId: row.threadId,
    commit: row.commit,
    label: row.label,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function addCheckpoint(
  threadId: string,
  commit: string,
  label: string,
): Promise<ThreadCheckpointDto> {
  const row = await prisma.threadCheckpoint.create({
    data: { threadId, commit, label },
  });
  return {
    id: row.id,
    threadId: row.threadId,
    commit: row.commit,
    label: row.label,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function getCheckpoint(
  threadId: string,
  checkpointId: string,
): Promise<ThreadCheckpointDto | null> {
  const row = await prisma.threadCheckpoint.findFirst({
    where: { id: checkpointId, threadId },
  });
  if (!row) return null;
  return {
    id: row.id,
    threadId: row.threadId,
    commit: row.commit,
    label: row.label,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function recoverStaleThreads(
  before: Date = new Date(),
): Promise<{ stale: number; empty: number }> {
  const stale = await prisma.agentThread.updateMany({
    where: { status: "running" },
    data: { status: "error" },
  });
  const empty = await prisma.agentThread.deleteMany({
    where: {
      harnessId: { in: ["claude", "codex"] },
      providerSessionId: null,
      createdAt: { lt: before },
      events: { none: {} },
    },
  });
  return { stale: stale.count, empty: empty.count };
}

export async function setProviderSession(
  threadId: string,
  providerSessionId: string,
  modelLabel?: string | null,
): Promise<void> {
  await prisma.agentThread.update({
    where: { id: threadId },
    data: {
      providerSessionId,
      ...(modelLabel !== undefined ? { modelLabel } : {}),
    },
  });
}

export async function appendThreadEvent(
  threadId: string,
  role: "user" | "assistant",
  parts: unknown[],
): Promise<void> {
  // seq is computed inside the INSERT: a read-then-write races two appends onto
  // the same seq and loses one to the (thread_id, seq) unique index.
  await prisma.$executeRaw`
    INSERT INTO thread_events (id, thread_id, seq, role, parts)
    VALUES (
      ${randomUUID()},
      ${threadId},
      (SELECT COALESCE(MAX(seq), 0) + 1 FROM thread_events WHERE thread_id = ${threadId}),
      ${role},
      ${JSON.stringify(parts)}
    )
  `;
  await prisma.agentThread.update({
    where: { id: threadId },
    data: { updatedAt: new Date() },
  });
}

export async function loadThreadMessages(thread: ThreadDto): Promise<ThreadMessageDto[]> {
  if (thread.harnessId === "opencode" && thread.providerSessionId) {
    return loadTranscript(thread.providerSessionId) as ThreadMessageDto[];
  }
  const rows = await prisma.threadEvent.findMany({
    where: { threadId: thread.id },
    orderBy: { seq: "asc" },
  });
  if (rows.length > 0) {
    return rows.map((row) => ({
      info: {
        id: row.id,
        role: row.role,
        time: { created: row.createdAt.getTime() },
      },
      parts: Array.isArray(row.parts) ? (row.parts as unknown[]) : [],
    }));
  }
  // Imported claude/codex sessions have no local events; replay the CLI's own
  // on-disk transcript so the sidebar shows the conversation without re-running.
  if (thread.harnessId !== "opencode" && thread.providerSessionId) {
    const directory = await scopeDirectory(thread.taskId ?? thread.projectId);
    if (directory) {
      const disk = loadDiskTranscript(thread.harnessId, thread.providerSessionId, directory);
      if (disk && disk.length > 0) return disk as ThreadMessageDto[];
    }
  }
  return [];
}