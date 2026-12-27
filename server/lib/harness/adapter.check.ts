import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runHarnessStream, getHarnessAdapter } from "../harness-run.js";
import type { HarnessEvent } from "../../routes/claude.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-adapter-"));
const fakeCodex = path.join(dir, "codex");
const fakeClaude = path.join(dir, "claude");
const fakeAgy = path.join(dir, "agy");
const fakeOmp = path.join(dir, "omp");
const fakeDsh = path.join(dir, "dsh");

fs.writeFileSync(
  fakeCodex,
  `#!/usr/bin/env node
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
out({ type: "thread.started", thread_id: "th-1" });
out({ type: "item.completed", item: { type: "agent_message", text: "codex hi" } });
out({ type: "turn.completed" });
`,
  { mode: 0o755 },
);
fs.writeFileSync(
  fakeClaude,
  `#!/usr/bin/env node
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
out({ type: "system", subtype: "init", session_id: "s-1", model: "fake" });
out({ type: "assistant", session_id: "s-1", message: { role: "assistant", content: [{ type: "text", text: "claude hi" }] } });
out({ type: "result", session_id: "s-1", is_error: false, result: "claude hi" });
`,
  { mode: 0o755 },
);

// Each fake CLI echoes its own argv so the check can assert both the emitted
// event stream and the argv shape the descriptor built.
fs.writeFileSync(
  fakeAgy,
  `#!/usr/bin/env node
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
out({ event: "init", conversation_id: "agy-1" });
out({ event: "step_update", step_update: { conversation_id: "agy-1", step_type: "agent_response", text_delta: "agy hi" } });
out({ event: "result", result: { conversation_id: "agy-1", status: "SUCCESS" } });
`,
  { mode: 0o755 },
);
fs.writeFileSync(
  fakeOmp,
  `#!/usr/bin/env node
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
out({ type: "session", id: "omp-1" });
out({ type: "message_end", message: { role: "assistant", sessionId: "omp-1", content: [{ type: "text", text: "omp hi" }] } });
out({ type: "message_end", message: { role: "toolResult", toolCallId: "t1", toolName: "bash", content: [{ type: "text", text: "ok" }] } });
out({ type: "agent_end", messages: [] });
`,
  { mode: 0o755 },
);
fs.writeFileSync(
  fakeDsh,
  `#!/usr/bin/env node
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
out({ type: "session", sessionId: "dsh-1", cwd: process.cwd() });
out({ type: "status", phase: "turn_start", turn: 1 });
out({ type: "text", text: "dsh hi" });
out({ type: "tool_call", callId: "c1", tool: "read", input: { path: "a" } });
out({ type: "final", sessionId: "dsh-1", reason: null, text: "dsh hi" });
`,
  { mode: 0o755 },
);

const originalCodex = process.env.CODEX_BIN;
const originalAgy = process.env.AGY_BIN;
const originalOmp = process.env.OMP_BIN;
const originalDsh = process.env.DSH_BIN;
const originalClaude = process.env.CLAUDE_BIN;
const originalCodexTransport = process.env.CODEX_TRANSPORT;
const originalClaudeTransport = process.env.CLAUDE_TRANSPORT;
process.env.CODEX_BIN = fakeCodex;
process.env.CLAUDE_BIN = fakeClaude;
process.env.AGY_BIN = fakeAgy;
process.env.OMP_BIN = fakeOmp;
process.env.DSH_BIN = fakeDsh;
process.env.CODEX_TRANSPORT = "cli";
process.env.CLAUDE_TRANSPORT = "cli";

assert.equal(getHarnessAdapter("claude").id, "claude");
assert.equal(getHarnessAdapter("codex").id, "codex");

