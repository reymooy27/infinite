import { randomUUID } from "node:crypto";
import { prisma } from "./prisma.js";
import { listSessions, loadTranscript } from "./opencodeDb.js";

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
    select: { providerSessionId: true },
  });
  const known = new Set(existing.map((row) => row.providerSessionId));
  const missing = sessions.filter((session) => !known.has(session.id));
  if (missing.length === 0) return;
  try {
    await prisma.agentThread.createMany({
      data: missing.map((session) => ({
        projectId,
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

export async function listThreads(projectId: string): Promise<ThreadDto[]> {
  await importOpencodeThreads(projectId);
  const rows = await prisma.agentThread.findMany({
    where: { projectId, userId: "local-user" },
    orderBy: { updatedAt: "desc" },
    take: 200,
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
  return rows.map((row) => ({
    info: {
      id: row.id,
      role: row.role,
      time: { created: row.createdAt.getTime() },
    },
    parts: Array.isArray(row.parts) ? (row.parts as unknown[]) : [],
  }));
}