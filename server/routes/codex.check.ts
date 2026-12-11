// Run: node_modules/.bin/tsx server/routes/codex.check.ts
import assert from "node:assert/strict";
import { normalizeCodexEvent } from "./codex.js";

assert.deepEqual(
  normalizeCodexEvent({ type: "thread.started", thread_id: "t1" }),
  { type: "session", sessionId: "t1" },
);

assert.deepEqual(
  normalizeCodexEvent(
    { type: "item.completed", item: { id: "i1", type: "agent_message", text: "pong" } },
    "t1",
  ),
  { type: "message", sessionId: "t1", role: "assistant", parts: [{ kind: "text", text: "pong" }] },
);

const tool = normalizeCodexEvent(
  { type: "item.completed", item: { type: "command_execution", command: "ls" } },
  "t1",
);
assert.equal(tool?.type, "message");
assert.equal(tool && tool.type === "message" ? tool.parts[0]?.kind : null, "tool");

assert.deepEqual(
  normalizeCodexEvent(
    { type: "item.completed", item: { type: "error", message: "boom" } },
    "t1",
  ),
  { type: "error", sessionId: "t1", message: "boom" },
);

assert.deepEqual(normalizeCodexEvent({ type: "turn.completed" }, "t1"), {
  type: "result",
  sessionId: "t1",
  isError: false,
});

assert.deepEqual(
  normalizeCodexEvent({ type: "turn.failed", error: { message: "no creds" } }, "t1"),
  { type: "error", sessionId: "t1", message: "no creds" },
);

assert.deepEqual(normalizeCodexEvent({ type: "error", message: "top" }, "t1"), {
  type: "error",
  sessionId: "t1",
  message: "top",
});

assert.equal(normalizeCodexEvent({ type: "turn.started" }, "t1"), null);
assert.equal(normalizeCodexEvent({ type: "item.completed" }, "t1"), null);
assert.equal(normalizeCodexEvent("nonsense"), null);
assert.equal(normalizeCodexEvent(null), null);

console.log("codex.check: all checks passed");