import assert from "node:assert/strict";
import {
  auditActionLabel,
  classifyAuditCategory,
  createAuditEntry,
  filterAuditEntries,
  normalizeAuditEntries,
  sanitizeAuditPath,
  summarizeAuditEntries,
  type AuditEntry,
} from "./audit-log.js";

assert.equal(sanitizeAuditPath("/api/files/read?path=secret"), "/api/files/read");
assert.equal(sanitizeAuditPath("/api/threads/t1/permission/req123?x=1"), "/api/threads/t1/permission/…");
assert.equal(sanitizeAuditPath(`/api/${"a".repeat(400)}`).length <= 300, true);
assert.equal(sanitizeAuditPath(""), "/");

assert.equal(classifyAuditCategory("PUT", "/api/projects/p1/files/write"), "files");
assert.equal(classifyAuditCategory("POST", "/api/projects/p1/tasks"), "tasks");
assert.equal(classifyAuditCategory("POST", "/api/projects/p1/threads"), "agent");
assert.equal(classifyAuditCategory("POST", "/api/threads/t1/run"), "agent");
assert.equal(classifyAuditCategory("POST", "/api/connections"), "connections");
assert.equal(classifyAuditCategory("POST", "/api/docker/1/start"), "docker");
assert.equal(classifyAuditCategory("PUT", "/api/prefs/x"), "settings");
assert.equal(classifyAuditCategory("DELETE", "/api/audit"), "access");
assert.equal(classifyAuditCategory("PATCH", "/api/projects/p1"), "projects");
assert.equal(classifyAuditCategory("POST", "/api/voice/transcribe"), "system");
assert.equal(classifyAuditCategory("POST", "/api/unknown"), "other");

assert.equal(auditActionLabel("PUT", "/api/projects/p1/files/write"), "Write file");
assert.equal(auditActionLabel("POST", "/api/projects/p1/files/create"), "Create file or folder");
assert.equal(auditActionLabel("POST", "/api/projects/p1/files/rename"), "Rename file or folder");
assert.equal(auditActionLabel("DELETE", "/api/projects/p1/files?path=x"), "Delete file or folder");
assert.equal(auditActionLabel("POST", "/api/threads/t1/run"), "Run agent thread");
assert.equal(auditActionLabel("POST", "/api/threads/t1/interrupt"), "Interrupt agent run");
assert.equal(auditActionLabel("POST", "/api/threads/t1/permission/p1"), "Reply to permission");
assert.equal(auditActionLabel("POST", "/api/threads/t1/question/q1"), "Answer agent question");
assert.equal(auditActionLabel("POST", "/api/threads/t1/compact"), "Compact agent thread");
assert.equal(auditActionLabel("POST", "/api/threads/t1/checkpoints"), "Create checkpoint");
assert.equal(auditActionLabel("POST", "/api/threads/t1/checkpoints/c1/restore"), "Restore checkpoint");
assert.equal(auditActionLabel("POST", "/api/projects/p1/threads"), "Create agent thread");
assert.equal(auditActionLabel("PATCH", "/api/threads/t1"), "Update agent thread");
assert.equal(auditActionLabel("POST", "/api/harness/opencode/p1/start"), "Agent harness control");
assert.equal(auditActionLabel("POST", "/api/opencode/p1/stop"), "OpenCode control");
assert.equal(auditActionLabel("POST", "/api/projects/p1/tasks/t1/pr"), "Open task pull request");
assert.equal(auditActionLabel("PUT", "/api/audit/access"), "Change workspace role");
assert.equal(auditActionLabel("DELETE", "/api/audit"), "Audit log");
assert.equal(auditActionLabel("POST", "/api/whatever"), "POST /api/whatever");

const entry = createAuditEntry(
  {
    method: "put",
    path: "/api/projects/p1/files/write?path=a.ts",
    status: 200,
    durationMs: 12.6,
    actor: "editor",
  },
  1000,
  "e1",
);
assert.deepEqual(entry, {
  id: "e1",
  timestamp: new Date(1000).toISOString(),
  method: "PUT",
  path: "/api/projects/p1/files/write",
  status: 200,
  durationMs: 13,
  actor: "editor",
  category: "files",
  action: "Write file",
  ok: true,
});
const failed = createAuditEntry(
  { method: "DELETE", path: "/api/audit", status: 403, durationMs: -5 },
  2000,
  "e2",
);
assert.equal(failed.ok, false);
assert.equal(failed.actor, "local-user");
assert.equal(failed.durationMs, 0);

const entries: AuditEntry[] = [
  createAuditEntry({ method: "GET", path: "/api/projects", status: 200, durationMs: 1 }, 3000, "1"),
  failed,
  createAuditEntry({ method: "POST", path: "/api/threads/t1/run", status: 500, durationMs: 500, actor: "admin" }, 4000, "3"),
  createAuditEntry({ method: "PUT", path: "/api/projects/p1/files/write", status: 200, durationMs: 5, actor: "admin" }, 5000, "4"),
];
assert.equal(filterAuditEntries(entries).length, 4);
assert.deepEqual(filterAuditEntries(entries, { method: "put" }).map((e) => e.id), ["4"]);
assert.deepEqual(filterAuditEntries(entries, { status: "4xx" }).map((e) => e.id), ["e2"]);
assert.deepEqual(filterAuditEntries(entries, { status: "5xx" }).map((e) => e.id), ["3"]);
assert.deepEqual(filterAuditEntries(entries, { status: "200" }).map((e) => e.id), ["1", "4"]);
assert.deepEqual(filterAuditEntries(entries, { category: "agent" }).map((e) => e.id), ["3"]);
assert.deepEqual(filterAuditEntries(entries, { search: "write file" }).map((e) => e.id), ["4"]);
assert.deepEqual(filterAuditEntries(entries, { search: "audit log" }).map((e) => e.id), ["e2"]);
assert.deepEqual(filterAuditEntries(entries, { search: "admin", limit: 1 }).map((e) => e.id), ["3"]);
assert.deepEqual(filterAuditEntries(entries, { method: "ALL", status: "all", category: "all" }).length, 4);

const summary = summarizeAuditEntries(entries);
assert.equal(summary.total, 4);
assert.equal(summary.ok, 2);
assert.equal(summary.errors, 2);
assert.equal(summary.denied, 1);
assert.equal(summary.byCategory.files, 1);
assert.equal(summary.byCategory.agent, 1);

const normalized = normalizeAuditEntries([
  null,
  { id: "x" },
  {
    id: "n1",
    timestamp: "2026-01-01T00:00:00.000Z",
    method: "post",
    path: "/api/threads/t1/run?x=1",
    status: 500,
  },
  {
    id: "n2",
    timestamp: "2026-01-01T00:00:01.000Z",
    method: "docker",
    path: "/api/docker/1/start",
    status: 200,
    durationMs: 20,
    actor: "editor",
    category: "custom",
    action: "Custom action",
    ok: true,
  },
]);
assert.equal(normalized.length, 2);
assert.equal(normalized[0].path, "/api/threads/t1/run");
assert.equal(normalized[0].category, "agent");
assert.equal(normalized[0].action, "Run agent thread");
assert.equal(normalized[0].ok, false);
assert.equal(normalized[1].category, "custom");
assert.equal(normalized[1].action, "Custom action");

console.log("audit-log.check: ok");
