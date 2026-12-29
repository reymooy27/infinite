// Run: node_modules/.bin/tsx server/lib/thread-runner.check.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { prisma } from "./prisma.js";
import { createThread, loadThreadMessages, getThread } from "./thread-store.js";
import { createRun, finishRun } from "./thread-runs.js";
import {
  executeThreadTurn,
  setThreadRunnerStreamForTests,
} from "./thread-runner.js";

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "infinite-runner-check-"));
const project = await prisma.project.create({
  data: {
    name: `runner-check-${Date.now()}`,
    directory,
    canvasData: { windows: [] },
  },
});

try {
  const thread = await createThread({
    scopeId: project.id,
    harnessId: "claude",
    title: "New task",
  });
  const run = createRun(thread.id);
  assert.ok(run);

  const seen: { captured: Record<string, unknown> | null } = { captured: null };
  setThreadRunnerStreamForTests(async (opts) => {
    seen.captured = {
      harness: opts.harness,
      prompt: opts.prompt,
      directory: opts.directory,
      mcpServers: opts.mcpServers,
    };
    opts.onEvent({ type: "session", sessionId: "session-123" });
    opts.onEvent({
      type: "message",
      sessionId: "session-123",
      role: "assistant",
      parts: [{ kind: "text", text: "working on it" }],
    });
    opts.onEvent({
      type: "permission",
      sessionId: "session-123",
      requestID: "perm-1",
      label: "Bash",
      detail: "ls",
    });
    opts.onEvent({
      type: "result",
      sessionId: "session-123",
      text: "final answer",
      isError: false,
    });
    return { exitCode: 0, stderr: "" };
  });

  const mcpServers = [
    {
      name: "infinite-orchestrator",
      command: "node",
      args: ["bridge.mjs"],
      env: { INFINITE_MCP_TOKEN: "tok" },
    },
  ];
  const events: Array<{ type: string; label?: string; detail?: string }> = [];
  const result = await executeThreadTurn(
    thread,
    run,
    { prompt: "hello", model: "claude-sonnet" },
    {
      mcpServers,
      onEvent: (event) =>
        events.push({
          type: event.type,
          label: "label" in event ? event.label : undefined,
          detail: "detail" in event ? event.detail : undefined,
        }),
    },
  );
  assert.equal(result.hadError, false);
  assert.equal(result.assistantText, "final answer");
  assert.equal(result.error, null);
  const captured = seen.captured;
  assert.ok(captured);
  assert.equal(captured.harness, "claude");
  assert.equal(captured.prompt, "hello");
  assert.equal(captured.directory, directory);
  assert.deepEqual(captured.mcpServers, mcpServers);
  const permissionEvent = events.find((event) => event.type === "permission");
  assert.equal(permissionEvent?.label, "Bash");
  assert.equal(permissionEvent?.detail, "ls");
  assert.ok(events.some((event) => event.type === "message"));
  assert.ok(events.some((event) => event.type === "result"));

  const stored = await getThread(thread.id);
  assert.equal(stored?.providerSessionId, "session-123");
  assert.equal(stored?.status, "idle");
  const messages = await loadThreadMessages(stored);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].info.role, "user");
  assert.equal(messages[1].info.role, "assistant");
  const assistantParts = messages[1].parts as Array<Record<string, unknown>>;
  assert.equal(assistantParts[0].text, "working on it");
} finally {
  setThreadRunnerStreamForTests(null);
  await prisma.agentThread.deleteMany({ where: { projectId: project.id } });
  await prisma.project.deleteMany({ where: { id: project.id } });
  fs.rmSync(directory, { recursive: true, force: true });
}

console.log("thread-runner.check: ok");
