import { Router } from "express";
import { prisma } from "../lib/prisma.js";

const LOCAL_USER_ID = "local-user";
const router = Router();

// GET /api/prefs — all preferences for the user as { [key]: value }
router.get("/", async (_req, res) => {
  try {
    const rows = await prisma.userPreference.findMany({
      where: { userId: LOCAL_USER_ID },
      select: { key: true, value: true },
    });
    res.json(Object.fromEntries(rows.map((r) => [r.key, r.value])));
  } catch {
    res.status(500).json({ error: "Failed to fetch preferences" });
  }
});

// PUT /api/prefs/:key — upsert one preference value
router.put("/:key", async (req, res) => {
  try {
    const key = req.params.key;
    if (!key) {
      res.status(400).json({ error: "key is required" });
      return;
    }
    if (!req.body || typeof req.body !== "object" || !("value" in req.body)) {
      res.status(400).json({ error: "value is required" });
      return;
    }
    await prisma.userPreference.upsert({
      where: { key },
      create: { key, value: req.body.value, userId: LOCAL_USER_ID },
      update: { value: req.body.value },
    });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: "Failed to save preference" });
  }
});

export default router;
