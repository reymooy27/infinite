import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runHarnessStream, getHarnessAdapter } from "../harness-run.js";
import type { HarnessEvent } from "../../routes/claude.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-adapter-"));
const fakeCodex = path.join(dir, "codex");
const fakeClaude = path.join(dir, "claude");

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

const originalCodex = process.env.CODEX_BIN;
const originalClaude = process.env.CLAUDE_BIN;
const originalCodexTransport = process.env.CODEX_TRANSPORT;
const originalClaudeTransport = process.env.CLAUDE_TRANSPORT;
process.env.CODEX_BIN = fakeCodex;
process.env.CLAUDE_BIN = fakeClaude;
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

if (originalCodex === undefined) delete process.env.CODEX_BIN;
else process.env.CODEX_BIN = originalCodex;
if (originalClaude === undefined) delete process.env.CLAUDE_BIN;
else process.env.CLAUDE_BIN = originalClaude;
if (originalCodexTransport === undefined) delete process.env.CODEX_TRANSPORT;
else process.env.CODEX_TRANSPORT = originalCodexTransport;
if (originalClaudeTransport === undefined) delete process.env.CLAUDE_TRANSPORT;
else process.env.CLAUDE_TRANSPORT = originalClaudeTransport;
fs.rmSync(dir, { recursive: true, force: true });

console.log("adapter.check: ok");
