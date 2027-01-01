import { Router } from "express";
import { logger } from "../lib/logger.js";
import { archivedProviderSessions, findOpenCodeThread, mergeOpenCodeMessages, type ThreadMessageDto } from "../lib/thread-store.js";
import { resolveScope } from "../lib/scope.js";
import {
  listSessions,
  searchSessions,
  loadTranscript,
  DEFAULT_LIMIT,
  MAX_LIMIT,
  type HistoryListOptions,
} from "../lib/opencodeDb.js";

// ponytail: part LIKE search scoped to the project's sessions, no FTS.
// Upgrade path: an own FTS index over ingested text if latency bites.
const router = Router();

function truthy(value: unknown): boolean {
  return value === "1" || value === "true" || value === "yes";
}

router.get("/:projectId/history/sessions", async (req, res) => {
  try {
    const scope = await resolveScope(String(req.params.projectId));
    const directory = scope?.directory;
    if (!scope || !directory) {
      res.status(400).json({ error: "Project not found or has no directory" });
      return;
    }
    const opts: HistoryListOptions = {
      limit: Number(req.query.limit) || DEFAULT_LIMIT,
      includeArchived: truthy(req.query.includeArchived),
      excludeSubagents: truthy(req.query.excludeSubagents),
    };
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const sessions =
      q.length >= 2 ? searchSessions(directory, q, opts) : listSessions(directory, opts);
    const archived = await archivedProviderSessions(scope.projectId, "opencode");
    res.json({ sessions: sessions.filter((session) => !archived.has(session.id)), q, limit: Math.min(opts.limit ?? DEFAULT_LIMIT, MAX_LIMIT) });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to read history";
    logger.error("[OpenCodeHistory] sessions error", { error: message });
    res.status(500).json({ error: message });
  }
});

router.get("/:projectId/history/sessions/:sid", async (req, res) => {
  try {
    const sessionId = String(req.params.sid);
    const messages = loadTranscript(sessionId);
    const thread = await findOpenCodeThread(String(req.params.projectId), sessionId);
    res.json(thread ? await mergeOpenCodeMessages(thread.id, messages as ThreadMessageDto[]) : messages);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to read transcript";
    logger.error("[OpenCodeHistory] transcript error", { error: message });
    res.status(500).json({ error: message });
  }
});

export default router;
