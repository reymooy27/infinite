import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { HarnessEvent } from "../../routes/claude.js";
import type { PendingPermission } from "./adapter.js";
import { runHarnessStream } from "../harness-run.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "acp-fake-"));
const fake = path.join(dir, "claude-agent-acp");

fs.writeFileSync(
  fake,
  `#!/usr/bin/env node
const readline = require("readline");
const rl = readline.createInterface({ input: process.stdin });
const send = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
let promptId = null;
const permId = 99;
const elicitId = 100;
const setModes = [];
let formCap = null;
rl.on("line", (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m.method === "initialize") {
    formCap = m.params?.clientCapabilities?.elicitation?.form;
    send({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: 1, agentCapabilities: {} } });
    return;
  }
  if (m.method === "session/new") {
    send({
      jsonrpc: "2.0",
      id: m.id,
      result: {
        sessionId: "sess-acp",
        modes: {
          currentModeId: "default",
          availableModes: [
            { id: "default", name: "Manual" },
            { id: "acceptEdits", name: "Accept edits" },
            { id: "plan", name: "Plan" },
            { id: "bypassPermissions", name: "Bypass permissions" },
          ],
        },
      },
    });
    return;
  }
  if (m.method === "session/set_mode") {
    setModes.push(m.params.modeId);
    send({ jsonrpc: "2.0", id: m.id, result: {} });
    return;
  }
  if (m.method === "session/prompt") {
    promptId = m.id;
    const update = (u) => send({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "sess-acp", update: u } });
    update({ sessionUpdate: "agent_message_chunk", messageId: "m1", content: { type: "text", text: "hello " } });
    update({ sessionUpdate: "agent_message_chunk", messageId: "m1", content: { type: "text", text: "acp" } });
    update({ sessionUpdate: "tool_call", toolCallId: "tc-1", title: "Bash", rawInput: { command: "ls" } });
    update({ sessionUpdate: "tool_call_update", toolCallId: "tc-1", status: "completed", rawOutput: "ok" });
    send({
      jsonrpc: "2.0",
      id: permId,
      method: "session/request_permission",
      params: {
        sessionId: "sess-acp",
        toolCall: { toolCallId: "tc-2", title: "Edit", rawInput: { file_path: "/x/a.ts" } },
        options: [
          { optionId: "allow", name: "Allow", kind: "allow_once" },
          { optionId: "deny", name: "Deny", kind: "reject_once" },
        ],
      },
    });
    return;
  }
  if (m.id === permId && m.result) {
    const picked = m.result?.outcome?.optionId;
    send({
      jsonrpc: "2.0",
      method: "session/update",
      params: {
        sessionId: "sess-acp",
        update: { sessionUpdate: "agent_message_chunk", messageId: "m2", content: { type: "text", text: "picked=" + picked + " modes=" + setModes.join(",") } },
      },
    });
    if (formCap) {
      send({
        jsonrpc: "2.0",
        id: elicitId,
        method: "elicitation/create",
        params: {
          mode: "form",
          sessionId: "sess-acp",
          toolCallId: "tc-3",
          message: "Which color?",
          requestedSchema: {
            type: "object",
            properties: {
              question_0: {
                type: "string",
                title: "Color",
                oneOf: [{ const: "Blue", title: "Blue" }, { const: "Red", title: "Red" }],
              },
              question_0_custom: { type: "string", title: "Other" },
            },
          },
        },
      });
    } else {
      send({ jsonrpc: "2.0", id: promptId, result: { stopReason: "end_turn" } });
      promptId = null;
    }
  }
  if (m.id === elicitId && m.result) {
    send({
      jsonrpc: "2.0",
      method: "session/update",
      params: {
        sessionId: "sess-acp",
        update: { sessionUpdate: "agent_message_chunk", messageId: "m3", content: { type: "text", text: "answer=" + JSON.stringify(m.result) } },
      },
    });
    send({ jsonrpc: "2.0", id: promptId, result: { stopReason: "end_turn" } });
    promptId = null;
  }
});
rl.on("close", () => process.exit(0));
setTimeout(() => {
  process.stderr.write("acp fake timed out\\n");
  process.exit(9);
}, 4000).unref();
`,
  { mode: 0o755 },
);

const originalTransport = process.env.CLAUDE_TRANSPORT;
const originalBin = process.env.CLAUDE_ACP_BIN;
process.env.CLAUDE_TRANSPORT = "acp";
process.env.CLAUDE_ACP_BIN = fake;

const events: HarnessEvent[] = [];
const perms: PendingPermission[] = [];
let resolve: ((id: string, reply: "once" | "always" | "reject") => void) | undefined;
let resolveQuestion: ((id: string, answers: string[][]) => void) | undefined;

const result = await runHarnessStream({
  harness: "claude",
  directory: dir,
  prompt: "do the thing",
  mode: "build",
  signal: new AbortController().signal,
  onEvent: (e) => {
    events.push(e);
    if (e.type === "question") {
      setTimeout(() => resolveQuestion?.(e.question.requestID, [["Blue"]]), 0);
    }
  },
  onPermission: (p) => {
    perms.push(p);
    setTimeout(() => resolve?.(p.requestID, "once"), 0);
  },
  onResolveReady: (fn) => {
    resolve = fn;
  },
  onQuestionResolveReady: (fn) => {
    resolveQuestion = fn;
  },
});

if (originalTransport === undefined) delete process.env.CLAUDE_TRANSPORT;
else process.env.CLAUDE_TRANSPORT = originalTransport;
if (originalBin === undefined) delete process.env.CLAUDE_ACP_BIN;
else process.env.CLAUDE_ACP_BIN = originalBin;
fs.rmSync(dir, { recursive: true, force: true });

const session = events.find((e) => e.type === "session");
assert.equal(session?.type === "session" && session.sessionId, "sess-acp");

const texts = events
  .filter((e) => e.type === "message")
  .flatMap((e) => (e.type === "message" ? e.parts : []))
  .filter((p) => p.kind === "text")
  .map((p) => (p.kind === "text" ? p.text : ""));
assert.deepEqual(texts, [
  "hello acp",
  "picked=allow modes=bypassPermissions",
  'answer={"action":"accept","content":{"question_0":"Blue"}}',
]);

const questionEvents = events.filter((e) => e.type === "question");
assert.equal(questionEvents.length, 1, "AskUserQuestion elicitation surfaced as a question");
assert.deepEqual(
  questionEvents[0].type === "question" && questionEvents[0].question.questions,
  [
    {
      question: "Which color?",
      header: "Color",
      options: [
        { label: "Blue", description: undefined },
        { label: "Red", description: undefined },
      ],
      multiple: false,
      custom: true,
    },
  ],
);

const toolParts = events
  .filter((e) => e.type === "message")
  .flatMap((e) => (e.type === "message" ? e.parts : []))
  .filter((p) => p.kind === "tool");
assert.deepEqual(toolParts[0], {
  kind: "tool",
  id: "tc-1",
  name: "Bash",
  input: { command: "ls" },
});
assert.deepEqual(toolParts[1], {
  kind: "tool",
  id: "tc-1",
  name: "tool_result",
  output: "ok",
  isError: false,
});

assert.deepEqual(perms, [{ requestID: "99", label: "Edit", detail: "/x/a.ts" }]);
const resultEvent = events.find((e) => e.type === "result");
assert.equal(resultEvent?.type === "result" && resultEvent.isError, false);
assert.equal(result.exitCode, 0);

console.log("acp.check: ok");
