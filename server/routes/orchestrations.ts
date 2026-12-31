import { Router, type Request, type Response } from "express";
import { logger } from "../lib/logger.js";
import {
  answerWorkerPermission,
  answerWorkerQuestion,
  cancelOrchestration,
  createOrchestration,
  deleteOrchestration,
  finishOrchestration,
  getOrchestrationDetail,
  getWorkerDiff,
  getWorkerOutput,
  listOrchestrations,
  listWorkers,
  pauseOrchestration,
  resolveMcpToken,
  resumeOrchestration,
  retryWorker,
  sendLeadMessage,
  sendWorkerMessage,
  spawnWorker,
  startOrchestration,
  stopWorker,
  emitUserMessageEvent,
  subscribeOrchestration,
} from "../lib/orchestrator.js";
import { handleMcpPayload } from "../lib/orchestration-mcp.js";

const router = Router();

function fail(res: Response, err: unknown, fallback: string, status = 400) {
  const message = err instanceof Error ? err.message : fallback;
  logger.warn("[Orchestrator]", { error: message });
  res.status(status).json({ error: message });
}

router.get("/projects/:projectId/orchestrations", async (req: Request, res: Response) => {
  try {
    const items = await listOrchestrations(String(req.params.projectId));
    res.json(items);
  } catch (err) {
    fail(res, err, "Failed to list orchestrations");
  }
});

router.post("/projects/:projectId/orchestrations", async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const created = await createOrchestration({
      projectId: String(req.params.projectId),
      goal: typeof body.goal === "string" ? body.goal : "",
      title: typeof body.title === "string" ? body.title : undefined,
      harnessId: typeof body.harnessId === "string" ? body.harnessId : undefined,
      modelLabel: typeof body.modelLabel === "string" ? body.modelLabel : null,
      maxConcurrency: typeof body.maxConcurrency === "number" ? body.maxConcurrency : undefined,
      maxWorkers: typeof body.maxWorkers === "number" ? body.maxWorkers : undefined,
    });
    if (body.start === true) {
      const detail = await startOrchestration(created.id);
      res.json(detail);
      return;
    }
    res.json(created);
  } catch (err) {
    fail(res, err, "Failed to create orchestration");
  }
});

router.get("/orchestrations/:id", async (req: Request, res: Response) => {
  try {
    const detail = await getOrchestrationDetail(String(req.params.id));
    if (!detail) {
      res.status(404).json({ error: "Orchestration not found" });
      return;
    }
    res.json(detail);
  } catch (err) {
    fail(res, err, "Failed to load orchestration");
  }
});

router.post("/orchestrations/:id/start", async (req: Request, res: Response) => {
  try {
    res.json(await startOrchestration(String(req.params.id)));
  } catch (err) {
    fail(res, err, "Failed to start orchestration");
  }
});

router.post("/orchestrations/:id/message", async (req: Request, res: Response) => {
  try {
    const prompt = typeof req.body?.prompt === "string" ? req.body.prompt : "";
    const result = await sendLeadMessage(String(req.params.id), prompt);
    await emitUserMessageEvent(String(req.params.id), prompt.trim());
    res.json(result);
  } catch (err) {
    fail(res, err, "Failed to send message");
  }
});

router.post("/orchestrations/:id/pause", async (req: Request, res: Response) => {
  try {
    const interrupt = req.body?.interrupt === true;
    res.json(await pauseOrchestration(String(req.params.id), interrupt));
  } catch (err) {
    fail(res, err, "Failed to pause orchestration");
  }
});

router.post("/orchestrations/:id/resume", async (req: Request, res: Response) => {
  try {
    res.json(await resumeOrchestration(String(req.params.id)));
  } catch (err) {
    fail(res, err, "Failed to resume orchestration");
  }
});

router.post("/orchestrations/:id/cancel", async (req: Request, res: Response) => {
  try {
    res.json(await cancelOrchestration(String(req.params.id)));
  } catch (err) {
    fail(res, err, "Failed to cancel orchestration");
  }
});

