import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import express from "express";
import threadsRouter from "../routes/threads.js";
import { continueThreadPrompt, stripThreadContext } from "./thread-context.js";
import { prisma } from "./prisma.js";
import { setThreadRunnerStreamForTests } from "./thread-runner.js";
import * as store from "./thread-store.js";

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "infinite-handoff-"));
const project = await prisma.project.create({
  data: { name: "handoff check", directory, canvasData: { windows: [] } },
});
process.env.OPENCODE_DB_PATH = path.join(directory, "opencode.db");
const db = new DatabaseSync(process.env.OPENCODE_DB_PATH);
db.exec(`
  CREATE TABLE session (id TEXT, title TEXT, directory TEXT, parent_id TEXT, agent TEXT,
    model TEXT, time_created INTEGER, time_updated INTEGER, time_archived INTEGER);
  CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
  CREATE TABLE part (id TEXT, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
`);
const sessionId = "ses_handoff_check";
db.prepare("INSERT INTO session VALUES (?, ?, ?, NULL, 'build', NULL, 1, 1, NULL)")
  .run(sessionId, "Existing conversation", directory);
db.prepare("INSERT INTO message VALUES ('original', ?, 1, ?)")
  .run(sessionId, JSON.stringify({ role: "user", time: { created: 1 } }));
db.prepare("INSERT INTO part VALUES ('original-text', 'original', ?, 1, ?)")
  .run(sessionId, JSON.stringify({ type: "text", text: "The project codename is Juniper." }));
db.close();

const server = express().use(express.json(), threadsRouter).listen(0, "127.0.0.1");
await once(server, "listening");
const address = server.address();
assert.ok(address && typeof address === "object");
const base = `http://127.0.0.1:${address.port}`;
async function post(route: string, input: object) {
  const response = await fetch(base + route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const body = await response.text();
  assert.ok(response.ok, body);
  return body;
}

try {
  const [thread] = await store.listThreads(project.id);
  assert.equal(thread.providerSessionId, sessionId);
  const history = await store.loadThreadMessages(thread);
  assert.equal(history.length, 1);

  const switchRoute = `/projects/${project.id}/threads/switch`;
  const switched = JSON.parse(await post(switchRoute, {
    openCodeSessionId: sessionId,
    harnessId: "codex",
  })) as store.ThreadDto;
  assert.equal(switched.id, thread.id);
  assert.equal(switched.title, thread.title);
  assert.equal(switched.providerSessionId, null);
  assert.deepEqual(await store.loadThreadMessages(switched), history);
  assert.equal((await store.listThreads(project.id)).length, 1);
  assert.ok((await store.archivedProviderSessions(project.id, "opencode")).has("ses_handoff_check"));

  const seen: Array<{ resume?: string; prompt: string }> = [];
  setThreadRunnerStreamForTests(async ({ harness, resume, prompt, onEvent }) => {
    assert.equal(harness, "codex");
    seen.push({ resume, prompt });
    onEvent({ type: "session", sessionId: "codex-handoff-check" });
    onEvent({
      type: "message", role: "assistant", sessionId: "codex-handoff-check",
      parts: [{ kind: "text", text: "Juniper." }],
    });
    return { exitCode: 0, stderr: "" };
  });
  for (const prompt of ["Which codename?", "Use it."]) {
    const stream = await post(`/threads/${thread.id}/run`, { prompt, harnessId: "codex" });
    assert.match(stream, /"type":"message"/);
    assert.match(stream, /\[DONE\]/);
  }
  assert.equal(seen[0].resume, undefined);
  assert.match(seen[0].prompt, /Juniper/);
  assert.match(seen[0].prompt, /Which codename\?$/);
  assert.deepEqual(seen[1], { resume: "codex-handoff-check", prompt: "Use it." });

  const current = await store.getThread(thread.id);
  assert.ok(current);
  const transcript = await store.loadThreadMessages(current);
  assert.equal(transcript.length, 5);
  assert.deepEqual(transcript[0], history[0]);
  assert.equal((transcript[1].parts[0] as { text: string }).text, "Which codename?");
  const back = JSON.parse(await post(switchRoute, {
    threadId: thread.id,
    harnessId: "opencode",
  })) as store.ThreadDto;
  assert.equal(back.id, thread.id);
  assert.equal(back.providerSessionId, null);
  assert.deepEqual(await store.loadThreadMessages(back), transcript);
  const openCodePrompt = continueThreadPrompt(await store.priorThreadMessages(back.id), "Continue here.");
  assert.match(openCodePrompt, /Juniper/);
  assert.equal(stripThreadContext(openCodePrompt), "Continue here.");
} finally {
  server.close();
  setThreadRunnerStreamForTests(null);
  await prisma.archivedThreadSession.deleteMany({ where: { projectId: project.id } });
  await prisma.agentThread.deleteMany({ where: { projectId: project.id } });
  await prisma.project.delete({ where: { id: project.id } });
  fs.rmSync(directory, { recursive: true, force: true });
}
