import assert from "node:assert/strict";
import { normalizeAgyEvent } from "./agy.js";
import { normalizeOmpEvent } from "./omp.js";
import { normalizeDshEvent } from "./dsh.js";
import { agyAdapter, ompAdapter, dshAdapter } from "./index.js";
import type { RunHarnessOptions } from "./adapter.js";

const baseOpts: RunHarnessOptions = {
  harness: "agy",
  directory: "/tmp",
  prompt: "hi",
  mode: "build",
  signal: new AbortController().signal,
  onEvent: () => {},
};

// Antigravity
assert.deepEqual(
  normalizeAgyEvent({ event: "init", conversation_id: "c-1" }),
  { type: "session", sessionId: "c-1" },
);
assert.deepEqual(
  normalizeAgyEvent({
    event: "step_update",
    step_update: { conversation_id: "c-1", step_type: "agent_response", text_delta: "ok" },
  }),
  {
    type: "message",
    sessionId: "c-1",
    role: "assistant",
    parts: [{ kind: "text", text: "ok" }],
  },
);
assert.deepEqual(
  normalizeAgyEvent({ event: "result", result: { conversation_id: "c-1", status: "SUCCESS" } }),
  { type: "result", sessionId: "c-1", isError: false },
);
assert.equal(normalizeAgyEvent({ event: "step_update", step_update: { step_type: "tool" } }), null);
{
  const args = agyAdapter.buildArgs({ ...baseOpts, model: "default", resume: "c-1" }, false);
  assert.ok(args.includes("-p"));
  assert.ok(args.includes("stream-json"));
  assert.ok(args.includes("--conversation"));
  assert.ok(args.includes("--dangerously-skip-permissions"));
  assert.ok(!args.includes("--model"), "default model passes no --model flag");
  const plan = agyAdapter.buildArgs({ ...baseOpts, mode: "plan" }, false);
  assert.ok(plan.includes("--mode") && plan.includes("plan"));
}

// Oh My Pi
assert.deepEqual(
  normalizeOmpEvent({
    type: "message_end",
    message: {
      role: "assistant",
      sessionId: "s-1",
      content: [
        { type: "text", text: "hello" },
        { type: "toolCall", id: "t1", name: "bash", arguments: { command: "ls" } },
      ],
    },
  }),
  {
    type: "message",
    sessionId: "s-1",
    role: "assistant",
    parts: [
      { kind: "text", text: "hello" },
      { kind: "tool", id: "t1", name: "bash", input: { command: "ls" } },
    ],
  },
);
assert.deepEqual(
  normalizeOmpEvent({
    type: "message_end",
    message: {
      role: "toolResult",
      toolCallId: "t1",
      toolName: "bash",
      content: [{ type: "text", text: "a.txt" }],
      isError: false,
    },
  }, "s-1"),
  {
    type: "message",
    sessionId: "s-1",
    role: "assistant",
    parts: [{ kind: "tool", id: "t1", name: "bash", output: "a.txt", isError: false }],
  },
);
assert.deepEqual(normalizeOmpEvent({ type: "agent_end", messages: [] }, "s-1"), {
  type: "result",
  sessionId: "s-1",
  isError: false,
});
{
  const args = ompAdapter.buildArgs({ ...baseOpts, prompt: "-weird prompt" }, false);
  assert.ok(args.includes("-p"));
  assert.ok(args.includes("json"));
  assert.ok(args.includes("--auto-approve"));
  assert.equal(args.at(-2), "--");
  assert.equal(args.at(-1), "-weird prompt");
  const resumed = ompAdapter.buildArgs({ ...baseOpts, resume: "s-1" }, false);
  assert.ok(resumed.includes("--resume"));
}

// DeepSeek Harness
assert.deepEqual(normalizeDshEvent({ type: "session", sessionId: "session-1" }), {
  type: "session",
  sessionId: "session-1",
});
assert.deepEqual(normalizeDshEvent({ type: "text", text: "hi" }, "session-1"), {
  type: "message",
  sessionId: "session-1",
  role: "assistant",
  parts: [{ kind: "text", text: "hi" }],
});
assert.deepEqual(
  normalizeDshEvent({ type: "tool_call", callId: "c1", tool: "read", input: { path: "a" } }, "session-1"),
  {
    type: "message",
    sessionId: "session-1",
    role: "assistant",
    parts: [{ kind: "tool", id: "c1", name: "read", input: { path: "a" } }],
  },
);
assert.deepEqual(
  normalizeDshEvent({ type: "final", sessionId: "session-1", reason: null, text: "ok" }, "session-1"),
  { type: "result", sessionId: "session-1", isError: false },
);
assert.deepEqual(
  normalizeDshEvent(
    { type: "final", sessionId: "session-1", reason: { kind: "error", error: { message: "boom" } } },
    "session-1",
  ),
  { type: "error", sessionId: "session-1", message: "boom" },
);
assert.equal(normalizeDshEvent({ type: "status", phase: "turn_start", turn: 1 }), null);
{
  const args = dshAdapter.buildArgs({ ...baseOpts, resume: "session-1" }, false);
  assert.deepEqual(args.slice(0, 5), ["--profile", "headless", "--json", "--session-id", "session-1"]);
  assert.ok(args.includes("--approval-policy"));
  assert.equal(args.at(-1), "hi");
}

console.log("cli-harnesses.check: ok");
