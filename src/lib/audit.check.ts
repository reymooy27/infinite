import assert from "node:assert/strict";
import {
  AUDIT_CATEGORY_OPTIONS,
  AUDIT_METHODS,
  AUDIT_STATUS_OPTIONS,
  DEFAULT_AUDIT_FILTERS,
  DEFAULT_AUDIT_ROLES,
  auditStatusTone,
  buildAuditQuery,
  canClearAudit,
  categoryLabel,
  exportAuditJson,
  formatAuditDuration,
  formatAuditTime,
  roleDescription,
  type AuditEntry,
} from "./audit.js";

assert.equal(DEFAULT_AUDIT_FILTERS.method, "ALL");
assert.equal(DEFAULT_AUDIT_ROLES.length, 3);
assert.equal(DEFAULT_AUDIT_ROLES.find((r) => r.id === "viewer")?.capabilities.length, 1);
assert.ok(AUDIT_METHODS.includes("PATCH"));
assert.ok(AUDIT_STATUS_OPTIONS.some((option) => option.value === "5xx"));
assert.ok(AUDIT_CATEGORY_OPTIONS.includes("agent"));

// Query building omits defaults and encodes search.
assert.equal(buildAuditQuery(DEFAULT_AUDIT_FILTERS), "limit=250");
assert.equal(
  buildAuditQuery({ method: "post", status: "4xx", category: "agent", search: " run thread " }),
  "method=POST&status=4xx&category=agent&search=run+thread&limit=250",
);
assert.equal(buildAuditQuery(DEFAULT_AUDIT_FILTERS, 0), "");
assert.equal(buildAuditQuery(DEFAULT_AUDIT_FILTERS, 10.9), "limit=10");

// Role helpers.
assert.ok(roleDescription("admin").includes("audit"));
assert.ok(roleDescription("editor").includes("Cannot") || roleDescription("editor").includes("cannot"));
assert.ok(roleDescription("viewer").includes("Read-only"));
assert.equal(canClearAudit("admin"), true);
assert.equal(canClearAudit("editor"), false);
assert.equal(canClearAudit("viewer"), false);

// Status helpers.
assert.equal(auditStatusTone(0), "neutral");
assert.equal(auditStatusTone(204), "ok");
assert.equal(auditStatusTone(302), "ok");
assert.equal(auditStatusTone(403), "warn");
assert.equal(auditStatusTone(500), "error");

// Duration formatting.
assert.equal(formatAuditDuration(0), "0ms");
assert.equal(formatAuditDuration(Number.NaN), "0ms");
assert.equal(formatAuditDuration(12.6), "13ms");
assert.equal(formatAuditDuration(1500), "1.5s");
assert.equal(formatAuditDuration(90_000), "1.5m");

// Time formatting.
const now = Date.parse("2026-01-02T12:00:00.000Z");
assert.equal(formatAuditTime("not-a-date", now), "—");
assert.equal(formatAuditTime("2026-01-02T11:59:30.000Z", now), "just now");
assert.equal(formatAuditTime("2026-01-02T11:45:00.000Z", now), "15m ago");
assert.equal(formatAuditTime("2026-01-02T08:00:00.000Z", now), "4h ago");
assert.equal(formatAuditTime("2025-12-20T08:00:00.000Z", now), "2025-12-20");

// Export.
const entries: AuditEntry[] = [
  {
    id: "e1",
    timestamp: "2026-01-02T11:59:00.000Z",
    method: "POST",
    path: "/api/threads/t1/run",
    status: 200,
    durationMs: 12,
    actor: "editor",
    category: "agent",
    action: "Run agent thread",
    ok: true,
  },
];
const exported = JSON.parse(exportAuditJson(entries, now));
assert.equal(exported.exportedAt, "2026-01-02T12:00:00.000Z");
assert.equal(exported.count, 1);
assert.equal(exported.entries[0].action, "Run agent thread");
assert.equal(categoryLabel("agent"), "Agent");
assert.equal(categoryLabel(""), "other");

console.log("audit.check: ok");
