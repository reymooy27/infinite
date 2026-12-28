import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import {
  listSessions,
  loadTranscript,
  searchSessions,
  snippetOf,
} from "./opencodeDb.js";

const require = createRequire(import.meta.url);
const Database = require("better-sqlite3") as new (filename: string) => {
  exec(sql: string): void;
  prepare(sql: string): { run(...params: unknown[]): unknown };
  close(): void;
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-db-v2-"));
const dbPath = path.join(dir, "opencode.db");
const prevDbPath = process.env.OPENCODE_DB_PATH;
process.env.OPENCODE_DB_PATH = dbPath;

const j = (o: unknown) => JSON.stringify(o);
const db = new Database(dbPath);
db.exec(`
  CREATE TABLE session_v2 (
    id TEXT PRIMARY KEY,
    project_id TEXT,
    directory TEXT,
    parent_id TEXT,
    title TEXT,
    agent TEXT,
    model TEXT,
    time_created INTEGER,
    time_updated INTEGER,
    time_archived INTEGER
  );
  CREATE TABLE session_message (
    id TEXT PRIMARY KEY,
    session_id TEXT,
    type TEXT,
    seq INTEGER,
    time_created INTEGER,
    time_updated INTEGER,
    data TEXT
  );
  CREATE TABLE session_part (
    message_id TEXT,
    session_id TEXT,
    ordinal INTEGER,
    type TEXT,
    call_id TEXT,
    time_created INTEGER,
    time_updated INTEGER,
    data TEXT
  );
  CREATE TABLE session (
    id TEXT PRIMARY KEY,
    title TEXT,
    directory TEXT,
    parent_id TEXT,
    agent TEXT,
    model TEXT,
    time_created INTEGER,
    time_updated INTEGER,
    time_archived INTEGER
  );
  CREATE TABLE message (
    id TEXT PRIMARY KEY,
    session_id TEXT,
    time_created INTEGER,
    data TEXT
  );
  CREATE TABLE part (
    id TEXT PRIMARY KEY,
    message_id TEXT,
    session_id TEXT,
    time_created INTEGER,
    data TEXT
  );
`);

const insertSession = db.prepare(
  `INSERT INTO session_v2
     (id, directory, parent_id, title, agent, model, time_created, time_updated, time_archived)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
);
insertSession.run(
  "s1",
  "/proj/",
  null,
  "Hello world",
  "build",
  j({ id: "model-x", providerID: "prov" }),
  100,
  300,
  null,
);
insertSession.run(
  "s2",
  "/proj",
  "s1",
  "Child task",
  "build",
  null,
  110,
  200,
  null,
);
insertSession.run("s3", "/proj", null, "Archived", null, null, 50, 50, 999);
insertSession.run("s4", "/proj", null, "Fallback session", null, null, 70, 150, null);
insertSession.run("s5", "/other", null, "Other dir", null, null, 80, 400, null);

const insertMessage = db.prepare(
  `INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data)
   VALUES (?, ?, ?, ?, ?, ?, ?)`,
);
insertMessage.run(
  "m1",
  "s1",
  "user",
  1,
  110,
  110,
  j({
    time: { created: 110 },
    text: "Please find needle in this message",
    files: [
      { data: "AA", mime: "text/plain", name: "notes.txt", source: { type: "inline" } },
    ],
  }),
);
insertMessage.run(
  "m2",
  "s1",
  "assistant",
  2,
  120,
  130,
  j({
    time: { created: 120, completed: 130 },
    model: { id: "model-x", providerID: "prov" },
    tokens: { input: 5, output: 7, reasoning: 1, cache: { read: 2, write: 0 } },
    content: [
      { type: "reasoning", text: "think" },
      { type: "text", text: "answer needle" },
      {
        type: "tool",
        id: "call_1",
        name: "shell",
        state: {
          status: "completed",
          input: { command: "echo hi" },
          content: [{ type: "text", text: "hi" }],
          metadata: { diff: "@@ -1 +1 @@" },
        },
        time: { created: 121, completed: 122 },
      },
    ],
  }),
);
insertMessage.run(
  "m3",
  "s1",
  "compaction",
  3,
  140,
  140,
  j({ status: "completed", reason: "manual", summary: "compacted", time: { created: 140 } }),
);
insertMessage.run(
  "m4",
  "s1",
  "idle",
  4,
  150,
  150,
  j({ type: "idle", time: { created: 150 }, outcome: "succeeded" }),
);
insertMessage.run(
  "m5",
  "s1",
  "system",
  5,
  150,
  150,
  j({ type: "system", time: { created: 150 }, text: "system prompt" }),
);

db.prepare(`INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
  "m2b",
  "s2",
  "user",
  1,
  111,
  111,
  j({ time: { created: 111 }, text: "child prompt" }),
);

// Session with legacy-only messages falls back to the v1 tables.
db.prepare(`INSERT INTO message (id, session_id, time_created, data) VALUES (?, ?, ?, ?)`).run(
  "legacy_u1",
  "s4",
  10,
  j({ role: "user", time: { created: 10 } }),
);
db.prepare(`INSERT INTO message (id, session_id, time_created, data) VALUES (?, ?, ?, ?)`).run(
  "legacy_a1",
  "s4",
  20,
  j({ role: "assistant", time: { created: 20 } }),
);
const insertPart = db.prepare(
  `INSERT INTO part (id, message_id, session_id, time_created, data) VALUES (?, ?, ?, ?, ?)`,
);
insertPart.run("legacy_p1", "legacy_u1", "s4", 10, j({ type: "text", text: "legacy text" }));
insertPart.run("legacy_p2", "legacy_a1", "s4", 20, j({ type: "text", text: "legacy answer" }));