router.post("/orchestrations/:id/finish", async (req: Request, res: Response) => {
  try {
    const summary = typeof req.body?.summary === "string" ? req.body.summary : "";
    const force = req.body?.force === true;
    res.json(await finishOrchestration(String(req.params.id), summary, force));
  } catch (err) {
    fail(res, err, "Failed to finish orchestration");
  }
});

router.delete("/orchestrations/:id", async (req: Request, res: Response) => {
  try {
    const deleteTasks = req.query.tasks === "1" || req.query.tasks === "true";
    const removed = await deleteOrchestration(String(req.params.id), deleteTasks);
    if (!removed) {
      res.status(404).json({ error: "Orchestration not found" });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    fail(res, err, "Failed to delete orchestration");
  }
});

router.get("/orchestrations/:id/workers", async (req: Request, res: Response) => {
  try {
    res.json(await listWorkers(String(req.params.id)));
  } catch (err) {
    fail(res, err, "Failed to list workers");
  }
});

router.post("/orchestrations/:id/workers", async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const worker = await spawnWorker({
      orchestrationId: String(req.params.id),
      name: typeof body.name === "string" ? body.name : undefined,
      role: typeof body.role === "string" ? body.role : undefined,
      prompt: typeof body.prompt === "string" ? body.prompt : "",
      harnessId: typeof body.harnessId === "string" ? body.harnessId : undefined,
      model: typeof body.model === "string" ? body.model : null,
      workspace: body.workspace === "shared" ? "shared" : "task",
      by: "user",
    });
    res.json(worker);
  } catch (err) {
    fail(res, err, "Failed to spawn worker");
  }
});

router.post("/orchestrations/:id/workers/:workerId/message", async (req: Request, res: Response) => {
  try {
    const message = typeof req.body?.message === "string" ? req.body.message : "";
    const workerId = String(req.params.workerId);
    const detail = await getOrchestrationDetail(String(req.params.id));
    if (!detail || !detail.workers.some((w) => w.id === workerId)) {
      res.status(404).json({ error: "Worker not found" });
      return;
    }
    res.json(await sendWorkerMessage(workerId, message));
  } catch (err) {
    fail(res, err, "Failed to message worker");
  }
});

router.post("/orchestrations/:id/workers/:workerId/interrupt", async (req: Request, res: Response) => {
  try {
    const workerId = String(req.params.workerId);
    const detail = await getOrchestrationDetail(String(req.params.id));
    if (!detail || !detail.workers.some((w) => w.id === workerId)) {
      res.status(404).json({ error: "Worker not found" });
      return;
    }
    const reason = typeof req.body?.reason === "string" ? req.body.reason : "stopped by user";
    res.json(await stopWorker(workerId, reason));
  } catch (err) {
    fail(res, err, "Failed to stop worker");
  }
});

router.post("/orchestrations/:id/workers/:workerId/retry", async (req: Request, res: Response) => {
  try {
    const workerId = String(req.params.workerId);
    const detail = await getOrchestrationDetail(String(req.params.id));
    if (!detail || !detail.workers.some((w) => w.id === workerId)) {
      res.status(404).json({ error: "Worker not found" });
      return;
    }
    const prompt = typeof req.body?.prompt === "string" ? req.body.prompt : undefined;
    res.json(await retryWorker(workerId, prompt));
  } catch (err) {
    fail(res, err, "Failed to retry worker");
  }
});

router.post(
  "/orchestrations/:id/workers/:workerId/permission/:requestId",
  async (req: Request, res: Response) => {
    try {
      const workerId = String(req.params.workerId);
      const detail = await getOrchestrationDetail(String(req.params.id));
      if (!detail || !detail.workers.some((w) => w.id === workerId)) {
        res.status(404).json({ error: "Worker not found" });
        return;
      }
      const reply = req.body?.reply;
      const normalized = reply === "always" ? "always" : reply === "reject" ? "reject" : "once";
      res.json(
        await answerWorkerPermission(workerId, String(req.params.requestId), normalized, "user"),
      );
    } catch (err) {
      fail(res, err, "Failed to answer worker permission", 409);
    }
  },
);

