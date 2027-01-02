import { Router, type Request, type Response } from "express";
import { readOpenCodeHandoff } from "./opencode.js";
import { resolveScope } from "../lib/scope.js";
import { logger } from "../lib/logger.js";
import { runHarnessStream } from "../lib/harness-run.js";
import { materializeAttachments, cleanupAttachments } from "../lib/attachments.js";
import type { HarnessEvent } from "./claude.js";
import { hostdConfigured } from "../lib/hostd.js";
import { agentPreflight } from "../lib/agent-preflight.js";
import {
  HARNESS_IDS,
  getHarness,
  isHarnessId,
  type HarnessId,
} from "../lib/harness-registry.js";
import { createCheckpoint, restoreCheckpoint } from "../lib/checkpoints.js";
import { scopeEnv } from "../lib/task-env.js";
import { executeThreadTurn, threadScope } from "../lib/thread-runner.js";
import {
  createRun,
  finishRun,
  getRun,
  interruptRun,
  onRunEnd,
  pendingPermissions,
  pendingQuestions,
  replyPermission,
  replyQuestion,
  subscribeRun,
} from "../lib/thread-runs.js";
import {
  addCheckpoint,
  archivedProviderSessions,
  findOpenCodeThread,
  registerOpenCodeThread,
  switchThreadHarness,
  createThread,
  deleteThread,
  getCheckpoint,
  getThread,
  listCheckpoints,
  listThreads,
  loadThreadMessages,
  normalizeSessionTitle,
  renameThread,
  updateThread,
  type ThreadDto,
} from "../lib/thread-store.js";

function asHarness(value: unknown): HarnessId | null {
  return isHarnessId(value) ? value : null;
}

const router = Router();

router.get("/projects/:projectId/threads", async (req: Request, res: Response) => {
  try {
    const rawLimit = Number(req.query.limit);
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.min(Math.floor(rawLimit), 500)
        : 200;
    const includeTasks = req.query.includeTasks === "1" || req.query.includeTasks === "true";
    const threads = await listThreads(String(req.params.projectId), limit, { includeTasks });
    res.json(threads);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to list threads";
    logger.error("[Threads] list error", { error: message });
    res.status(500).json({ error: message });
  }
});

router.post("/projects/:projectId/threads", async (req: Request, res: Response) => {
  const harnessId = asHarness(req.body?.harnessId);
  if (!harnessId) {
    res.status(400).json({ error: `harnessId must be one of: ${HARNESS_IDS.join(", ")}` });
    return;
  }
  try {
    const thread = await createThread({
      scopeId: String(req.params.projectId),
      harnessId,
      title: typeof req.body?.title === "string" ? req.body.title : undefined,
      modelLabel: typeof req.body?.modelLabel === "string" ? req.body.modelLabel : null,
      taskId: typeof req.body?.taskId === "string" ? req.body.taskId : null,
    });
    res.json(thread);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create thread";
    logger.error("[Threads] create error", { error: message });
    res.status(500).json({ error: message });
  }
});

