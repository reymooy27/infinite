import assert from "node:assert/strict";
import {
  buildSessionSummaries,
  buildTranscript,
  normalizeDir,
  resolveOpencodeDbPath,
  escapeLike,
  snippetOf,
} from "../../.server-build/lib/opencodeDb.js";

const j = (o) => JSON.stringify(o);

assert.equal(normalizeDir("/a/b/"), "/a/b");
assert.equal(normalizeDir("/a/b"), "/a/b");

assert.equal(resolveOpencodeDbPath({ OPENCODE_DB_PATH: "/x/o.db" }), "/x/o.db");
assert.ok(
  resolveOpencodeDbPath({ XDG_DATA_HOME: "/data" }).endsWith("/data/opencode/opencode.db"),
  "xdg default",
);

const summaries = buildSessionSummaries([
  {
    id: "s1",
    title: "Hello",
    directory: "/p/",
    parent_id: null,
    agent: "build",
    model: j({ id: "m" }),
    time_created: 1,
    time_updated: 2,
  },
]);
assert.deepEqual(summaries[0], {
  id: "s1",
  title: "Hello",
  directory: "/p/",
  parentID: null,
  agent: "build",
  model: '{"id":"m"}',
  created: 1,
  updated: 2,
});

const entries = buildTranscript(
  [
    { id: "m1", data: j({ role: "user", time: { created: 1 } }) },
    { id: "m2", data: j({ role: "assistant" }) },
    { id: "m3", data: "{ not json" },
  ],
  [
    { id: "p1", message_id: "m1", data: j({ type: "text", text: "hi" }) },
    { id: "p2", message_id: "m1", data: j({ type: "tool", tool: "bash" }) },
    { id: "p3", message_id: "m2", data: j({ type: "text", text: "yo" }) },
    { id: "p9", message_id: "unknown", data: j({ type: "text" }) },
    { id: "p8", message_id: "m1", data: "nope" },
  ],
);
assert.equal(entries.length, 2, "bad-json message skipped");
assert.equal(entries[0].info.id, "m1");
assert.equal(entries[0].info.role, "user");
assert.deepEqual(
  entries[0].parts.map((p) => p.id),
  ["p1", "p2"],
  "parts grouped in order, orphan + bad skipped",
);
assert.equal(entries[1].parts[0].id, "p3");
assert.equal(entries[1].parts[0].text, "yo");

assert.equal(escapeLike("50%_a\\b"), "50\\%\\_a\\\\b");
assert.equal(
  snippetOf(JSON.stringify({ type: "text", text: "hello world" }), "world"),
  "hello world",
);
assert.equal(snippetOf(JSON.stringify({ type: "tool", tool: "bash" }), "x"), null);
const longSnippet = snippetOf(JSON.stringify({ type: "text", text: `${"a".repeat(300)}needle` }), "needle");
assert.ok(longSnippet.startsWith("…") && longSnippet.includes("needle"), "snippet windows the match");

console.log("opencodeDb.check: OK");
