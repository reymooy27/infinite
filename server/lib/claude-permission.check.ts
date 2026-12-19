import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildArgs, runHarnessStream, type PendingPermission } from "./harness-run.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "claude-fake-"));
const bin = path.join(dir, "claude");

fs.writeFileSync(
  bin,
  `#!/usr/bin/env node
const readline = require("readline");
const rl = readline.createInterface({ input: process.stdin });
let step = 0;
const answered = new Map();
rl.on("line", (line) => {
  const frame = JSON.parse(line);
  if (step === 0 && frame.type === "user") {
    step = 1;
    process.stdout.write(JSON.stringify({
      type: "control_request",
      request_id: "req-1",
      request: { subtype: "can_use_tool", tool_name: "Bash", tool_use_id: "tu-1", input: { command: "echo hi" } },
    }) + "\\n");
    process.stdout.write(JSON.stringify({
      type: "control_request",
      request_id: "req-2",
      request: { subtype: "can_use_tool", tool_name: "Edit", tool_use_id: "tu-2", input: { file_path: "/x/a.ts" } },
    }) + "\\n");
    return;
  }
  if (frame.type === "control_response") {
    answered.set(frame.response?.request_id, frame.response?.response?.behavior);
    if (answered.size < 2) return;
    const behavior = [...answered.keys()].sort().map((k) => answered.get(k)).join(",");
    process.stdout.write(JSON.stringify({
      type: "assistant",
      session_id: "sess-1",
      message: { role: "assistant", content: [{ type: "text", text: "behavior=" + behavior }] },
    }) + "\\n");
    process.stdout.write(JSON.stringify({ type: "result", session_id: "sess-1", is_error: false }) + "\\n");
    setTimeout(() => {
      process.stderr.write("stdin was never closed after result\\n");
      process.exit(9);
    }, 3000).unref();
    rl.on("close", () => process.exit(0));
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

const args = buildArgs(
  {
    harness: "claude",
    directory: dir,
    prompt: "x",
    signal: new AbortController().signal,
    onEvent: () => {},
  },
  true,
);
assert.equal(args.includes("--input-format"), true, "streaming mode reads stdin");
const promptTool = args.indexOf("--permission-prompt-tool");
assert.equal(promptTool !== -1 && args[promptTool + 1], "stdio", "CLI is told to ask us for permissions");

const result = await runHarnessStream({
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

assert.equal(perms.length, 2, "both concurrent permission requests surfaced");
assert.deepEqual(perms.map((p) => p.label), ["Bash", "Edit"]);
assert.deepEqual(perms.map((p) => p.detail), ["echo hi", "/x/a.ts"]);
assert.deepEqual(events, ["behavior=allow,allow"], "both allow responses replayed to CLI");
assert.equal(result.exitCode, 0, "stdin closed after result so the one-shot CLI exits");

console.log("claude-permission.check: ok");