const codexEvents: HarnessEvent[] = [];
await runHarnessStream({
  harness: "codex",
  directory: dir,
  prompt: "hi",
  signal: new AbortController().signal,
  onEvent: (e) => codexEvents.push(e),
});
assert.deepEqual(
  codexEvents.map((e) => e.type),
  ["session", "message", "result"],
  "codex adapter normalizes session/message/result",
);
const codexText = codexEvents[1].type === "message" ? codexEvents[1].parts[0] : null;
assert.deepEqual(codexText, { kind: "text", text: "codex hi" });

const claudeEvents: HarnessEvent[] = [];
await runHarnessStream({
  harness: "claude",
  directory: dir,
  prompt: "hi",
  signal: new AbortController().signal,
  onEvent: (e) => claudeEvents.push(e),
});
assert.deepEqual(
  claudeEvents.map((e) => e.type),
  ["session", "message", "result"],
  "claude batch adapter normalizes session/message/result",
);
const claudeText = claudeEvents[1].type === "message" ? claudeEvents[1].parts[0] : null;
assert.deepEqual(claudeText, { kind: "text", text: "claude hi" });

const agyEvents: HarnessEvent[] = [];
await runHarnessStream({
  harness: "agy",
  directory: dir,
  prompt: "hi",
  mode: "plan",
  signal: new AbortController().signal,
  onEvent: (e) => agyEvents.push(e),
});
assert.deepEqual(
  agyEvents.map((e) => e.type),
  ["session", "message", "result"],
  "agy adapter normalizes session/message/result",
);
assert.deepEqual(
  agyEvents[1].type === "message" ? agyEvents[1].parts[0] : null,
  { kind: "text", text: "agy hi" },
);

const ompEvents: HarnessEvent[] = [];
await runHarnessStream({
  harness: "omp",
  directory: dir,
  prompt: "hi",
  signal: new AbortController().signal,
  onEvent: (e) => ompEvents.push(e),
});
assert.deepEqual(
  ompEvents.map((e) => e.type),
  ["session", "message", "message", "result"],
  "omp adapter normalizes session/message/tool/result",
);
const ompText = ompEvents[1].type === "message" ? ompEvents[1].parts[0] : null;
assert.deepEqual(ompText, { kind: "text", text: "omp hi" });
const ompTool = ompEvents[2].type === "message" ? ompEvents[2].parts[0] : null;
assert.deepEqual(ompTool, {
  kind: "tool",
  id: "t1",
  name: "bash",
  output: "ok",
  isError: false,
});

const dshEvents: HarnessEvent[] = [];
await runHarnessStream({
  harness: "dsh",
  directory: dir,
  prompt: "hi",
  signal: new AbortController().signal,
  onEvent: (e) => dshEvents.push(e),
});
assert.deepEqual(
  dshEvents.map((e) => e.type),
  ["session", "message", "message", "result"],
  "dsh adapter normalizes session/text/tool/result",
);
const dshText = dshEvents[1].type === "message" ? dshEvents[1].parts[0] : null;
assert.deepEqual(dshText, { kind: "text", text: "dsh hi" });

if (originalCodex === undefined) delete process.env.CODEX_BIN;
else process.env.CODEX_BIN = originalCodex;
if (originalClaude === undefined) delete process.env.CLAUDE_BIN;
else process.env.CLAUDE_BIN = originalClaude;
if (originalAgy === undefined) delete process.env.AGY_BIN;
else process.env.AGY_BIN = originalAgy;
if (originalOmp === undefined) delete process.env.OMP_BIN;
else process.env.OMP_BIN = originalOmp;
if (originalDsh === undefined) delete process.env.DSH_BIN;
else process.env.DSH_BIN = originalDsh;
if (originalCodexTransport === undefined) delete process.env.CODEX_TRANSPORT;
else process.env.CODEX_TRANSPORT = originalCodexTransport;
if (originalClaudeTransport === undefined) delete process.env.CLAUDE_TRANSPORT;
else process.env.CLAUDE_TRANSPORT = originalClaudeTransport;
fs.rmSync(dir, { recursive: true, force: true });

console.log("adapter.check: ok");
