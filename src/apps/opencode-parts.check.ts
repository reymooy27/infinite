// Run: node_modules/.bin/tsx src/apps/opencode-parts.check.ts
import assert from "node:assert/strict";
import {
  appendDeltaIn,
  buildMentionParts,
  collectSessionDiffs,
  contextUsed,
  extractLastTodos,
  FILE_PATH_RE,
  historyStep,
  isSummarizing,
  lastTurnDuration,
  ocErrorMessage,
  turnStart,
  upsertInfoIn,
  upsertPartIn,
  type OcMessageEntry,
} from "./opencode-parts";

const userMsg: OcMessageEntry = {
  info: { id: "msg_u", role: "user" },
  parts: [{ id: "p_u", type: "text", text: "hello" }],
};
const base: OcMessageEntry[] = [userMsg];

// upsertPartIn: unknown message creates assistant placeholder, refs shared elsewhere
const p1 = { id: "p_a", type: "text", text: "wor" };
const s1 = upsertPartIn(base, "msg_a", p1);
assert.equal(s1.length, 2);
assert.equal(s1[0], userMsg);
assert.equal(s1[1].info.role, "assistant");

// upsertPartIn: replace by id keeps other parts by reference, idempotent on same ref
const p2 = { id: "p_b", type: "text", text: "ld" };
const s2 = upsertPartIn(s1, "msg_a", p2);
const s2b = upsertPartIn(s2, "msg_a", p1);
assert.equal(s2b[1].parts[0], p1);
assert.equal(upsertPartIn(s2b, "msg_a", p1), s2b);

// appendDeltaIn: appends, non-text/unknown → null (fallback trigger)
const s3 = appendDeltaIn(s2, "msg_a", "p_a", "text", "k!")!;
assert.equal(s3[1].parts[0].text, "work!");
assert.equal(s3[0], userMsg);
assert.equal(appendDeltaIn(s3, "msg_a", "p_a", "metadata", "x"), null);
assert.equal(appendDeltaIn(s3, "nope", "p_a", "text", "x"), null);
assert.equal(appendDeltaIn(s3, "msg_a", "nope", "text", "x"), null);

// upsertInfoIn: placeholder merged (parts kept), completed flips busy off
const s4 = upsertInfoIn(s3, { id: "msg_a", role: "assistant", time: { created: 1, completed: 2 } });
assert.equal(s4[1].parts, s3[1].parts);
assert.equal(s4[1].info.time?.completed, 2);

// upsertInfoIn: real user message drops the optimistic entry
const withOptimistic = [...s4, { info: { id: `optimistic-1`, role: "user" }, parts: [] }];
const s5 = upsertInfoIn(withOptimistic, { id: "msg_u2", role: "user", time: { created: 3 } });
assert.ok(!s5.some((m) => m.info.id.startsWith("optimistic-")));
assert.equal(s5.length, 3);

// extractLastTodos: last todowrite wins, other tools ignored, none → null
const mkTodos = (a: string, b: string): OcMessageEntry => ({
  info: { id: `m_${a}`, role: "assistant" },
  parts: [
    { id: `t_${a}`, type: "tool", tool: "todowrite", state: { status: "completed", input: { todos: [{ content: a }, { content: b }] } } },
  ],
});
const history: OcMessageEntry[] = [
  mkTodos("first", "one"),
  { info: { id: "m_edit", role: "assistant" }, parts: [{ id: "t_e", type: "tool", tool: "edit", state: { status: "completed" } }] },
  mkTodos("second", "two"),
];
assert.deepEqual(extractLastTodos(history), [{ content: "second" }, { content: "two" }]);
assert.equal(extractLastTodos([history[1]]), null);
assert.deepEqual(extractLastTodos([{ info: { id: "x", role: "assistant" }, parts: [{ id: "t", type: "tool", tool: "todowrite", state: { status: "completed" } }] }]), []);