try {
  // listSessions reads session_v2, excludes archived + other dirs by default.
  assert.deepEqual(
    listSessions("/proj").map((s) => s.id),
    ["s1", "s2", "s4"],
  );
  assert.deepEqual(
    listSessions("/proj/", { excludeSubagents: true }).map((s) => s.id),
    ["s1", "s4"],
  );
  assert.deepEqual(
    listSessions("/proj", { includeArchived: true }).map((s) => s.id),
    ["s1", "s2", "s4", "s3"],
  );
  assert.deepEqual(
    listSessions("/other").map((s) => s.id),
    ["s5"],
  );
  const summary = listSessions("/proj")[0];
  assert.equal(summary.title, "Hello world");
  assert.equal(summary.directory, "/proj/");
  assert.equal(summary.parentID, null);
  assert.equal(summary.agent, "build");
  assert.equal(summary.model, j({ id: "model-x", providerID: "prov" }));
  assert.equal(summary.created, 100);
  assert.equal(summary.updated, 300);

  // searchSessions matches v2 message data + titles, not archived/other dirs.
  const needleHits = searchSessions("/proj", "needle");
  assert.deepEqual(
    needleHits.map((s) => s.id),
    ["s1"],
  );
  assert.ok(needleHits[0].snippet?.includes("needle"), "snippet from v2 message");
  const titleHits = searchSessions("/proj", "Hello");
  assert.deepEqual(
    titleHits.map((s) => s.id),
    ["s1"],
  );
  assert.equal(titleHits[0].snippet, null);
  const childHits = searchSessions("/proj", "Child");
  assert.deepEqual(
    childHits.map((s) => s.id),
    ["s2"],
  );
  assert.ok(childHits[0].snippet?.includes("child prompt"), "snippet from child message");
  assert.deepEqual(searchSessions("/proj", "needle", { excludeSubagents: true }).map((s) => s.id), ["s1"]);
  assert.deepEqual(searchSessions("/proj", "n"), [], "short queries ignored");
  assert.deepEqual(searchSessions("/proj", "Archived"), [], "archived excluded");

  // snippetOf understands v2 assistant content arrays/tool state content.
  const toolSnippet = snippetOf(
    j({ content: [{ type: "tool", state: { content: [{ type: "text", text: "tool output needle" }] } }] }),
    "needle",
  );
  assert.equal(toolSnippet, "tool output needle");

  // loadTranscript translates v2 rows: user files/text, assistant parts,
  // compaction marker; idle + system rows are skipped.
  const transcript = loadTranscript("s1");
  assert.equal(transcript.length, 3);
  assert.equal(transcript[0].info.id, "m1");
  assert.equal(transcript[0].info.role, "user");
  assert.equal(transcript[1].info.id, "m2");
  assert.equal(transcript[1].info.role, "assistant");
  assert.equal(transcript[2].info.id, "m3");
  assert.equal(transcript[2].info.summary, true);

  const userParts = transcript[0].parts;
  assert.deepEqual(
    userParts.map((p) => p.type),
    ["file", "text"],
  );
  assert.equal(userParts[0].filename, "notes.txt");
  assert.equal(userParts[0].url, "data:text/plain;base64,AA");
  assert.equal(userParts[1].text, "Please find needle in this message");

  const assistantParts = transcript[1].parts;
  assert.deepEqual(
    assistantParts.map((p) => [p.id, p.type]),
    [
      ["m2:reasoning:0", "reasoning"],
      ["m2:text:0", "text"],
      ["call_1", "tool"],
    ],
  );
  assert.equal(assistantParts[0].text, "think");
  assert.equal(assistantParts[1].text, "answer needle");
  const tool = assistantParts[2] as unknown as {
    state: { status: string; output?: string; metadata?: { diff?: string } };
  };
  assert.equal(tool.state.status, "completed");
  assert.equal(tool.state.output, "hi");
  assert.equal(tool.state.metadata?.diff, "@@ -1 +1 @@");
  assert.deepEqual(transcript[1].info.tokens, {
    total: 15,
    input: 5,
    output: 7,
    reasoning: 1,
    cache: { read: 2, write: 0 },
  });
  assert.deepEqual(transcript[2].parts, [
    { id: "m3:compaction", messageID: "m3", type: "compaction", auto: false },
  ]);

  // Legacy fallback when a session has no v2 message rows.
  const legacy = loadTranscript("s4");
  assert.equal(legacy.length, 2);
  assert.equal(legacy[0].info.id, "legacy_u1");
  assert.deepEqual(
    legacy[0].parts.map((p) => [p.id, p.text]),
    [["legacy_p1", "legacy text"]],
  );
  assert.equal(legacy[1].parts[0].id, "legacy_p2");
  assert.equal(legacy[1].parts[0].text, "legacy answer");

  console.log("opencodeDb-v2.check: OK");
} finally {
  db.close();
  if (prevDbPath === undefined) delete process.env.OPENCODE_DB_PATH;
  else process.env.OPENCODE_DB_PATH = prevDbPath;
  fs.rmSync(dir, { recursive: true, force: true });
}
