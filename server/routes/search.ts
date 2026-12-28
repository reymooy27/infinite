import { Router, type Request, type Response } from "express";
import { prisma } from "../lib/prisma.js";
import { decrypt } from "../lib/crypto.js";
import { resolveScope } from "../lib/scope.js";
import { detectRemoteOs, runRemote } from "../lib/remote.js";
import type { SSHConnection } from "../lib/ssh.js";
import {
  buildRemoteSearchCommand,
  parseRemoteSearchOutput,
  searchContentLocal,
  type ContentSearchResult,
} from "../lib/content-search.js";

const LOCAL_USER_ID = "local-user";
const MIN_QUERY_LENGTH = 2;
const MAX_QUERY_LENGTH = 500;
const router = Router();

function queryString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function parseConnectionId(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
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

function emptyResult(engine: ContentSearchResult["engine"] = "none"): ContentSearchResult {
  return { files: [], totalMatches: 0, truncated: false, engine };
}

// GET /api/projects/:id/search/content?q=...&regex=true&caseSensitive=true&connectionId=...
router.get("/:id/search/content", async (req: Request<{ id: string }>, res: Response) => {
  try {
    const rawQuery = queryString(req.query.q).trim();
    const regex = req.query.regex === "true";
    const caseSensitive = req.query.caseSensitive === "true";

    if (rawQuery.length > MAX_QUERY_LENGTH) {
      res.status(400).json({ error: "Search query is too long" });
      return;
    }
    if (regex) {
      try {
        new RegExp(rawQuery, caseSensitive ? "" : "i");
      } catch {
        res.status(400).json({ error: "Invalid regular expression" });
        return;
      }
    }
    if (rawQuery.length < MIN_QUERY_LENGTH) {
      res.json({ query: rawQuery, ...emptyResult() });
      return;
    }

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
      parseConnectionId(queryString(req.query.connectionId)) ?? scope.connectionId;
    let result: ContentSearchResult;

    if (connectionId) {
      const connection = await loadConnection(connectionId);
      const remoteOs = await detectRemoteOs(connection);
      if (remoteOs === "windows") {
        res.status(400).json({
          error: "Content search is not supported on Windows SSH hosts yet",
        });
        return;
      }
      const command = buildRemoteSearchCommand({
        directory,
        query: rawQuery,
        regex,
        caseSensitive,
      });
      const remote = await runRemote(connection, { posix: command }, { timeoutMs: 30000 });
      if (!remote.stdout.trim() && remote.code !== 0 && remote.code !== 1) {
        res.status(500).json({
          error: remote.stderr.trim() || "Remote content search failed",
        });
        return;
      }
      result = parseRemoteSearchOutput(remote.stdout, rawQuery, { regex, caseSensitive });
    } else {
      result = await searchContentLocal(directory, rawQuery, { regex, caseSensitive });
    }

    res.json({ query: rawQuery, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Content search failed";
    if (message === "Project not found") {
      res.status(404).json({ error: message });
      return;
    }
    if (message === "Connection not found") {
      res.status(404).json({ error: message });
      return;
    }
    res.status(500).json({ error: message });
  }
});

export default router;
