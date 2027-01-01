import { Router, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { prisma } from "../lib/prisma.js";
import { decrypt } from "../lib/crypto.js";
import { logger } from "../lib/logger.js";
import { resolveScope } from "../lib/scope.js";
import { detectRemoteOs, runRemote } from "../lib/remote.js";
import { ensureLocalTunnel, type SSHConnection } from "../lib/ssh.js";
import { isPreviewPortListening } from "../lib/preview-port.js";
import {
  buildRemotePreviewDetectCommand,
  buildRemotePreviewInspectCommand,
  buildRemotePreviewStartCommand,
  buildRemotePreviewStopCommand,
  detectPreviewCommand,
  localPreviewManager,
  parsePort,
  parsePortFromLogs,
  parseRemotePid,
  parseRemotePreviewDetectOutput,
  parseRemotePreviewInspect,
  previewUrl,
  type PreviewDetection,
  type PreviewServerInfo,
} from "../lib/preview-servers.js";

const LOCAL_USER_ID = "local-user";
const router = Router();

interface RemotePreviewEntry {
  info: PreviewServerInfo;
  logFile: string;
  connectionId: number;
}

const remoteEntries = new Map<string, RemotePreviewEntry>();

class PreviewRouteError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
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
  if (!row) throw new PreviewRouteError(404, "Connection not found");
  const secret = process.env.ENCRYPTION_SECRET;
  if (!secret) throw new PreviewRouteError(500, "ENCRYPTION_SECRET not set");
  const connection: SSHConnection = {
    id: row.id,
    name: row.name,
    host: row.host,
    port: row.port,
    username: row.username,
    authType: row.authType as "password" | "key",
  };
  if (row.passwordEncrypted) {
    connection.password = decrypt(row.passwordEncrypted, secret);
  }
  if (row.privateKeyEncrypted) {
    connection.privateKey = decrypt(row.privateKeyEncrypted, secret);
  }
  return connection;
}

