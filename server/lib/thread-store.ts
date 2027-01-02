import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { cleanThreadMessages } from "./thread-context.js";
import { prisma } from "./prisma.js";
import { listSessions, loadTranscript } from "./opencodeDb.js";
import { listDiskHarnessSessions, loadDiskTranscript } from "./harness-sessions.js";
import { resolveScope } from "./scope.js";
import { HARNESS_IDS, getHarness, type HarnessId, type ProxyHarnessId } from "./harness-registry.js";
import { PROXY_SESSION_RENAME } from "./harness-rename.js";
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
    select: {
      id: true,
      providerSessionId: true,
      title: true,
      createdAt: true,
      updatedAt: true,
      priorMessages: true,
    },
  });
  const known = new Map(existing.map((row) => [row.providerSessionId, row]));
  const archived = await archivedProviderSessions(projectId, "opencode");
  const missing = sessions.filter((session) => !known.has(session.id) && !archived.has(session.id));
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
          ...(session.created ? { createdAt: new Date(session.created) } : {}),
          ...(session.updated ? { updatedAt: new Date(session.updated) } : {}),
        })),
      });
    } catch {
      // a concurrent import already inserted one of these sessions
    }
  }
  for (const session of sessions) {
    const row = known.get(session.id);
    if (!row) continue;
    const title = row.priorMessages === null ? session.title ?? row.title : row.title;
    const createdAt = row.priorMessages === null && session.created ? new Date(session.created) : row.createdAt;
    const updatedAt = session.updated
      ? new Date(Math.max(row.updatedAt.getTime(), session.updated))
      : row.updatedAt;
    if (
      title === row.title &&
      createdAt.getTime() === row.createdAt.getTime() &&
      updatedAt.getTime() === row.updatedAt.getTime()
    ) {
      continue;
    }
    await prisma.agentThread
      .update({ where: { id: row.id }, data: { title, createdAt, updatedAt } })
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
    select: { id: true, providerSessionId: true, createdAt: true, updatedAt: true },
  });
  const known = new Map(existing.map((row) => [row.providerSessionId, row]));
  const archived = await archivedProviderSessions(projectId, harnessId);
  const missing = sessions.filter((s) => !known.has(s.providerSessionId) && !archived.has(s.providerSessionId));
  const idBySession = new Map<string, string>();
  if (missing.length > 0) {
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
  }
  for (const s of sessions) {
    const prev = known.get(s.providerSessionId);
    const id = idBySession.get(s.providerSessionId) ?? prev?.id;
    if (!id) continue;
    const createdAt = s.created ? new Date(s.created) : prev?.createdAt;
    const sourceUpdated = s.updated ? new Date(s.updated) : prev?.updatedAt;
    const updatedAt =
      prev && sourceUpdated && prev.updatedAt > sourceUpdated
        ? prev.updatedAt
        : sourceUpdated;
    if (
      prev &&
      createdAt?.getTime() === prev.createdAt.getTime() &&
      updatedAt?.getTime() === prev.updatedAt.getTime()
    ) {
      continue;
    }
    await prisma.agentThread
      .update({
        where: { id },
        data: {
          ...(createdAt ? { createdAt } : {}),
          ...(updatedAt ? { updatedAt } : {}),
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
  await importOpencodeThreads(scopeId, projectId, taskId);
  if (now - (lastImport.get(scopeId) ?? 0) >= IMPORT_TTL_MS) {
    lastImport.set(scopeId, now);
    await Promise.all([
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

export async function archivedProviderSessions(projectId: string, harnessId: HarnessId): Promise<Set<string>> {
  const rows = await prisma.archivedThreadSession.findMany({
    where: { projectId, harnessId },
    select: { providerSessionId: true },
  });
  return new Set(rows.map((row) => row.providerSessionId));
}

export async function findOpenCodeThread(scopeId: string, providerSessionId: string): Promise<ThreadDto | null> {
  const scope = await resolveScope(scopeId);
  if (!scope) return null;
  const row = await prisma.agentThread.findFirst({
    where: {
      projectId: scope.projectId,
      taskId: scope.kind === "task" ? scope.id : null,
      userId: "local-user",
      harnessId: "opencode",
      providerSessionId,
    },
  });
  return row ? toThreadDto(row) : null;
}

export async function registerOpenCodeThread(
  scopeId: string,
  session: { id: string; title?: string },
): Promise<ThreadDto> {
  const scope = await resolveScope(scopeId);
  if (!scope) throw new Error("Project or task not found");
  const row = await prisma.agentThread.upsert({
    where: {
      projectId_harnessId_providerSessionId: {
        projectId: scope.projectId,
        harnessId: "opencode",
        providerSessionId: session.id,
      },
    },
    create: {
      projectId: scope.projectId,
      taskId: scope.kind === "task" ? scope.id : null,
      harnessId: "opencode",
      providerSessionId: session.id,
      title: session.title || "Untitled",
    },
    update: {},
  });
  return toThreadDto(row);
}

export async function switchThreadHarness(
  thread: ThreadDto,
  harnessId: HarnessId,
  openCodeMessages?: ThreadMessageDto[],
): Promise<ThreadDto> {
  if (thread.harnessId === harnessId) return thread;
  const history = openCodeMessages === undefined
    ? await loadThreadMessages(thread)
    : await mergeOpenCodeMessages(thread.id, openCodeMessages);
  return prisma.$transaction(async (tx) => {
    if (thread.providerSessionId) {
      await tx.archivedThreadSession.create({
        data: {
          projectId: thread.projectId,
          harnessId: thread.harnessId,
          providerSessionId: thread.providerSessionId,
        },
      });
    }
    const row = await tx.agentThread.update({
      where: { id: thread.id, harnessId: thread.harnessId, providerSessionId: thread.providerSessionId },
      data: {
        harnessId,
        providerSessionId: null,
        modelLabel: null,
        status: "idle",
        priorMessages: history as unknown as Prisma.InputJsonValue,
      },
    });
    await tx.threadEvent.deleteMany({ where: { threadId: thread.id } });
    return toThreadDto(row);
  });
}

export async function bindOpenCodeThread(thread: ThreadDto, providerSessionId: string): Promise<void> {
  await prisma.agentThread.update({
    where: { id: thread.id, harnessId: "opencode", providerSessionId: null },
    data: { providerSessionId },
  });
}

export async function priorThreadMessages(threadId: string): Promise<ThreadMessageDto[]> {
  const row = await prisma.agentThread.findUnique({
    where: { id: threadId },
    select: { priorMessages: true },
  });
  return Array.isArray(row?.priorMessages) ? row.priorMessages as unknown as ThreadMessageDto[] : [];
}

export async function mergeOpenCodeMessages(
  threadId: string,
  messages: ThreadMessageDto[],
): Promise<ThreadMessageDto[]> {
  return [...await priorThreadMessages(threadId), ...cleanThreadMessages(messages)];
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

export const SESSION_TITLE_MAX = 120;

export function normalizeSessionTitle(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const title = value.replace(/\s+/g, " ").trim();
  if (!title) return null;
  return Array.from(title).slice(0, SESSION_TITLE_MAX).join("");
}

export async function renameThread(thread: ThreadDto, rawTitle: unknown): Promise<ThreadDto> {
  const title = normalizeSessionTitle(rawTitle);
  if (!title) throw new Error("Title cannot be empty");
  const harness = getHarness(thread.harnessId);
  if (!harness) throw new Error(`Unknown harness: ${thread.harnessId}`);
  if (harness.protocol === "proxy") {
    const rename = PROXY_SESSION_RENAME[thread.harnessId as ProxyHarnessId];
    if (!rename) throw new Error(`Rename is not supported for ${harness.label} sessions`);
    await rename({
      scopeId: thread.taskId ?? thread.projectId,
      providerSessionId: thread.providerSessionId,
      title,
    });
  }
  if (title !== thread.title) await updateThread(thread.id, { title });
  return { ...thread, title };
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
      harnessId: { in: HARNESS_IDS.filter((id) => id !== "opencode") },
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

export async function preserveImportedThreadHistory(thread: ThreadDto): Promise<void> {
  if (!thread.providerSessionId || (thread.harnessId !== "claude" && thread.harnessId !== "codex")) return;
  const row = await prisma.agentThread.findUnique({
    where: { id: thread.id },
    select: { priorMessages: true, _count: { select: { events: true } } },
  });
  if (!row || row.priorMessages !== null || row._count.events) return;
  const history = await loadThreadMessages(thread);
  await prisma.agentThread.update({
    where: { id: thread.id },
    data: { priorMessages: history as unknown as Prisma.InputJsonValue },
  });
}

export async function loadThreadMessages(thread: ThreadDto): Promise<ThreadMessageDto[]> {
  if (getHarness(thread.harnessId)?.protocol === "proxy" && thread.providerSessionId) {
    return mergeOpenCodeMessages(thread.id, loadTranscript(thread.providerSessionId) as ThreadMessageDto[]);
  }
  const prior = await priorThreadMessages(thread.id);
  const rows = await prisma.threadEvent.findMany({
    where: { threadId: thread.id },
    orderBy: { seq: "asc" },
  });
  if (rows.length > 0) {
    return [...prior, ...rows.map((row) => ({
      info: {
        id: row.id,
        role: row.role,
        time: { created: row.createdAt.getTime() },
      },
      parts: Array.isArray(row.parts) ? (row.parts as unknown[]) : [],
    }))];
  }
  if (prior.length) return prior;
  // Imported claude/codex sessions have no local events; replay the CLI's own
  // on-disk transcript so the sidebar shows the conversation without re-running.
  if (
    thread.providerSessionId &&
    (thread.harnessId === "claude" || thread.harnessId === "codex")
  ) {
    const directory = await scopeDirectory(thread.taskId ?? thread.projectId);
    if (directory) {
      const disk = loadDiskTranscript(thread.harnessId, thread.providerSessionId, directory);
      if (disk && disk.length > 0) return disk as ThreadMessageDto[];
    }
  }
  return [];
}