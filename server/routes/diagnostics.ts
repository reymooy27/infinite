import { Router, type Request, type Response } from "express";
import { prisma } from "../lib/prisma.js";
import { decrypt } from "../lib/crypto.js";
import { logger } from "../lib/logger.js";
import { resolveScope } from "../lib/scope.js";
import { detectRemoteOs, runRemote } from "../lib/remote.js";
import type { SSHConnection } from "../lib/ssh.js";
import {
  buildRemoteDiagnosticsCommand,
  parseRemoteDiagnosticsOutput,
  REMOTE_SECTION_PREFIX,
  runLocalDiagnostics,
  type DiagnosticsResult,
} from "../lib/diagnostics.js";

const LOCAL_USER_ID = "local-user";
const CACHE_TTL_MS = 15_000;
const router = Router();

const cache = new Map<string, { result: DiagnosticsResult; expiresAt: number }>();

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
  if (!row) throw new Error("Connection not found");
  const secret = process.env.ENCRYPTION_SECRET;
  if (!secret) throw new Error("ENCRYPTION_SECRET not set");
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

async function computeDiagnostics(
  directory: string,
  connectionId: number | null,
): Promise<DiagnosticsResult> {
  if (!connectionId) {
    return runLocalDiagnostics(directory);
  }

  const connection = await loadConnection(connectionId);
  const remoteOs = await detectRemoteOs(connection);
  if (remoteOs === "windows") {
    throw new Error("Diagnostics are not supported on Windows SSH hosts yet");
  }
  const started = Date.now();
  const command = buildRemoteDiagnosticsCommand({ directory });
  const remote = await runRemote(
    connection,
    { posix: command },
    { timeoutMs: 70_000 },
  );
  if (!remote.stdout.includes(REMOTE_SECTION_PREFIX)) {
    throw new Error(remote.stderr.trim() || "Remote diagnostics failed");
  }
  const parsed = parseRemoteDiagnosticsOutput(remote.stdout, { baseDir: directory });
  return {
    diagnostics: parsed.diagnostics,
    sources: parsed.sources,
    truncated: parsed.truncated,
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
  };
}

// GET /api/projects/:id/diagnostics?connectionId=...&refresh=true
router.get("/:id/diagnostics", async (req: Request<{ id: string }>, res: Response) => {
  try {
    const scope = await resolveScope(req.params.id);
    if (!scope) {
      res.status(404).json({ error: "Project not found" });
      return;
    }
    const directory = scope.directory?.trim();
    if (!directory) {
      res.status(400).json({ error: "Project directory not configured" });
      return;
    }

    const connectionId =
      parseConnectionId(req.query.connectionId) ?? scope.connectionId ?? null;
    const refresh = req.query.refresh === "true" || req.query.refresh === "1";
    const key = `${connectionId ?? "local"}:${directory}`;
    const now = Date.now();
    const cached = cache.get(key);
    if (!refresh && cached && cached.expiresAt > now) {
      res.json(cached.result);
      return;
    }

    const result = await computeDiagnostics(directory, connectionId);
    if (cache.size >= 64) cache.clear();
    cache.set(key, { result, expiresAt: Date.now() + CACHE_TTL_MS });
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Diagnostics failed";
    if (message === "Project not found") {
      res.status(404).json({ error: message });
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
    if (
      message === "Project directory not found" ||
      (error as NodeJS.ErrnoException)?.code === "ENOENT"
    ) {
      res.status(400).json({ error: "Project directory not found" });
      return;
    }
    if (message.includes("Windows SSH")) {
      res.status(400).json({ error: message });
      return;
    }
    logger.error("[Diagnostics] failed", { error: message });
    res.status(500).json({ error: message });
  }
});

export default router;