// buildMentionParts: only tracked paths still present as @tokens; file:// url,
// ext-based mime, empty root → nothing
const parts = buildMentionParts(
  "fix @src/a.ts and bye",
  ["src/a.ts", "gone.ts"],
  "/home/dev/proj/",
);
assert.equal(parts.length, 1);
assert.equal(parts[0].url.replace(/%2F/g, "/"), "file:///home/dev/proj/src/a.ts");
assert.equal(parts[0].filename, "src/a.ts");
assert.equal(parts[0].mime, "text/typescript");
assert.deepEqual(buildMentionParts("hello", ["src/a.ts"], ""), []);

// collectSessionDiffs: groups edit/write parts per file in order, survives
// commits (pure message data), counts +/-, synthesizes patch without metadata
const editPart = (id: string, tool: string, input: unknown, diff?: string): OcMessageEntry => ({
  info: { id: `m_${id}`, role: "assistant" },
  parts: [
    {
      id: `p_${id}`,
      type: "tool",
      tool,
      state: { status: "completed", input, metadata: diff ? { diff } : undefined },
    },
  ],
});
const diffs = collectSessionDiffs([
  editPart("1", "edit", { path: "a.ts", oldString: "x", newString: "y" }, "--- a/a.ts\n+++ b/a.ts\n-x\n+y"),
  editPart("2", "bash", { command: "git commit -am x" }),
  editPart("3", "write", { path: "b.ts", content: "line1\nline2" }),
  editPart("4", "edit", { filePath: "a.ts", oldString: "y", newString: "z" }, "-y\n+z"),
  { info: { id: "m_5", role: "assistant" }, parts: [{ id: "p_5", type: "tool", tool: "edit", state: { status: "running", input: { path: "c.ts" } } }] },
]);
assert.deepEqual(diffs.map((d) => d.file), ["a.ts", "b.ts"]);
assert.equal(diffs[0].edits.length, 2);
assert.equal(diffs[0].additions, 2);
assert.equal(diffs[0].deletions, 2);
assert.ok(diffs[1].edits[0].patch.includes("+line1"));
assert.deepEqual(collectSessionDiffs([]), []);

// ocErrorMessage: opencode ApiError/abort shapes → readable text; junk → null
assert.equal(ocErrorMessage({ name: "ApiError", data: { message: "Request timed out" } }), "Request timed out");
assert.equal(ocErrorMessage({ name: "MessageAbortedError" }), "MessageAbortedError");
assert.equal(ocErrorMessage("boom"), null);
assert.equal(ocErrorMessage(undefined), null);

// FILE_PATH_RE: real file paths match, prose/dirs/URLs do not
assert.ok(FILE_PATH_RE.test("src/apps/AgentChat.tsx"));
assert.ok(FILE_PATH_RE.test("./package.json"));
assert.ok(FILE_PATH_RE.test("opencode-parts.ts"));
assert.ok(FILE_PATH_RE.test("server/prisma/schema.prisma"));
assert.ok(!FILE_PATH_RE.test("v1.2"));
assert.ok(!FILE_PATH_RE.test("example.com"));
assert.ok(!FILE_PATH_RE.test("just prose here"));
assert.ok(!FILE_PATH_RE.test("src/apps/"));
assert.ok(!FILE_PATH_RE.test("README.docx"));

// historyStep: ArrowUp (-1) walks older, ArrowDown (+1) newer, draft at index len
const hist = ["one", "two", "three"];
const len = hist.length;
assert.equal(historyStep([], len, -1, "draft"), null); // empty history no-op
assert.equal(historyStep(hist, len, 1, "draft"), null); // ArrowDown at newest
assert.deepEqual(historyStep(hist, len, -1, "draft"), { value: "three", cursor: 2 });
assert.deepEqual(historyStep(hist, 2, -1, "draft"), { value: "two", cursor: 1 });
assert.deepEqual(historyStep(hist, 1, -1, "draft"), { value: "one", cursor: 0 });
assert.equal(historyStep(hist, 0, -1, "draft"), null); // ArrowUp at oldest
assert.deepEqual(historyStep(hist, 0, 1, "draft"), { value: "two", cursor: 1 });
assert.deepEqual(historyStep(hist, 1, 1, "draft"), { value: "three", cursor: 2 });
assert.deepEqual(historyStep(hist, 2, 1, "draft"), { value: "draft", cursor: 3 });
assert.equal(historyStep(hist, len, 1, "draft"), null);