router.post("/projects/:projectId/threads/switch", async (req: Request, res: Response) => {
  const scopeId = String(req.params.projectId);
  const harnessId = asHarness(req.body?.harnessId);
  const threadId = typeof req.body?.threadId === "string" ? req.body.threadId : null;
  const sessionId = typeof req.body?.openCodeSessionId === "string" ? req.body.openCodeSessionId : null;
  if (!harnessId || (!threadId && !sessionId)) {
    res.status(400).json({ error: "A target harness and an existing thread or OpenCode session are required" });
    return;
  }
  try {
    let thread = threadId ? await getThread(threadId) : await findOpenCodeThread(scopeId, sessionId!);
    if (!thread && !threadId && sessionId) {
      const scope = await resolveScope(scopeId);
      if (scope) {
        await listThreads(scopeId);
        thread = await findOpenCodeThread(scopeId, sessionId);
        if (!thread && !(await archivedProviderSessions(scope.projectId, "opencode")).has(sessionId)) {
          const live = await readOpenCodeHandoff(scopeId, sessionId, true);
          if (live) thread = await registerOpenCodeThread(scopeId, { id: sessionId, title: live.title });
        }
      }
    }
    if (!thread || (thread.taskId ?? thread.projectId) !== scopeId) {
      res.status(404).json({ error: "Thread not found in this project or task" });
      return;
    }
    const id = thread.id;
    const run = createRun(id);
    if (!run) {
      res.status(409).json({ error: "Wait for the current turn to finish before switching harnesses" });
      return;
    }
    try {
      const current = await getThread(id);
      if (!current || (sessionId && current.providerSessionId !== sessionId && current.harnessId !== harnessId)) {
        res.status(409).json({ error: "The active session changed. Reopen the thread and try again" });
        return;
      }
      const source = current.harnessId === "opencode" && current.harnessId !== harnessId && current.providerSessionId
        ? await readOpenCodeHandoff(scopeId, current.providerSessionId, false)
        : null;
      res.json(await switchThreadHarness(current, harnessId, source?.messages));
    } finally {
      finishRun(id, run);
    }
  } catch (err) {
    res.status(409).json({ error: err instanceof Error ? err.message : "Could not switch harnesses" });
  }
});

router.get("/threads/:id", async (req: Request, res: Response) => {
  const thread = await getThread(String(req.params.id));
  if (!thread) {
    res.status(404).json({ error: "Thread not found" });
    return;
  }
  res.json(thread);
});

router.get("/threads/:id/messages", async (req: Request, res: Response) => {
  const thread = await getThread(String(req.params.id));
  if (!thread) {
    res.status(404).json({ error: "Thread not found" });
    return;
  }
  try {
    res.json(await loadThreadMessages(thread));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load messages";
    logger.error("[Threads] messages error", { error: message });
    res.status(500).json({ error: message });
  }
});

router.patch("/threads/:id", async (req: Request, res: Response) => {
  const thread = await getThread(String(req.params.id));
  if (!thread) {
    res.status(404).json({ error: "Thread not found" });
    return;
  }
  const title = normalizeSessionTitle(req.body?.title);
  if (!title) {
    res.status(400).json({ error: "title is required" });
    return;
  }
  try {
    const renamed = await renameThread(thread, title);
    res.json({ ok: true, title: renamed.title });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to rename session";
    logger.error("[Threads] rename error", { threadId: thread.id, error: message });
    res.status(502).json({ error: message });
  }
});

router.delete("/threads/:id", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  interruptRun(id);
  await deleteThread(id);
  res.json({ ok: true });
});

router.post("/threads/:id/interrupt", (req: Request, res: Response) => {
  const id = String(req.params.id);
  res.json({ ok: interruptRun(id) });
});

router.post("/threads/:id/permission/:requestId", (req: Request, res: Response) => {
  const id = String(req.params.id);
  const requestId = String(req.params.requestId);
  const reply = req.body?.reply;
  const normalized = reply === "always" ? "always" : reply === "reject" ? "reject" : "once";
  if (!replyPermission(id, requestId, normalized)) {
    res.status(409).json({ error: "Permission request is not pending" });
    return;
  }
  res.json({ ok: true });
});

router.post("/threads/:id/question/:requestId", (req: Request, res: Response) => {
  const id = String(req.params.id);
  const requestId = String(req.params.requestId);
  const answers = Array.isArray(req.body?.answers)
    ? (req.body.answers as unknown[]).map((group) =>
        Array.isArray(group) ? group.map(String) : [String(group ?? "")],
      )
    : null;
  if (!answers) {
    res.status(400).json({ error: "answers must be an array of arrays" });
    return;
  }
  if (!replyQuestion(id, requestId, answers)) {
    res.status(409).json({ error: "Question request is not pending" });
    return;
  }
  res.json({ ok: true });
});

