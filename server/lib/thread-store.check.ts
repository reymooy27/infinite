import assert from "node:assert/strict";
import {
  appendThreadEvent,
  createThread,
  deleteThread,
  getThread,
  listThreads,
  loadThreadMessages,
  partsFromHarness,
  setProviderSession,
  updateThread,
} from "./thread-store.js";

const projectId = `check-${Date.now()}`;

const thread = await createThread({
  projectId,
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

const raceThread = await createThread({ projectId, harnessId: "claude", title: "race" });
const results = await Promise.allSettled(
  Array.from({ length: 8 }, (_, i) =>
    appendThreadEvent(raceThread.id, "user", [{ id: `r${i}`, type: "text", text: `m${i}` }]),
  ),
);
assert.equal(results.filter((r) => r.status === "fulfilled").length, 8, "all appends succeed");
const raceMessages = await loadThreadMessages(raceThread);
assert.equal(raceMessages.length, 8, "all 8 rows stored");
assert.equal(new Set(raceMessages.map((m) => m.info.id)).size, 8, "distinct ids");

const bigThread = await createThread({ projectId, harnessId: "claude", title: "big" });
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

console.log("thread-store.check: ok");