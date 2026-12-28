// Self-check for sidebar project/session grouping. Run: npx tsx src/lib/sidebarProjects.check.ts
import assert from "node:assert/strict";
import {
  orderProjectsForSidebar,
  pickProjectSessions,
} from "./sidebarProjects.ts";

const projects = [
  { id: "old", createdAt: "2026-01-01T00:00:00.000Z", lastAccessedAt: "2026-01-01T00:00:00.000Z" },
  { id: "recent", createdAt: "2026-01-02T00:00:00.000Z", lastAccessedAt: "2026-03-01T00:00:00.000Z" },
  { id: "active", createdAt: "2026-01-03T00:00:00.000Z", lastAccessedAt: "2026-02-01T00:00:00.000Z" },
];

assert.deepEqual(
  orderProjectsForSidebar(projects, "active").map((p) => p.id),
  ["active", "recent", "old"],
  "active project must be pinned first, rest by last access desc",
);

assert.deepEqual(
  orderProjectsForSidebar(projects, null).map((p) => p.id),
  ["recent", "active", "old"],
  "without active project, order by last access desc",
);

assert.deepEqual(
  projects.map((p) => p.id),
  ["old", "recent", "active"],
  "input projects must not be mutated",
);

const threads = [
  { id: "old-run", updatedAt: "2026-03-01T00:00:00.000Z", running: true },
  { id: "latest-idle", updatedAt: "2026-03-04T00:00:00.000Z", running: false },
  { id: "new-run", updatedAt: "2026-03-03T00:00:00.000Z", running: true },
];

assert.deepEqual(
  pickProjectSessions(threads, (t) => t.running).map((t) => t.id),
  ["new-run", "old-run"],
  "running sessions must all show, newest first",
);

assert.deepEqual(
  pickProjectSessions(threads, () => false).map((t) => t.id),
  ["latest-idle"],
  "with no running sessions, show only the latest session",
);

assert.deepEqual(pickProjectSessions([], () => true), [], "empty list");
assert.deepEqual(pickProjectSessions(undefined, () => true), [], "undefined list");

assert.deepEqual(
  pickProjectSessions([{ id: "bad-time", updatedAt: "not-a-date" }], () => false),
  [{ id: "bad-time", updatedAt: "not-a-date" }],
  "invalid timestamps still show the session",
);

console.log("sidebarProjects.check: ok");