router.get("/threads/:id/events", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const thread = await getThread(id);
  if (!thread) {
    res.status(404).json({ error: "Thread not found" });
    return;
  }
  res.setHeader("content-type", "text/event-stream");
  res.setHeader("cache-control", "no-cache, no-transform");
  res.setHeader("x-accel-buffering", "no");
  res.flushHeaders();

  const write = (event: HarnessEvent) => {
    if (!res.writableEnded && !res.destroyed) res.write(`data: ${JSON.stringify(event)}\n\n`);
  };
  const finish = () => {
    if (res.writableEnded || res.destroyed) return;
    res.write("data: [DONE]\n\n");
    res.end();
  };
  const unsubscribe = subscribeRun(id, write);
  if (!unsubscribe) {
    finish();
    return;
  }
  const unsubscribeEnd = onRunEnd(id, finish);
  for (const p of pendingPermissions(id)) {
    write({
      type: "permission",
      sessionId: p.sessionId,
      requestID: p.requestID,
      label: p.label,
      detail: p.detail,
    });
  }
  for (const q of pendingQuestions(id)) {
    write({ type: "question", sessionId: q.sessionID, question: q });
  }
  const heartbeat = setInterval(() => {
    if (!res.writableEnded) res.write(": ping\n\n");
  }, 15_000);
  res.on("close", () => {
    clearInterval(heartbeat);
    unsubscribe();
    unsubscribeEnd?.();
  });
});

router.post("/threads/:id/compact", async (req: Request, res: Response) => {
  const thread = await getThread(String(req.params.id));
  if (!thread) {
    res.status(404).json({ error: "Thread not found" });
    return;
  }
  const harness = getHarness(thread.harnessId);
  if (!harness) {
    res.status(400).json({ error: `unknown harness: ${thread.harnessId}` });
    return;
  }
  if (harness.protocol !== "thread") {
    res.status(400).json({ error: `${harness.label} compacts through its proxy summarize endpoint` });
    return;
  }
  if (!harness.capabilities.compact) {
    res.status(400).json({
      error: `${harness.label} exposes /compact only in its interactive CLI; not available in exec mode`,
    });
    return;
  }
  if (!thread.providerSessionId) {
    res.status(400).json({ error: "Nothing to compact in this session yet" });
    return;
  }
  const { directory, connectionId } = await threadScope(thread);
  if (!directory) {
    res.status(400).json({ error: "Project has no directory" });
    return;
  }
  const compactProblem = agentPreflight(
    { directory, connectionId },
    harness.id,
    { checkLocalDirectory: !hostdConfigured },
  );
  if (compactProblem) {
    res.status(400).json({ error: compactProblem });
    return;
  }

  const run = createRun(thread.id);
  if (!run) {
    res.status(409).json({ error: "Thread is already running" });
    return;
  }
  try {
    await runHarnessStream({
      harness: harness.id,
      directory,
      env: await scopeEnv(thread.taskId ?? undefined),
      prompt: "/compact",
      resume: thread.providerSessionId,
      mode: "build",
      signal: run.controller.signal,
      onEvent: () => {},
    });
    const messages = await loadThreadMessages(thread);
    res.json({ ok: true, messages });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to compact";
    logger.error("[Threads] compact error", { threadId: thread.id, error: message });
    res.status(500).json({ error: message });
  } finally {
    finishRun(thread.id, run);
  }
});

router.get("/threads/:id/checkpoints", async (req: Request, res: Response) => {
  const thread = await getThread(String(req.params.id));
  if (!thread) {
    res.status(404).json({ error: "Thread not found" });
    return;
  }
  try {
    res.json(await listCheckpoints(thread.id));
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to list checkpoints" });
  }
});

