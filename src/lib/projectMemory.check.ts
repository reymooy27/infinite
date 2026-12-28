import assert from "node:assert/strict";
import {
  allMemoryTags,
  buildMemoryContext,
  createMemoryEntry,
  deleteMemoryEntry,
  memoryId,
  normalizeMemoryEntries,
  parseTagInput,
  searchMemoryEntries,
  summarizeMemory,
  togglePinnedMemory,
  updateMemoryEntry,
  type MemoryEntry,
} from "./projectMemory.js";

// Tag parsing.
assert.deepEqual(parseTagInput("api, auth, #api , tests\nfrontend"), [
  "api",
  "auth",
  "tests",
  "frontend",
]);
assert.deepEqual(parseTagInput(["Alpha", "alpha", " #beta "]), ["Alpha", "beta"]);
assert.deepEqual(parseTagInput(" , # , "), []);
assert.deepEqual(parseTagInput(undefined), []);

// Id generation is deterministic with injected random.
assert.equal(memoryId(1000, () => 0), "mem-rs-0");

// Creation and validation.
assert.equal(createMemoryEntry({ title: " ", content: " " }, 1000, "x"), null);
const created = createMemoryEntry(
  {
    title: "Auth flow",
    content: "Tokens live in cookies.",
    tags: "api, auth",
    pinned: true,
  },
  1000,
  "m1",
);
assert.deepEqual(created, {
  id: "m1",
  title: "Auth flow",
  content: "Tokens live in cookies.",
  tags: ["api", "auth"],
  pinned: true,
  createdAt: 1000,
  updatedAt: 1000,
});
const untitled = createMemoryEntry(
  { title: "", content: "First line\nSecond line" },
  2000,
  "m2",
);
assert.equal(untitled?.title, "First line");

// Normalize filters invalid entries, dedupes ids, fills fallbacks and sorts pinned first.
const normalized = normalizeMemoryEntries(
  [
    null,
    { id: "dup", title: "A", content: "x", createdAt: 10, updatedAt: 20 },
    { id: "dup", title: "Duplicate", content: "y" },
    { id: "", title: "No id", content: "z" },
    { id: "empty", title: " ", content: " " },
    { id: "b", title: "B", content: "y", pinned: true, tags: "x" },
    { id: "c", content: "C line", createdAt: "bad", updatedAt: 5 },
  ],
  999,
);
assert.deepEqual(normalized.map((entry) => entry.id), ["b", "dup", "c"]);
assert.equal(normalized[0].pinned, true);
assert.deepEqual(normalized[1].tags, []);
assert.equal(normalized[2].title, "C line");
assert.equal(normalized[2].createdAt, 999);
assert.equal(normalized[2].updatedAt, 5);

// Update, pin, delete.
let entries: MemoryEntry[] = created ? [created] : [];
const other = createMemoryEntry(
  { title: "Build", content: "Use npm run build.", tags: ["build"] },
  1500,
  "m3",
);
entries = [...entries, other as MemoryEntry];
entries = updateMemoryEntry(
  entries,
  "m1",
  { title: "", content: "New first line\nMore", tags: "auth, security", pinned: false },
  3000,
);
assert.equal(entries.length, 2);
const updated = entries.find((entry) => entry.id === "m1");
assert.equal(updated?.title, "New first line");
assert.equal(updated?.content, "New first line\nMore");
assert.deepEqual(updated?.tags, ["auth", "security"]);
assert.equal(updated?.pinned, false);
assert.equal(updated?.updatedAt, 3000);
assert.equal(entries[0].id, "m1"); // newest updated first
const missingUpdate = updateMemoryEntry(entries, "nope", { title: "x" }, 4000);
assert.equal(missingUpdate, entries);

entries = togglePinnedMemory(entries, "m3", 5000);
assert.equal(entries[0].id, "m3");
assert.equal(entries[0].pinned, true);
assert.equal(togglePinnedMemory(entries, "nope", 5000), entries);

// Search: token AND across title/content/tags, pinned boost, relevance.
const searchable = normalizeMemoryEntries([
  { id: "1", title: "API auth", content: "JWT in cookie", tags: ["security"], createdAt: 1, updatedAt: 10 },
  { id: "2", title: "Build commands", content: "npm test and build", tags: ["api"], createdAt: 1, updatedAt: 20 },
  { id: "3", title: "Auth API notes", content: "refresh tokens", tags: ["auth"], pinned: true, createdAt: 1, updatedAt: 5 },
  { id: "4", title: "Mobile swipe", content: "gesture handling", tags: ["frontend"], createdAt: 1, updatedAt: 30 },
]);
assert.deepEqual(searchMemoryEntries(searchable, "").map((e) => e.id), [
  "3",
  "4",
  "2",
  "1",
]);
assert.deepEqual(searchMemoryEntries(searchable, "api").map((e) => e.id), [
  "3",
  "1",
  "2",
]);
assert.deepEqual(searchMemoryEntries(searchable, "api cookie").map((e) => e.id), ["1"]);
assert.deepEqual(searchMemoryEntries(searchable, "API auth").map((e) => e.id), [
  "3",
  "1",
]);
assert.deepEqual(searchMemoryEntries(searchable, "frontend"), ["4"].map((id) => searchable.find((e) => e.id === id)));
assert.deepEqual(searchMemoryEntries(searchable, "zzz"), []);

// Context export.
assert.equal(buildMemoryContext([]), "");
assert.equal(buildMemoryContext(searchable, { pinnedOnly: true }), buildMemoryContext([searchable[0]]));
const context = buildMemoryContext(searchable);
assert.ok(context.startsWith("## Project memory\n\n### Auth API notes (pinned)\nTags: auth\n\nrefresh tokens"));
assert.ok(context.includes("### Mobile swipe"));
assert.ok(context.indexOf("Auth API notes") < context.indexOf("Mobile swipe"));

// Summary.
assert.deepEqual(summarizeMemory(searchable), {
  total: 4,
  pinned: 1,
  tags: ["api", "auth", "frontend", "security"],
});
assert.deepEqual(allMemoryTags(searchable), [
  "api",
  "auth",
  "frontend",
  "security",
]);

// Delete no-op vs remove.
assert.equal(deleteMemoryEntry(entries, "nope"), entries);
assert.deepEqual(deleteMemoryEntry(entries, "m1").map((entry) => entry.id), ["m3"]);

console.log("projectMemory.check: ok");
