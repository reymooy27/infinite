import assert from "node:assert/strict";
import {
  applyHarnessEventToRun,
  beginParallelRun,
  consumeSseBuffer,
  createParallelRun,
  defaultSelectedHarnesses,
  extractOpencodeReply,
  finishParallelRun,
  formatRunDuration,
  summarizeParallelRuns,
  toggleHarnessSelection,
} from "./parallelAgents.js";

// Selection toggles, preserving canonical harness order and never emptying.
assert.deepEqual(defaultSelectedHarnesses(), ["claude", "codex"]);
assert.deepEqual(toggleHarnessSelection(["claude", "codex"], "agy"), [
  "claude",
  "codex",
  "agy",
]);
assert.deepEqual(toggleHarnessSelection(["claude", "codex"], "claude"), ["codex"]);
assert.deepEqual(toggleHarnessSelection(["claude"], "claude"), ["claude"]);
assert.deepEqual(toggleHarnessSelection(["codex", "opencode"], "claude"), [
  "opencode",
  "claude",
  "codex",
]);

// Run lifecycle.
let run = createParallelRun("claude");
assert.equal(run.status, "queued");
assert.equal(run.output, "");
run = beginParallelRun(run, "thread-1", 1000);
assert.equal(run.status, "running");
assert.equal(run.threadId, "thread-1");
assert.equal(run.startedAt, 1000);

run = applyHarnessEventToRun(
  run,
  {
    type: "message",
    sessionId: "s",
    role: "assistant",
    parts: [
      { kind: "text", text: "Hello " },
      { kind: "tool", name: "read", input: {} },
      { kind: "text", text: "world" },
    ],
  },
  1100,
);
assert.equal(run.status, "running");
assert.equal(run.output, "Hello world");

const sameOutput = applyHarnessEventToRun(
  run,
  {
    type: "message",
    sessionId: "s",
    role: "assistant",
    parts: [{ kind: "text", text: "Hello world" }],
  },
  1150,
);
assert.equal(sameOutput, run);

run = applyHarnessEventToRun(
  run,
  {
    type: "message",
    sessionId: "s",
    role: "assistant",
    parts: [{ kind: "text", text: "Second paragraph" }],
  },
  1200,
);
assert.equal(run.output, "Hello world\n\nSecond paragraph");

run = applyHarnessEventToRun(run, { type: "result", sessionId: "s", isError: false }, 1500);
assert.equal(run.status, "done");
assert.equal(run.endedAt, 1500);

const resultTextRun = applyHarnessEventToRun(
  beginParallelRun(createParallelRun("codex"), "t2", 10),
  { type: "result", sessionId: "s", isError: false, text: "Final answer" },
  20,
);
assert.equal(resultTextRun.output, "Final answer");
assert.equal(resultTextRun.status, "done");

const errored = applyHarnessEventToRun(
  beginParallelRun(createParallelRun("codex"), "t3", 10),
  { type: "error", message: "boom" },
  25,
);
assert.equal(errored.status, "error");
assert.equal(errored.error, "boom");
assert.equal(errored.endedAt, 25);

const isErrorResult = applyHarnessEventToRun(
  beginParallelRun(createParallelRun("agy"), "t4", 10),
  { type: "result", sessionId: "s", isError: true },
  30,
);
assert.equal(isErrorResult.status, "error");
assert.equal(isErrorResult.error, "Harness returned an error");

assert.equal(
  finishParallelRun(beginParallelRun(createParallelRun("omp"), "t5", 10), { cancelled: true }, 40)
    .status,
  "cancelled",
);
assert.equal(
  finishParallelRun(
    beginParallelRun(createParallelRun("dsh"), "t6", 10),
    { error: "network" },
    50,
  ).error,
  "network",
);
assert.equal(
  finishParallelRun(beginParallelRun(createParallelRun("dsh"), "t7", 10), {}, 60).status,
  "done",
);
const terminal = finishParallelRun(errored, { error: "ignored" }, 99);
assert.equal(terminal, errored);

// SSE buffer parsing across chunk boundaries and [DONE].
const first = consumeSseBuffer(
  'data: {"type":"message","sessionId":"s","role":"assistant","parts":[{"kind":"text","text":"hi"}]}\n\n: ping\n\ndata: {"type":',
);
assert.equal(first.events.length, 1);
assert.equal(first.events[0].type, "message");
assert.equal(first.done, false);
assert.equal(first.rest, 'data: {"type":');
const second = consumeSseBuffer(
  `${first.rest}"result","sessionId":"s","isError":false}\n\ndata: [DONE]\n\n`,
);
assert.equal(second.events.length, 1);
assert.equal(second.events[0].type, "result");
assert.equal(second.done, true);
assert.equal(second.rest, "");
assert.deepEqual(consumeSseBuffer("garbage\n\ndata: not-json\n\n").events, []);

// OpenCode assistant reply extraction.
assert.equal(extractOpencodeReply(null), null);
assert.equal(extractOpencodeReply([]), null);
const reply = extractOpencodeReply([
  { info: { id: "u1", role: "user" }, parts: [{ type: "text", text: "prompt" }] },
  {
    info: { id: "a1", role: "assistant", time: { created: 1, completed: 2 } },
    parts: [
      { type: "reasoning", text: "thinking" },
      { type: "text", text: "final " },
      { type: "text", text: "answer" },
    ],
  },
]);
assert.deepEqual(reply, { id: "a1", text: "final answer", completed: true, error: "" });
const pending = extractOpencodeReply([
  { info: { id: "a2", role: "assistant", time: { created: 1 } }, parts: [{ type: "text", text: "part" }] },
]);
assert.equal(pending?.completed, false);
assert.equal(pending?.text, "part");
const erroredReply = extractOpencodeReply([
  {
    info: { id: "a3", role: "assistant", error: { data: { message: "rate limited" } } },
    parts: [],
  },
]);
assert.equal(erroredReply?.completed, true);
assert.equal(erroredReply?.error, "rate limited");

// Summary + duration formatting.
const summary = summarizeParallelRuns({
  claude: { ...createParallelRun("claude"), status: "running" },
  codex: { ...createParallelRun("codex"), status: "done" },
  agy: { ...createParallelRun("agy"), status: "error" },
  omp: { ...createParallelRun("omp"), status: "running" },
});
assert.deepEqual(summary, {
  total: 4,
  queued: 0,
  running: 2,
  done: 1,
  error: 1,
  cancelled: 0,
});
assert.equal(formatRunDuration(null, null, 1000), "");
assert.equal(formatRunDuration(1000, 1250, 2000), "250ms");
assert.equal(formatRunDuration(1000, 3500, 4000), "2.5s");
assert.equal(formatRunDuration(1000, 15000, 16000), "14s");
assert.equal(formatRunDuration(1000, 65000, 66000), "1m 4s");
assert.equal(formatRunDuration(1000, null, 3500), "2.5s");

console.log("parallelAgents.check: ok");