router.post("/threads/:id/checkpoints/:checkpointId/restore", async (req: Request, res: Response) => {
  const thread = await getThread(String(req.params.id));
  if (!thread) {
    res.status(404).json({ error: "Thread not found" });
    return;
  }
  if (getRun(thread.id)) {
    res.status(409).json({ error: "Thread is running" });
    return;
  }
  const checkpoint = await getCheckpoint(thread.id, String(req.params.checkpointId));
  if (!checkpoint) {
    res.status(404).json({ error: "Checkpoint not found" });
    return;
  }
  const { directory } = await threadScope(thread);
  if (!directory) {
    res.status(400).json({ error: "Project has no directory" });
    return;
  }
  try {
    const safety = await createCheckpoint(directory, "Before restore").catch(() => null);
    if (safety) await addCheckpoint(thread.id, safety, "Before restore").catch(() => {});
    await restoreCheckpoint(directory, checkpoint.commit);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to restore checkpoint" });
  }
});

router.post("/threads/:id/run", async (req: Request, res: Response) => {
  const thread = await getThread(String(req.params.id));
  if (!thread) {
    res.status(404).json({ error: "Thread not found" });
    return;
  }
  const harness = getHarness(thread.harnessId);
  if (!harness) {
    res.status(400).json({ error: `unknown harness: ${thread.harnessId}` });
    return;
  }
  if (harness.protocol !== "thread") {
    res.status(400).json({ error: `${harness.label} threads stream through the ${harness.id} proxy` });
    return;
  }
  if (req.body?.harnessId !== undefined && req.body.harnessId !== thread.harnessId) {
    res.status(409).json({ error: "The thread harness changed. Reopen the thread and try again" });
    return;
  }
  const prompt = typeof req.body?.prompt === "string" ? req.body.prompt : "";
  if (!prompt.trim()) {
    res.status(400).json({ error: "prompt is required" });
    return;
  }
  const model = typeof req.body?.model === "string" && req.body.model ? req.body.model : undefined;
  const mode = req.body?.mode === "plan" ? "plan" : req.body?.mode === "build" ? "build" : undefined;
  const attachments = materializeAttachments(req.body?.attachments);
  const promptWithFiles = attachments.note ? `${attachments.note}${prompt}` : prompt;

  const { directory } = await threadScope(thread);
  if (!directory) {
    cleanupAttachments(attachments.dir);
    res.status(400).json({ error: "Project has no directory" });
    return;
  }

  const run = createRun(thread.id);
  if (!run) {
    cleanupAttachments(attachments.dir);
    res.status(409).json({ error: "Thread is already running" });
    return;
  }

  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let removeSubscriber: (() => void) | undefined;

  res.setHeader("content-type", "text/event-stream");
  res.setHeader("cache-control", "no-cache, no-transform");
  res.setHeader("x-accel-buffering", "no");
  res.flushHeaders();

  const writeEvent = (event: HarnessEvent) => {
    if (!res.writableEnded && !res.destroyed) res.write(`data: ${JSON.stringify(event)}\n\n`);
  };
  run.subscribers.add(writeEvent);
  removeSubscriber = () => run.subscribers.delete(writeEvent);

  // A claude turn can go silent for long stretches while it thinks, so nothing
  // is written between events and the proxy/transport buffers the response —
  // the UI looks stale until a hard refresh. A comment heartbeat keeps bytes
  // flowing; the client only parses `data:` lines, so it ignores these.
  heartbeat = setInterval(() => {
    if (!res.writableEnded) res.write(": ping\n\n");
  }, 15_000);
  res.on("close", () => {
    if (heartbeat) clearInterval(heartbeat);
    removeSubscriber?.();
  });

  try {
    const current = await getThread(thread.id);
    if (!current || current.harnessId !== thread.harnessId) {
      writeEvent({ type: "error", message: "The thread harness changed. Reopen the thread and try again" });
      return;
    }
    await executeThreadTurn(current, run, { prompt: promptWithFiles, model, mode });
  } finally {
    finishRun(thread.id, run);
    if (heartbeat) clearInterval(heartbeat);
    removeSubscriber?.();
    cleanupAttachments(attachments.dir);
    if (!res.writableEnded) {
      res.write("data: [DONE]\n\n");
      res.end();
    }
  }
});

export type { ThreadDto };
export default router;