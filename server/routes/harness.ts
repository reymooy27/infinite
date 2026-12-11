import { Router } from "express";
import opencodeRouter from "./opencode.js";
import opencodeHistoryRouter from "./opencode-history.js";
import claudeRouter from "./claude.js";

const harnessRouters: Record<string, Router[]> = {
  opencode: [opencodeHistoryRouter, opencodeRouter],
  claude: [claudeRouter],
};

const router = Router();

for (const [harnessId, subRouters] of Object.entries(harnessRouters)) {
  for (const sub of subRouters) router.use(`/${harnessId}`, sub);
}

const known = new Set(Object.keys(harnessRouters));
router.use("/:harnessId", (req, res) => {
  if (known.has(String(req.params.harnessId))) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.status(404).json({ error: `unknown harness: ${String(req.params.harnessId)}` });
});

export default router;
