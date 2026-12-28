// Self-check for project list ordering. Run: npx tsx src/lib/projectSort.check.ts
import assert from "node:assert/strict";
import { sortProjectsByLastAccess } from "./projectSort.ts";

const projects = [
  { id: "old", createdAt: "2026-01-01T00:00:00.000Z", lastAccessedAt: "2026-01-01T00:00:00.000Z" },
  { id: "recent", createdAt: "2026-01-02T00:00:00.000Z", lastAccessedAt: "2026-03-01T00:00:00.000Z" },
  { id: "middle", createdAt: "2026-01-03T00:00:00.000Z", lastAccessedAt: "2026-02-01T00:00:00.000Z" },
];

assert.deepEqual(
  sortProjectsByLastAccess(projects).map((p) => p.id),
  ["recent", "middle", "old"],
  "projects must be ordered by lastAccessedAt desc",
);

assert.deepEqual(
  sortProjectsByLastAccess([
    { id: "b", createdAt: "2026-01-02T00:00:00.000Z", lastAccessedAt: "2026-02-01T00:00:00.000Z" },
    { id: "a", createdAt: "2026-01-01T00:00:00.000Z", lastAccessedAt: "2026-02-01T00:00:00.000Z" },
  ]).map((p) => p.id),
  ["a", "b"],
  "ties must fall back to createdAt asc",
);

assert.deepEqual(
  sortProjectsByLastAccess([
    { id: "no-access", createdAt: "2026-01-05T00:00:00.000Z" },
    { id: "has-access", createdAt: "2026-01-01T00:00:00.000Z", lastAccessedAt: "2026-01-02T00:00:00.000Z" },
  ]).map((p) => p.id),
  ["has-access", "no-access"],
  "projects without lastAccessedAt must sort last",
);

assert.deepEqual(
  projects.map((p) => p.id),
  ["old", "recent", "middle"],
  "input array must not be mutated",
);

console.log("projectSort.check: ok");
