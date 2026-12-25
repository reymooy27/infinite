import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { prisma } from "./prisma.js";
import {
  appendThreadEvent,
  createThread,
  deleteThread,
  getThread,
  listThreads,
  loadThreadMessages,
  normalizeSessionTitle,
  partsFromHarness,
  renameThread,
  setProviderSession,
  updateThread,
} from "./thread-store.js";

const project = await prisma.project.create({
  data: { name: `check-${Date.now()}`, canvasData: { windows: [] } },
});
const projectId = project.id;

const thread = await createThread({
  scopeId: projectId,
  harnessId: "claude",
  title: "check thread",
  modelLabel: "sonnet",
});
assert.equal(thread.harnessId, "claude");
assert.equal(thread.status, "idle");
assert.equal(thread.title, "check thread");

await appendThreadEvent(thread.id, "user", [{ id: "u1", type: "text", text: "hello" }]);
await appendThreadEvent(thread.id, "assistant", [
  { id: "a1", type: "text", text: "hi there" },
  { id: "a2", type: "tool", tool: "run", state: { status: "completed" } },
]);

const messages = await loadThreadMessages(thread);
assert.equal(messages.length, 2);
assert.equal(messages[0].info.role, "user");
assert.equal((messages[0].parts[0] as { text: string }).text, "hello");
assert.equal(messages[1].parts.length, 2);

const raceThread = await createThread({ scopeId: projectId, harnessId: "claude", title: "race" });
const results = await Promise.allSettled(
  Array.from({ length: 8 }, (_, i) =>
    appendThreadEvent(raceThread.id, "user", [{ id: `r${i}`, type: "text", text: `m${i}` }]),
  ),
);
assert.equal(results.filter((r) => r.status === "fulfilled").length, 8, "all appends succeed");
const raceMessages = await loadThreadMessages(raceThread);
assert.equal(raceMessages.length, 8, "all 8 rows stored");
assert.equal(new Set(raceMessages.map((m) => m.info.id)).size, 8, "distinct ids");

const bigThread = await createThread({ scopeId: projectId, harnessId: "claude", title: "big" });
await Promise.all(
  Array.from({ length: 2100 }, (_, i) =>
    appendThreadEvent(bigThread.id, "user", [{ id: `b${i}`, type: "text", text: `m${i}` }]),
  ),
);
const bigMessages = await loadThreadMessages(bigThread);
assert.equal(bigMessages.length, 2100, "no silent truncation");

await deleteThread(raceThread.id);
await deleteThread(bigThread.id);

await updateThread(thread.id, { title: "renamed", status: "running" });
const updated = await getThread(thread.id);
assert.equal(updated?.title, "renamed");
assert.equal(updated?.status, "running");

assert.equal(normalizeSessionTitle("  hello\n\tworld  "), "hello world");
assert.equal(normalizeSessionTitle("   "), null);
assert.equal(normalizeSessionTitle(123), null);
assert.equal(Array.from(normalizeSessionTitle("x".repeat(300)) ?? "").length, 120);

const claudeRename = await renameThread(
  { ...thread, title: "before claude" },
  "  after\n claude  ",
);
assert.equal(claudeRename.title, "after claude");
assert.equal((await getThread(thread.id))?.title, "after claude");

const codexThread = await createThread({ scopeId: projectId, harnessId: "codex", title: "before codex" });
const codexRenamed = await renameThread(codexThread, "after codex");
assert.equal(codexRenamed.title, "after codex");
assert.equal((await getThread(codexThread.id))?.title, "after codex");
await assert.rejects(() => renameThread(codexThread, "   "), /Title cannot be empty/);
await deleteThread(codexThread.id);

const proxyDraft = await createThread({ scopeId: projectId, harnessId: "opencode", title: "before proxy" });
const proxyRenamed = await renameThread(proxyDraft, "after proxy");
assert.equal(proxyRenamed.title, "after proxy");
assert.equal((await getThread(proxyDraft.id))?.title, "after proxy");
await deleteThread(proxyDraft.id);

await setProviderSession(thread.id, "provider-session-1", "opus");
const withSession = await getThread(thread.id);
assert.equal(withSession?.providerSessionId, "provider-session-1");
assert.equal(withSession?.modelLabel, "opus");

const listed = await listThreads(projectId);
assert.ok(listed.some((t) => t.id === thread.id));

const parts = partsFromHarness(
  [
    { kind: "text", text: "x" },
    { kind: "tool", name: "bash", input: { cmd: "ls" }, output: { ok: true } },
  ],
  "p",
);
assert.equal((parts[0] as { type: string }).type, "text");
assert.equal((parts[1] as { type: string }).type, "tool");
assert.equal((parts[1] as { state: { output: string } }).state.output, '{"ok":true}');

await deleteThread(thread.id);
assert.equal(await getThread(thread.id), null);

// Scope isolation: a task thread lives under the task, not the project root.
const task = await prisma.task.create({
  data: {
    projectId,
    name: "check-task",
    branch: "infinite/check",
    baseBranch: "main",
    directory: `/tmp/check-task-${Date.now()}`,
  },
});
const taskThread = await createThread({ scopeId: task.id, harnessId: "claude", title: "task thread" });
assert.equal(taskThread.projectId, projectId);
assert.equal(taskThread.taskId, task.id);
const taskList = await listThreads(task.id);
assert.ok(taskList.some((t) => t.id === taskThread.id));
assert.ok(taskList.every((t) => t.taskId === task.id), "task scope only returns task threads");
const rootList = await listThreads(projectId);
assert.ok(!rootList.some((t) => t.id === taskThread.id), "project scope excludes task threads");

await prisma.project.delete({ where: { id: projectId } });

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-check-"));
const dbPath = path.join(tmpDir, "opencode.db");
const Database = createRequire(import.meta.url)("better-sqlite3");
const db = new Database(dbPath);
db.exec(
  "CREATE TABLE session (id TEXT PRIMARY KEY, title TEXT, directory TEXT, parent_id TEXT, agent TEXT, model TEXT, time_created INTEGER, time_updated INTEGER, time_archived INTEGER)",
);
const opProjectId = `opencode-check-${Date.now()}`;
await prisma.project.create({
  data: { id: opProjectId, name: "check", directory: tmpDir, canvasData: {} },
});
process.env.OPENCODE_DB_PATH = dbPath;
db.prepare(
  "INSERT INTO session (id, title, directory, time_created, time_updated) VALUES (?, ?, ?, ?, ?)",
).run("ses_check", "first", tmpDir, 1000, 2000);
const firstList = await listThreads(opProjectId);
assert.equal(firstList.length, 1);
assert.equal(firstList[0].updatedAt, new Date(2000).toISOString());
db.prepare("UPDATE session SET title = ?, time_updated = ? WHERE id = ?").run(
  "second",
  5000,
  "ses_check",
);
const secondList = await listThreads(opProjectId);
assert.equal(secondList[0].title, "second");
assert.equal(secondList[0].updatedAt, new Date(5000).toISOString());
db.close();
delete process.env.OPENCODE_DB_PATH;
await prisma.project.delete({ where: { id: opProjectId } });
fs.rmSync(tmpDir, { recursive: true, force: true });
await prisma.$disconnect();
console.log("thread-store.check: ok");