// turnStart / lastTurnDuration: live turn anchors on the in-flight reply, the
// finished total spans the prompt that started it, trailing idle prompt ignored
const finishedTurn: OcMessageEntry[] = [
  { info: { id: "u1", role: "user", time: { created: 100 } }, parts: [] },
  { info: { id: "a1", role: "assistant", time: { created: 150, completed: 400 } }, parts: [] },
];
assert.equal(turnStart(finishedTurn), 100);
assert.equal(lastTurnDuration(finishedTurn), 300);
const runningTurn: OcMessageEntry[] = [
  ...finishedTurn,
  { info: { id: "u2", role: "user", time: { created: 500 } }, parts: [] },
  { info: { id: "a2", role: "assistant", time: { created: 520 } }, parts: [] },
  { info: { id: "a3", role: "assistant", time: { created: 700, completed: 900 } }, parts: [] },
];
assert.equal(turnStart(runningTurn), 500);
assert.equal(lastTurnDuration(runningTurn), 400);
assert.equal(
  lastTurnDuration([...finishedTurn, { info: { id: "u3", role: "user", time: { created: 600 } }, parts: [] }]),
  300,
);
assert.equal(turnStart([]), undefined);
assert.equal(turnStart([{ info: { id: "a0", role: "assistant", time: { created: 1 } }, parts: [] }]), undefined);
assert.equal(lastTurnDuration([{ info: { id: "a0", role: "assistant" }, parts: [] }]), undefined);

// 2-minute turn across several rounds: start stays on the prompt, total spans all rounds
const longTask: OcMessageEntry[] = [
  { info: { id: "u6", role: "user", time: { created: 1_000 } }, parts: [] },
  { info: { id: "a6", role: "assistant", time: { created: 2_000, completed: 20_000 } }, parts: [] },
  { info: { id: "a7", role: "assistant", time: { created: 30_000, completed: 121_000 } }, parts: [] },
];
assert.equal(turnStart(longTask), 1_000);
assert.equal(lastTurnDuration(longTask), 120_000);

// contextUsed: latest assistant tokens.total wins (with its model), zeros and
// trailing user/optimistic entries ignored, none at all → null
const ctxMsgs: OcMessageEntry[] = [
  { info: { id: "a1", role: "assistant", tokens: { total: 5000 }, modelID: "m1", providerID: "p1" }, parts: [] },
  {
    info: {
      id: "a2",
      role: "assistant",
      tokens: { total: 68210, input: 53534, output: 240, cache: { read: 14336 } },
      modelID: "m2",
      providerID: "p2",
    },
    parts: [],
  },
  { info: { id: "u1", role: "user" }, parts: [] },
  { info: { id: "a3", role: "assistant", tokens: { total: 0 } }, parts: [] },
];
assert.deepEqual(contextUsed(ctxMsgs), { tokens: 68210, modelID: "m2", providerID: "p2" });
assert.equal(contextUsed([]), null);
assert.equal(contextUsed([{ info: { id: "u", role: "user" }, parts: [] }]), null);

// isSummarizing: in-flight assistant summary true; completed or normal → false
assert.equal(
  isSummarizing([{ info: { id: "s", role: "assistant", summary: true, time: { created: 1 } }, parts: [] }]),
  true,
);
assert.equal(
  isSummarizing([{ info: { id: "s", role: "assistant", summary: true, time: { created: 1, completed: 2 } }, parts: [] }]),
  false,
);
assert.equal(isSummarizing([{ info: { id: "a", role: "assistant", time: { created: 1 } }, parts: [] }]), false);
assert.equal(isSummarizing([]), false);

console.log("opencode-parts: all checks passed");
