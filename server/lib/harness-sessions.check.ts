import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "harness-sessions-check-"));
const projectDir = "/home/dev/sample";
const slug = projectDir.replace(/[/.]/g, "-");

const claudeDir = path.join(root, "claude", "projects", slug);
fs.mkdirSync(claudeDir, { recursive: true });
fs.writeFileSync(
  path.join(claudeDir, "abc-123.jsonl"),
  [
    JSON.stringify({ type: "mode", sessionId: "abc-123" }),
    JSON.stringify({
      type: "user",
      sessionId: "abc-123",
      cwd: projectDir,
      timestamp: "2026-01-01T00:00:00.000Z",
      message: { role: "user", content: "fix the bug please" },
    }),
    JSON.stringify({
      type: "assistant",
      sessionId: "abc-123",
      cwd: projectDir,
      timestamp: "2026-01-01T00:00:05.000Z",
      message: {
        role: "assistant",
        model: "claude-sonnet",
        content: [
          { type: "text", text: "on it" },
          { type: "tool_use", id: "tu-1", name: "Edit", input: { file_path: "/x/a.ts", old_string: "a", new_string: "b" } },
        ],
      },
    }),
    JSON.stringify({
      type: "user",
      sessionId: "abc-123",
      cwd: projectDir,
      timestamp: "2026-01-01T00:00:06.000Z",
      message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu-1", content: "done" }] },
    }),
  ].join("\n"),
);

const codexDir = path.join(root, "codex", "sessions", "2026", "01", "01");
fs.mkdirSync(codexDir, { recursive: true });
fs.writeFileSync(
  path.join(codexDir, "rollout-2026-01-01T00-00-00-11111111-2222-3333-4444-555555555555.jsonl"),
  [
    JSON.stringify({
      timestamp: "2026-01-01T00:00:00.000Z",
      type: "session_meta",
      payload: {
        id: "11111111-2222-3333-4444-555555555555",
        cwd: projectDir,
        model: "gpt-5",
      },
    }),
    JSON.stringify({
      timestamp: "2026-01-01T00:00:01.000Z",
      type: "response_item",
      payload: { type: "message", role: "developer", content: [{ type: "input_text", text: "<skills>" }] },
    }),
    JSON.stringify({
      timestamp: "2026-01-01T00:00:02.000Z",
      type: "response_item",
      payload: { type: "message", role: "user", content: [{ type: "input_text", text: "run the tests" }] },
    }),
    JSON.stringify({
      timestamp: "2026-01-01T00:00:03.000Z",
      type: "response_item",
      payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "running" }] },
    }),
  ].join("\n"),
);

process.env.CLAUDE_CONFIG_DIR = path.join(root, "claude");
process.env.CODEX_HOME = path.join(root, "codex");

const { listClaudeSessions, listCodexSessions, loadClaudeTranscript, loadCodexTranscript } =
  await import("./harness-sessions.js");

const claude = listClaudeSessions(projectDir, 10);
assert.equal(claude.length, 1);
assert.equal(claude[0].providerSessionId, "abc-123");
assert.equal(claude[0].title, "fix the bug please");
assert.equal(claude[0].model, "claude-sonnet");

const claudeTx = loadClaudeTranscript("abc-123", projectDir);
assert.equal(claudeTx.length, 2);
const editPart = claudeTx[1].parts.find((p) => p.type === "tool" && p.tool === "Edit");
assert.equal(editPart?.state?.output, "done", "tool_result merged into tool_use");
assert.equal(claudeTx[1].parts.some((p) => p.tool === "tool_result"), false);

const codex = listCodexSessions(projectDir, 10);
assert.equal(codex.length, 1);
assert.equal(codex[0].providerSessionId, "11111111-2222-3333-4444-555555555555");
assert.equal(codex[0].title, "run the tests");
assert.equal(codex[0].model, "gpt-5");

const codexTx = loadCodexTranscript("11111111-2222-3333-4444-555555555555");
assert.equal(codexTx.length, 2, "developer/system messages dropped");
assert.equal(codexTx[0].info.role, "user");
assert.equal(codexTx[0].parts[0].text, "run the tests");

assert.equal(listClaudeSessions("/home/dev/other", 10).length, 0);
assert.equal(listCodexSessions("/home/dev/other", 10).length, 0);

fs.rmSync(root, { recursive: true, force: true });
console.log("harness-sessions.check: ok");
