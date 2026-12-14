import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runHarnessStream, type PendingPermission } from "./harness-run.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "claude-fake-"));
const bin = path.join(dir, "claude");

fs.writeFileSync(
  bin,
  `#!/usr/bin/env node
const readline = require("readline");
const rl = readline.createInterface({ input: process.stdin });
let step = 0;
rl.on("line", (line) => {
  const frame = JSON.parse(line);
  if (step === 0 && frame.type === "user") {
    step = 1;
    process.stdout.write(JSON.stringify({
      type: "control_request",
      request_id: "req-1",
      request: { subtype: "can_use_tool", tool_name: "Bash", tool_use_id: "tu-1", input: { command: "echo hi" } },
    }) + "\\n");
    return;
  }
  if (frame.type === "control_response") {
    const behavior = frame.response?.response?.behavior;
    process.stdout.write(JSON.stringify({
      type: "assistant",
      session_id: "sess-1",
      message: { role: "assistant", content: [{ type: "text", text: "behavior=" + behavior }] },
    }) + "\\n");
    process.stdout.write(JSON.stringify({ type: "result", session_id: "sess-1", is_error: false }) + "\\n");
    rl.close();
    process.exit(0);
  }
});
`,
  { mode: 0o755 },
);

const originalPath = process.env.PATH ?? "";
process.env.PATH = `${dir}${path.delimiter}${originalPath}`;

const events: string[] = [];
const perms: PendingPermission[] = [];
let resolve: ((id: string, reply: "once" | "always" | "reject") => void) | undefined;

await runHarnessStream({
  harness: "claude",
  directory: dir,
  prompt: "do the thing",
  signal: new AbortController().signal,
  onEvent: (e) => {
    if (e.type === "message") {
      const text = e.parts.find((p) => p.kind === "text");
      if (text && text.kind === "text") events.push(text.text);
    }
  },
  onPermission: (p) => {
    perms.push(p);
    setTimeout(() => resolve?.(p.requestID, "once"), 0);
  },
  onResolveReady: (fn) => {
    resolve = fn;
  },
});

process.env.PATH = originalPath;
fs.rmSync(dir, { recursive: true, force: true });

assert.equal(perms.length, 1, "one permission request surfaced");
assert.equal(perms[0].label, "Bash");
assert.equal(perms[0].detail, "echo hi");
assert.deepEqual(events, ["behavior=allow"], "allow response replayed to CLI");

console.log("claude-permission.check: ok");