router.post(
  "/orchestrations/:id/workers/:workerId/question/:requestId",
  async (req: Request, res: Response) => {
    try {
      const workerId = String(req.params.workerId);
      const detail = await getOrchestrationDetail(String(req.params.id));
      if (!detail || !detail.workers.some((w) => w.id === workerId)) {
        res.status(404).json({ error: "Worker not found" });
        return;
      }
      const raw = req.body?.answers;
      if (!Array.isArray(raw)) {
        res.status(400).json({ error: "answers must be an array of arrays" });
        return;
      }
      const answers = (raw as unknown[]).map((group) =>
        Array.isArray(group) ? group.map(String) : [String(group ?? "")],
      );
      res.json(await answerWorkerQuestion(workerId, String(req.params.requestId), answers, "user"));
    } catch (err) {
      fail(res, err, "Failed to answer worker question", 409);
    }
  },
);

router.get(
  "/orchestrations/:id/workers/:workerId/output",
  async (req: Request, res: Response) => {
    try {
      const workerId = String(req.params.workerId);
      const detail = await getOrchestrationDetail(String(req.params.id));
      if (!detail || !detail.workers.some((w) => w.id === workerId)) {
        res.status(404).json({ error: "Worker not found" });
        return;
      }
      const rawTail = Number(req.query.tailChars);
      const tailChars = Number.isFinite(rawTail) && rawTail > 0 ? rawTail : undefined;
      res.json(await getWorkerOutput(workerId, tailChars));
    } catch (err) {
      fail(res, err, "Failed to load worker output");
    }
  },
);

router.get(
  "/orchestrations/:id/workers/:workerId/diff",
  async (req: Request, res: Response) => {
    try {
      const workerId = String(req.params.workerId);
      const detail = await getOrchestrationDetail(String(req.params.id));
      if (!detail || !detail.workers.some((w) => w.id === workerId)) {
        res.status(404).json({ error: "Worker not found" });
        return;
      }
      res.json(await getWorkerDiff(workerId));
    } catch (err) {
      fail(res, err, "Failed to load worker diff");
    }
  },
);

router.get("/orchestrations/:id/events", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const detail = await getOrchestrationDetail(id).catch(() => null);
  if (!detail) {
    res.status(404).json({ error: "Orchestration not found" });
    return;
  }
  res.setHeader("content-type", "text/event-stream");
  res.setHeader("cache-control", "no-cache, no-transform");
  res.setHeader("x-accel-buffering", "no");
  res.flushHeaders();
  const write = (payload: unknown) => {
    if (!res.writableEnded && !res.destroyed) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };
  write({ type: "snapshot", data: detail });
  const unsubscribe = subscribeOrchestration(id, (event) => write(event));
  const heartbeat = setInterval(() => {
    if (!res.writableEnded) res.write(": ping\n\n");
  }, 15_000);
  res.on("close", () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
});

// MCP JSON-RPC endpoint. Bearer token identifies the lead orchestration or one
// worker; tools are scoped by role.
router.post("/orchestrator/mcp", async (req: Request, res: Response) => {
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    res.status(401).json({ error: "Missing bearer token" });
    return;
  }
  let ctx;
  try {
    ctx = await resolveMcpToken(token);
  } catch (err) {
    fail(res, err, "Failed to resolve token", 500);
    return;
  }
  if (!ctx) {
    res.status(401).json({ error: "Invalid token" });
    return;
  }
  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });
  try {
    const response = await handleMcpPayload(req.body, ctx, { signal: controller.signal });
    if (res.writableEnded) return;
    if (response === null) {
      res.status(202).end();
      return;
    }
    res.json(response);
  } catch (err) {
    fail(res, err, "MCP request failed", 500);
  }
});

export default router;
