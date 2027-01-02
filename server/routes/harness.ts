import { Router } from "express";
import { HARNESS_IDS, getHarness, type HarnessId } from "../lib/harness-registry.js";
import opencodeRouter from "./opencode.js";
import opencodeHistoryRouter from "./opencode-history.js";
import claudeRouter from "./claude.js";
import codexRouter from "./codex.js";
import { discoverCliModels, hasCliModelCatalog } from "../lib/harness/models.js";
import { resolveScope } from "../lib/scope.js";

// Thread harnesses beyond claude/codex run through /api/threads/*, so they need
// no harness-scoped router here.
const harnessRouters: Partial<Record<HarnessId, Router[]>> = {
  opencode: [opencodeHistoryRouter, opencodeRouter],
  claude: [claudeRouter],
  codex: [codexRouter],
};

const router = Router();

router.get("/:harnessId/:scopeId/models", async (req, res, next) => {
  const { harnessId, scopeId } = req.params;
  if (!hasCliModelCatalog(harnessId)) return next();
  const scope = await resolveScope(scopeId);
  if (!scope?.directory) {
    res.status(404).json({ error: "Project or task has no working directory" });
    return;
  }
  try {
    res.json(await discoverCliModels(harnessId, scope.directory));
  } catch {
    res.status(502).json({ error: "Live model list is unavailable. Showing fallback choices." });
  }
});

for (const harnessId of HARNESS_IDS) {
  for (const sub of harnessRouters[harnessId] ?? []) router.use(`/${harnessId}`, sub);
}

router.get("/", (_req, res) => {
  res.json({ harnesses: HARNESS_IDS });
});

router.use("/:harnessId", (req, res) => {
  const harnessId = String(req.params.harnessId);
  if (getHarness(harnessId)) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.status(404).json({ error: `unknown harness: ${harnessId}` });
});

export default router;
