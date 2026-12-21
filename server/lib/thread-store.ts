import { randomUUID } from "node:crypto";
import { prisma } from "./prisma.js";
import { listSessions, loadTranscript } from "./opencodeDb.js";
import { listDiskHarnessSessions, loadDiskTranscript } from "./harness-sessions.js";

type HarnessId = "opencode" | "claude" | "codex";
type HarnessMessagePart =
  | { kind: "text"; text: string }
  | { kind: "tool"; name: string; input?: unknown; output?: unknown };

export interface ThreadDto {
  id: string;
  projectId: string;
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

export async function projectDirectory(projectId: string): Promise<string | null> {
  const project = await prisma.project.findFirst({
    where: { id: projectId, userId: "local-user" },
    select: { directory: true },
  });
  return project?.directory || null;
}

async function importOpencodeThreads(projectId: string): Promise<void> {
  const directory = await projectDirectory(projectId);
  if (!directory) return;
  let sessions: ReturnType<typeof listSessions>;
  try {
    sessions = listSessions(directory, { limit: 200, excludeSubagents: true });
  } catch {
    return;
  }
  if (sessions.length === 0) return;
  const existing = await prisma.agentThread.findMany({
    where: { projectId, harnessId: "opencode" },
    select: {
      id: true,
      providerSessionId: true,
      title: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  const known = new Map(existing.map((row) => [row.providerSessionId, row]));
  const missing = sessions.filter((session) => !known.has(session.id));
  if (missing.length > 0) {
    try {
      await prisma.agentThread.createMany({
        data: missing.map((session) => ({
          projectId,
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
    const title = session.title ?? row.title;
    const createdAt = session.created ? new Date(session.created) : row.createdAt;
    const updatedAt = session.updated ? new Date(session.updated) : row.updatedAt;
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
  projectId: string,
  harnessId: "claude" | "codex",
): Promise<void> {
  const directory = await projectDirectory(projectId);
  if (!directory) return;
  const sessions = listDiskHarnessSessions(harnessId, directory, 200);
  if (sessions.length === 0) return;
  const existing = await prisma.agentThread.findMany({
    where: { projectId, harnessId },
    select: { id: true, providerSessionId: true, createdAt: true, updatedAt: true },
  });
  const known = new Map(existing.map((row) => [row.providerSessionId, row]));
  const missing = sessions.filter((s) => !known.has(s.providerSessionId));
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
  projectId: string,
  limit = 200,
): Promise<ThreadDto[]> {
  const now = Date.now();
  await importOpencodeThreads(projectId);
  if (now - (lastImport.get(projectId) ?? 0) >= IMPORT_TTL_MS) {
    lastImport.set(projectId, now);
    await Promise.all([
      importDiskHarnessThreads(projectId, "claude"),
      importDiskHarnessThreads(projectId, "codex"),
    ]);
  }
  const rows = await prisma.agentThread.findMany({
    where: { projectId, userId: "local-user" },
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
  projectId: string;
  harnessId: HarnessId;
  title?: string;
  modelLabel?: string | null;
}): Promise<ThreadDto> {
  const row = await prisma.agentThread.create({
    data: {
      projectId: input.projectId,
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
    const directory = await projectDirectory(thread.projectId);
    if (directory) {
      const disk = loadDiskTranscript(thread.harnessId, thread.providerSessionId, directory);
      if (disk && disk.length > 0) return disk as ThreadMessageDto[];
    }
  }
  return [];
}