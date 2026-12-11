import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { logger } from "../lib/logger.js";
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
const LOCAL_USER_ID = "local-user";
const router = Router();

function truthy(value: unknown): boolean {
  return value === "1" || value === "true" || value === "yes";
}

async function resolveProjectDirectory(projectId: string): Promise<string | null> {
  const project = await prisma.project.findFirst({
    where: { id: projectId, userId: LOCAL_USER_ID },
    select: { directory: true },
  });
  return project?.directory || null;
}

router.get("/:projectId/history/sessions", async (req, res) => {
  try {
    const directory = await resolveProjectDirectory(String(req.params.projectId));
    if (!directory) {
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
    res.json({ sessions, q, limit: Math.min(opts.limit ?? DEFAULT_LIMIT, MAX_LIMIT) });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to read history";
    logger.error("[OpenCodeHistory] sessions error", { error: message });
    res.status(500).json({ error: message });
  }
});

router.get("/:projectId/history/sessions/:sid", async (req, res) => {
  try {
    res.json(loadTranscript(String(req.params.sid)));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to read transcript";
    logger.error("[OpenCodeHistory] transcript error", { error: message });
    res.status(500).json({ error: message });
  }
});

export default router;
