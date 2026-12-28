import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import {
  ROLES,
  ROLE_CAPABILITIES,
  ROLE_LABELS,
  getCurrentRole,
  isRole,
  setCurrentRole,
} from "../lib/access-control.js";
import { clearAuditEntries, listAuditEntries } from "../lib/audit-log.js";

const LOCAL_USER_ID = "local-user";
export const ACCESS_ROLE_PREF_KEY = "access-role";

const router = Router();

function roleCatalog() {
  return ROLES.map((id) => ({
    id,
    label: ROLE_LABELS[id],
    capabilities: [...ROLE_CAPABILITIES[id]],
  }));
}

// GET /api/audit/access — current local role and available roles.
router.get("/access", (_req, res) => {
  res.json({ role: getCurrentRole(), roles: roleCatalog() });
});

// PUT /api/audit/access — switch the local workspace role.
// Enforcement for this endpoint is intentionally relaxed so a local user
// cannot lock themselves out of admin.
router.put("/access", async (req, res) => {
  try {
    const role = (req.body as { role?: unknown } | undefined)?.role;
    if (!isRole(role)) {
      res.status(400).json({ error: "A valid role is required" });
      return;
    }
    await prisma.userPreference.upsert({
      where: { key: ACCESS_ROLE_PREF_KEY },
      create: {
        key: ACCESS_ROLE_PREF_KEY,
        value: role,
        userId: LOCAL_USER_ID,
      },
      update: { value: role },
    });
    setCurrentRole(role);
    res.json({ ok: true, role, roles: roleCatalog() });
  } catch {
    res.status(500).json({ error: "Failed to update role" });
  }
});

// GET /api/audit — filtered audit log plus summary.
router.get("/", async (req, res) => {
  try {
    const query = req.query as Record<string, string | undefined>;
    const limitRaw = Number(query.limit);
    const result = await listAuditEntries({
      method: query.method,
      status: query.status,
      category: query.category,
      search: query.search,
      limit:
        Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : undefined,
    });
    res.json({
      ...result,
      role: getCurrentRole(),
      roles: roleCatalog(),
    });
  } catch {
    res.status(500).json({ error: "Failed to load audit log" });
  }
});

// DELETE /api/audit — clear the audit log (admin only via middleware).
router.delete("/", async (_req, res) => {
  try {
    await clearAuditEntries();
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: "Failed to clear audit log" });
  }
});

export async function loadPersistedAccessRole(): Promise<void> {
  try {
    const row = await prisma.userPreference.findUnique({
      where: { key: ACCESS_ROLE_PREF_KEY },
    });
    if (row && isRole(row.value)) {
      setCurrentRole(row.value);
    }
  } catch {
    // fall back to admin when preferences are unavailable at boot
  }
}

export default router;
