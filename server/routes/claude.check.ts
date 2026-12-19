// Run: node_modules/.bin/tsx server/routes/claude.check.ts
import assert from "node:assert/strict";
import { normalizeClaudeEvent } from "./claude.js";

assert.deepEqual(
  normalizeClaudeEvent({
    type: "system",
    subtype: "init",
    session_id: "s1",
    model: "claude-haiku-5-5",
    tools: ["Bash"],
  }),
  { type: "session", sessionId: "s1", model: "claude-haiku-5-5" },
);

assert.deepEqual(
  normalizeClaudeEvent({
    type: "assistant",
    session_id: "s1",
    message: { role: "assistant", content: [{ type: "text", text: "pong" }] },
  }),
  { type: "message", sessionId: "s1", role: "assistant", parts: [{ kind: "text", text: "pong" }] },
);

assert.deepEqual(
  normalizeClaudeEvent({
    type: "assistant",
    session_id: "s1",
    is_api_error_message: true,
    api_error: "no_credential",
    message: { content: [{ type: "text", text: "Not logged in" }] },
  }),
  { type: "error", sessionId: "s1", message: "Not logged in" },
);

assert.deepEqual(
  normalizeClaudeEvent({
    type: "assistant",
    session_id: "s1",
    message: {
      content: [
        { type: "text", text: "running" },
        { type: "tool_use", id: "tu1", name: "Bash", input: { command: "ls" } },
      ],
    },
  }),
  {
    type: "message",
    sessionId: "s1",
    role: "assistant",
    parts: [
      { kind: "text", text: "running" },
      { kind: "tool", id: "tu1", name: "Bash", input: { command: "ls" } },
    ],
  },
);

assert.deepEqual(
  normalizeClaudeEvent({
    type: "user",
    session_id: "s1",
    message: { content: [{ type: "tool_result", tool_use_id: "tu1", content: "ok" }] },
  }),
  {
    type: "message",
    sessionId: "s1",
    role: "assistant",
    parts: [{ kind: "tool", id: "tu1", name: "tool_result", output: "ok", isError: false }],
  },
);

assert.deepEqual(
  normalizeClaudeEvent({
    type: "result",
    session_id: "s1",
    subtype: "success",
    is_error: false,
    result: "pong",
    total_cost_usd: 0.001,
    duration_ms: 1234,
  }),
  { type: "result", sessionId: "s1", isError: false, text: "pong", costUsd: 0.001, durationMs: 1234 },
);

const errored = normalizeClaudeEvent({ type: "result", session_id: "s1", is_error: true, result: "boom" });
assert.ok(errored && errored.type === "result" && errored.isError === true);

assert.equal(normalizeClaudeEvent({ type: "system", subtype: "other", session_id: "s1" }), null);
assert.equal(normalizeClaudeEvent({ type: "assistant", session_id: "s1", message: { content: [] } }), null);
assert.equal(normalizeClaudeEvent("nonsense"), null);
assert.equal(normalizeClaudeEvent(null), null);

console.log("claude.check: all checks passed");