function parseConnectionId(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

async function resolvePreviewScope(req: Request<{ scopeId: string }>) {
  const scope = await resolveScope(req.params.scopeId);
  if (!scope) throw new PreviewRouteError(404, "Project not found");
  const queryDirectory =
    typeof req.query.directory === "string" ? req.query.directory.trim() : "";
  const directory = queryDirectory || scope.directory?.trim() || "";
  if (!directory) {
    throw new PreviewRouteError(400, "Project directory not configured");
  }
  const queryConnection = parseConnectionId(req.query.connectionId);
  const bodyConnection =
    req.body && typeof req.body === "object"
      ? parseConnectionId(
          typeof req.body.connectionId === "number"
            ? String(req.body.connectionId)
            : req.body.connectionId,
        )
      : null;
  const connectionId = queryConnection ?? bodyConnection ?? scope.connectionId ?? null;
  let fallbackPort: number | null = null;
  if (scope.kind === "task") {
    const task = await prisma.task.findFirst({
      where: { id: scope.id, projectId: scope.projectId },
      select: { port: true },
    });
    fallbackPort = parsePort(task?.port ?? null);
  }
  return { scope, directory, connectionId, fallbackPort };
}

async function detectLocal(
  directory: string,
  fallbackPort: number | null,
): Promise<PreviewDetection> {
  let pkg: unknown = null;
  try {
    pkg = JSON.parse(await readFile(join(directory, "package.json"), "utf8"));
  } catch {
    pkg = null;
  }
  let lockfiles: string[] = [];
  try {
    lockfiles = await readdir(directory);
  } catch {
    lockfiles = [];
  }
  try {
    await stat(join(directory, "app/src/main/AndroidManifest.xml"));
    lockfiles.push("app/src/main/AndroidManifest.xml");
  } catch {
    // not an Android app module
  }
  return detectPreviewCommand(
    pkg && typeof pkg === "object" ? (pkg as Record<string, unknown>) : null,
    { fallbackPort, lockfiles, files: lockfiles },
  );
}

async function detectRemote(
  connection: SSHConnection,
  directory: string,
  fallbackPort: number | null,
): Promise<PreviewDetection> {
  const remoteOs = await detectRemoteOs(connection);
  if (remoteOs === "windows") {
    throw new PreviewRouteError(
      400,
      "Preview servers are not supported on Windows SSH hosts yet",
    );
  }
  const result = await runRemote(
    connection,
    { posix: buildRemotePreviewDetectCommand(directory) },
    { timeoutMs: 10_000 },
  );
  const { pkg, lockfiles } = parseRemotePreviewDetectOutput(result.stdout);
  return detectPreviewCommand(pkg, { fallbackPort, lockfiles, files: lockfiles });
}

async function detectForTarget(
  directory: string,
  connectionId: number | null,
  fallbackPort: number | null,
): Promise<PreviewDetection> {
  if (!connectionId) return detectLocal(directory, fallbackPort);
  const connection = await loadConnection(connectionId);
  return detectRemote(connection, directory, fallbackPort);
}

function remoteEntryFor(scopeId: string, serverId: string): RemotePreviewEntry | null {
  const entry = remoteEntries.get(serverId);
  if (!entry || entry.info.scopeId !== scopeId) return null;
  return entry;
}

async function refreshRemoteEntry(
  entry: RemotePreviewEntry,
  connection: SSHConnection,
): Promise<void> {
  const pid = entry.info.pid;
  if (pid) {
    try {
      const result = await runRemote(
        connection,
        { posix: buildRemotePreviewInspectCommand(pid, entry.logFile) },
        { timeoutMs: 8_000 },
      );
      const parsed = parseRemotePreviewInspect(result.stdout);
      if (parsed.logs.length > 0) {
        entry.info.logs = parsed.logs.slice(-400);
      }
      if (parsed.status === "running") {
        entry.info.status = "running";
        const logPort = parsePortFromLogs(parsed.logs);
        if (logPort && logPort !== entry.info.port) {
          entry.info.port = logPort;
          entry.info.directUrl = previewUrl(logPort, connection.host);
          try {
            const tunnel = await ensureLocalTunnel(connection, "127.0.0.1", logPort);
            entry.info.url = tunnel.url;
          } catch {
            entry.info.url = previewUrl(logPort);
          }
        }
      } else {
        entry.info.status = "stopped";
        entry.info.pid = null;
        entry.info.stoppedAt = new Date().toISOString();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Remote status failed";
      entry.info.error = message;
    }
  }
}

async function startRemotePreview(input: {
  scopeId: string;
  directory: string;
  command: string;
  port: number | null;
  name: string;
  connectionId: number;
}): Promise<PreviewServerInfo> {
  const connection = await loadConnection(input.connectionId);
  const remoteOs = await detectRemoteOs(connection);
  if (remoteOs === "windows") {
    throw new PreviewRouteError(
      400,
      "Preview servers are not supported on Windows SSH hosts yet",
    );
  }
  const id = randomUUID();
  const logFile = `/tmp/infinite-preview-${id}.log`;
  const started = await runRemote(
    connection,
    {
      posix: buildRemotePreviewStartCommand({
        directory: input.directory,
        command: input.command,
        port: input.port,
        logFile,
        pidFile: `/tmp/infinite-preview-${id}.pid`,
      }),
    },
    { timeoutMs: 10_000 },
  );
  const pid = parseRemotePid(started.stdout);
  if (!pid) {
    throw new PreviewRouteError(
      400,
      started.stderr.trim() || "Failed to start remote preview server",
    );
  }
  let url: string | null = null;
  if (input.port) {
    url = previewUrl(input.port);
    try {
      const tunnel = await ensureLocalTunnel(connection, "127.0.0.1", input.port);
      url = tunnel.url;
    } catch (error) {
      await runRemote(
        connection,
        { posix: buildRemotePreviewStopCommand(pid) },
        { timeoutMs: 5_000 },
      ).catch(() => null);
      throw new PreviewRouteError(
        400,
        error instanceof Error ? error.message : "Failed to open SSH tunnel",
      );
    }
  }
  const info: PreviewServerInfo = {
    id,
    scopeId: input.scopeId,
    name: input.name,
    command: input.command,
    port: input.port,
    url,
    // The tunnel above only listens on the server host's loopback, so a
    // browser on another machine (or outside the container) cannot reach it.
    directUrl: input.port ? previewUrl(input.port, connection.host) : null,
    status: "running",
    pid,
    error: null,
    logs: [],
    startedAt: new Date().toISOString(),
    stoppedAt: null,
    exitCode: null,
    connectionId: input.connectionId,
    directory: input.directory,
    remote: true,
  };
  remoteEntries.set(id, { info, logFile, connectionId: input.connectionId });
  return { ...info, logs: [...info.logs] };
}

async function stopRemotePreview(
  entry: RemotePreviewEntry,
): Promise<PreviewServerInfo> {
  if (entry.info.pid) {
    try {
      const connection = await loadConnection(entry.connectionId);
      await runRemote(
        connection,
        { posix: buildRemotePreviewStopCommand(entry.info.pid) },
        { timeoutMs: 8_000 },
      );
    } catch (error) {
      logger.warn("[Preview] failed to stop remote server", {
        id: entry.info.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  entry.info.status = "stopped";
  entry.info.pid = null;
  entry.info.stoppedAt = new Date().toISOString();
  return { ...entry.info, logs: [...entry.info.logs] };
}

async function listPreviewServers(
  scopeId: string,
  directory: string,
  connectionId: number | null,
): Promise<PreviewServerInfo[]> {
  if (!connectionId) {
    const browserPort = parsePort(process.env.PREVIEW_PORT_3000);
    const servers = localPreviewManager.list(scopeId);
    return Promise.all(servers.map(async (server) => {
      if (server.port !== 3000 || !browserPort) return server;
      const browserReady = server.status === "running" && await isPreviewPortListening(3000);
      return { ...server, browserPort, browserReady };
    }));
  }
  const connection = await loadConnection(connectionId);
  const remoteOs = await detectRemoteOs(connection);
  if (remoteOs === "windows") {
    throw new PreviewRouteError(
      400,
      "Preview servers are not supported on Windows SSH hosts yet",
    );
  }
  const servers: PreviewServerInfo[] = [];
  for (const entry of remoteEntries.values()) {
    if (entry.info.scopeId !== scopeId || entry.connectionId !== connectionId) {
      continue;
    }
    await refreshRemoteEntry(entry, connection);
    servers.push({ ...entry.info, logs: [...entry.info.logs] });
  }
  servers.sort((a, b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? ""));
  return servers;
}

async function startPreview(input: {
  scopeId: string;
  directory: string;
  connectionId: number | null;
  fallbackPort: number | null;
  rawCommand: unknown;
  rawPort: unknown;
  rawName: unknown;
}): Promise<PreviewServerInfo> {
  let requestedPort: number | null = null;
  if (
    input.rawPort !== undefined &&
    input.rawPort !== null &&
    String(input.rawPort).trim() !== ""
  ) {
    requestedPort = parsePort(input.rawPort);
    if (!requestedPort) throw new PreviewRouteError(400, "Invalid port");
  }
  let command =
    typeof input.rawCommand === "string" ? input.rawCommand.trim() : "";
  let port = requestedPort;
  if (!command || !port) {
    const detected = await detectForTarget(
      input.directory,
      input.connectionId,
      input.fallbackPort,
    );
    if (!command) command = detected.command ?? "";
    if (!port) {
      port = detected.port ?? (detected.project === "android" ? null : 3000);
    }
  }
  if (!command) {
    throw new PreviewRouteError(
      400,
      "No dev command detected; specify a command to run",
    );
  }
  const rawName = typeof input.rawName === "string" ? input.rawName.trim() : "";
  const name = rawName || `Preview ${port ?? "command"}`;
  if (input.connectionId) {
    return startRemotePreview({
      scopeId: input.scopeId,
      directory: input.directory,
      command,
      port,
      name,
      connectionId: input.connectionId,
    });
  }
  return localPreviewManager.start({
    scopeId: input.scopeId,
    directory: input.directory,
    command,
    port,
    name,
    connectionId: null,
  });
}

function sendError(res: Response, error: unknown, fallback: string) {
  if (error instanceof PreviewRouteError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  const message = error instanceof Error ? error.message : fallback;
  if (message === "Project directory not found") {
    res.status(400).json({ error: message });
    return;
  }
  if (message === "Project not found" || message === "Preview server not found") {
    res.status(404).json({ error: message });
    return;
  }
  if (
    message === "Command is required" ||
    message === "Invalid port" ||
    message.startsWith("Port ")
  ) {
    res.status(message.startsWith("Port ") ? 409 : 400).json({ error: message });
    return;
  }
  if (message === "Connection not found") {
    res.status(404).json({ error: message });
    return;
  }
  if (message === "ENCRYPTION_SECRET not set") {
    res.status(500).json({ error: message });
    return;
  }
  logger.error("[Preview] request failed", { error: message });
  res.status(500).json({ error: message || fallback });
}

// GET /api/projects/:scopeId/preview?connectionId=...&directory=...
router.get("/:scopeId/preview", async (req: Request<{ scopeId: string }>, res: Response) => {
  try {
    const { scope, directory, connectionId, fallbackPort } =
      await resolvePreviewScope(req);
    const [servers, detected] = await Promise.all([
      listPreviewServers(scope.id, directory, connectionId),
      detectForTarget(directory, connectionId, fallbackPort),
    ]);
    res.json({ servers, detected, directory });
  } catch (error) {
    sendError(res, error, "Failed to list preview servers");
  }
});

// POST /api/projects/:scopeId/preview
router.post("/:scopeId/preview", async (req: Request<{ scopeId: string }>, res: Response) => {
  try {
    const { scope, directory, connectionId, fallbackPort } =
      await resolvePreviewScope(req);
    const info = await startPreview({
      scopeId: scope.id,
      directory,
      connectionId,
      fallbackPort,
      rawCommand: req.body?.command,
      rawPort: req.body?.port,
      rawName: req.body?.name,
    });
    res.json(info);
  } catch (error) {
    sendError(res, error, "Failed to start preview server");
  }
});

// DELETE /api/projects/:scopeId/preview/:serverId?connectionId=...
router.delete(
  "/:scopeId/preview/:serverId",
  async (
    req: Request<{ scopeId: string; serverId: string }>,
    res: Response,
  ) => {
    try {
      const { scope, connectionId } = await resolvePreviewScope(req);
      const local = localPreviewManager.get(req.params.serverId);
      if (local && local.scopeId === scope.id) {
        const server = await localPreviewManager.stop(req.params.serverId);
        res.json({ ok: true, server });
        return;
      }
      const remote = remoteEntryFor(scope.id, req.params.serverId);
      if (remote && (!connectionId || remote.connectionId === connectionId)) {
        const server = await stopRemotePreview(remote);
        res.json({ ok: true, server });
        return;
      }
      throw new PreviewRouteError(404, "Preview server not found");
    } catch (error) {
      sendError(res, error, "Failed to stop preview server");
    }
  },
);

// POST /api/projects/:scopeId/preview/:serverId/restart
router.post(
  "/:scopeId/preview/:serverId/restart",
  async (
    req: Request<{ scopeId: string; serverId: string }>,
    res: Response,
  ) => {
    try {
      const { scope, connectionId } = await resolvePreviewScope(req);
      const local = localPreviewManager.get(req.params.serverId);
      if (local && local.scopeId === scope.id) {
        const server = await localPreviewManager.restart(req.params.serverId);
        res.json(server);
        return;
      }
      const remote = remoteEntryFor(scope.id, req.params.serverId);
      if (remote && (!connectionId || remote.connectionId === connectionId)) {
        const previous = { ...remote.info };
        await stopRemotePreview(remote);
        const server = await startRemotePreview({
          scopeId: scope.id,
          directory: previous.directory,
          command: previous.command,
          port: previous.port,
          name: previous.name,
          connectionId: remote.connectionId,
        });
        remoteEntries.delete(remote.info.id);
        res.json(server);
        return;
      }
      throw new PreviewRouteError(404, "Preview server not found");
    } catch (error) {
      sendError(res, error, "Failed to restart preview server");
    }
  },
);

export default router;
