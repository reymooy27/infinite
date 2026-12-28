import { Router, type Request, type Response } from "express";
import { prisma } from "../lib/prisma.js";
import { decrypt } from "../lib/crypto.js";
import { logger } from "../lib/logger.js";
import { detectRemoteOs } from "../lib/remote.js";
import { resolveScope } from "../lib/scope.js";
import { scopeEnv } from "../lib/task-env.js";
import type { SSHConnection } from "../lib/ssh.js";
import {
  createLocalExecutor,
  createLocalFs,
  createRemoteExecutor,
  createRemoteFs,
  detectCommands,
  runManager,
  RunActiveError,
  type ProjectFs,
  type RunEvent,
} from "../lib/task-runner.js";

const LOCAL_USER_ID = "local-user";
const router = Router();

class RunRouteError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "RunRouteError";
    this.statusCode = statusCode;
  }
}

async function loadConnection(connectionId: number): Promise<SSHConnection> {
  const row = await prisma.connection.findFirst({
    where: { id: connectionId, userId: LOCAL_USER_ID },
    select: {
      id: true,
      name: true,
      host: true,
      port: true,
      username: true,
      authType: true,
      passwordEncrypted: true,
      privateKeyEncrypted: true,
    },
  });
  if (!row) throw new RunRouteError("Connection not found", 404);
  const secret = process.env.ENCRYPTION_SECRET;
  if (!secret) throw new RunRouteError("ENCRYPTION_SECRET not set", 500);
  const connection: SSHConnection = {
    id: row.id,
    name: row.name,
    host: row.host,
    port: row.port,
    username: row.username,
    authType: row.authType as "password" | "key",
  };
  if (row.passwordEncrypted) connection.password = decrypt(row.passwordEncrypted, secret);
  if (row.privateKeyEncrypted) connection.privateKey = decrypt(row.privateKeyEncrypted, secret);
  return connection;
}

async function resolveTarget(scopeId: string) {
  const scope = await resolveScope(scopeId);
  if (!scope) throw new RunRouteError("Scope not found", 404);
  if (!scope.directory) throw new RunRouteError("Project directory not configured", 400);
  return { scope, directory: scope.directory };
}

async function targetFs(connectionId: number | null, directory: string): Promise<ProjectFs> {
  if (!connectionId) return createLocalFs(directory);
  return createRemoteFs(await loadConnection(connectionId), directory);
}

router.get("/projects/:scopeId/commands", async (req: Request, res: Response) => {
  try {
    const { scope, directory } = await resolveTarget(String(req.params.scopeId));
    const project = await prisma.project.findFirst({
      where: { id: scope.projectId, userId: LOCAL_USER_ID },
      select: { name: true },
    });
    const fsImpl = await targetFs(scope.connectionId, directory);
    const commands = await detectCommands(fsImpl);
    res.json({
      scopeId: scope.id,
      kind: scope.kind,
      projectName: project?.name ?? "Project",
      directory: scope.directory,
      connectionId: scope.connectionId,
      commands,
      activeRun: runManager.activeRunForScope(scope.id),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to detect commands";
    logger.error("[Runs] detect error", { error: message });
    res.status(err instanceof RunRouteError ? err.statusCode : 500).json({ error: message });
  }
});

router.post("/projects/:scopeId/runs", async (req: Request, res: Response) => {
  try {
    const { scope, directory } = await resolveTarget(String(req.params.scopeId));
    const commandId = typeof req.body?.commandId === "string" ? req.body.commandId : "";
    if (!commandId) throw new RunRouteError("commandId is required", 400);

    const fsImpl = await targetFs(scope.connectionId, directory);
    const commands = await detectCommands(fsImpl);
    const command = commands.find((item) => item.id === commandId);
    if (!command) throw new RunRouteError("Unknown command", 404);

    let executor;
    if (scope.connectionId) {
      const connection = await loadConnection(scope.connectionId);
      const remoteOs = await detectRemoteOs(connection);
      if (remoteOs === "windows") {
        throw new RunRouteError("Task runner is not supported on Windows SSH hosts yet", 400);
      }
      executor = createRemoteExecutor(connection);
    } else {
      executor = createLocalExecutor();
    }
    const env = await scopeEnv(scope.id);
    const run = await runManager.start({
      scopeId: scope.id,
      command,
      directory,
      env,
      executor,
    });
    res.status(201).json({ run });
  } catch (err) {
    if (err instanceof RunActiveError) {
      res.status(409).json({
        error: err.message,
        activeRun: runManager.get(err.activeRunId),
      });
      return;
    }
    const message = err instanceof Error ? err.message : "Failed to start run";
    if (!(err instanceof RunRouteError)) {
      logger.error("[Runs] start error", { error: message });
    }
    res.status(err instanceof RunRouteError ? err.statusCode : 500).json({ error: message });
  }
});

router.get("/projects/:scopeId/runs", async (req: Request, res: Response) => {
  try {
    const scope = await resolveScope(String(req.params.scopeId));
    if (!scope) throw new RunRouteError("Scope not found", 404);
    res.json({ runs: runManager.listForScope(scope.id) });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to list runs";
    res.status(err instanceof RunRouteError ? err.statusCode : 500).json({ error: message });
  }
});

router.get("/runs/:runId", async (req: Request, res: Response) => {
  const run = runManager.get(String(req.params.runId));
  if (!run) {
    res.status(404).json({ error: "Run not found" });
    return;
  }
  res.json({ run });
});

router.get("/runs/:runId/stream", async (req: Request, res: Response) => {
  const runId = String(req.params.runId);
  const run = runManager.get(runId);
  if (!run) {
    res.status(404).json({ error: "Run not found" });
    return;
  }

  res.setHeader("content-type", "text/event-stream");
  res.setHeader("cache-control", "no-cache, no-transform");
  res.setHeader("x-accel-buffering", "no");
  res.flushHeaders();

  let cleaned = false;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let unsubscribe: (() => void) | null = null;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (heartbeat) clearInterval(heartbeat);
    unsubscribe?.();
  };
  const send = (event: RunEvent) => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    if (event.type === "status" && event.run.status !== "running") {
      cleanup();
      res.end();
    }
  };

  unsubscribe = runManager.subscribe(runId, send);
  if (runManager.get(runId)?.status !== "running") {
    cleanup();
    if (!res.writableEnded) res.end();
    return;
  }
  heartbeat = setInterval(() => {
    if (!res.writableEnded) res.write(": ping\n\n");
  }, 15_000);
  res.on("close", cleanup);
});

router.post("/runs/:runId/cancel", async (req: Request, res: Response) => {
  const run = runManager.cancel(String(req.params.runId));
  if (!run) {
    res.status(404).json({ error: "Run not found" });
    return;
  }
  res.json({ run });
});

export default router;
