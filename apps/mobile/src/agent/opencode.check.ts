// Run: node_modules/.bin/tsx apps/mobile/src/agent/opencode.check.ts
import assert from "node:assert/strict";
import {
  appendDeltaIn,
  buildMentionParts,
  buildModelCatalog,
  collectSessionDiffs,
  contextUsed,
  extractLastTodos,
  formatElapsed,
  formatTokens,
  isSummarizing,
  lastTurnDuration,
  ocErrorMessage,
  toQuestion,
  turnStart,
  upsertInfoIn,
  upsertPartIn,
  type OcMessageEntry,
} from "./opencode";

const user: OcMessageEntry = {
  info: { id: "u", role: "user" },
  parts: [{ id: "pu", type: "text", text: "hi" }],
};

const a = upsertPartIn([user], "m", { id: "p1", type: "text", text: "wor" });
assert.equal(a.length, 2);
assert.equal(a[1].info.role, "assistant");
assert.equal(a[0], user);

const b = upsertPartIn(a, "m", { id: "p1", type: "text", text: "work" });
assert.equal(b[1].parts[0].text, "work");
assert.equal(upsertPartIn(b, "m", b[1].parts[0]), b);

const c = appendDeltaIn(b, "m", "p1", "text", "!")!;
assert.equal(c[1].parts[0].text, "work!");
assert.equal(appendDeltaIn(c, "m", "p1", "metadata", "x"), null);
assert.equal(appendDeltaIn(c, "m", "nope", "text", "x"), null);

const optimistic = [...c, { info: { id: "optimistic-1", role: "user" }, parts: [] }];
const d = upsertInfoIn(optimistic, { id: "u2", role: "user" });
assert.equal(d.some((m) => m.info.id === "optimistic-1"), false);

const withTodo: OcMessageEntry = {
  info: { id: "t", role: "assistant" },
  parts: [
    { id: "x", type: "tool", tool: "todowrite", state: { input: { todos: [{ content: "one" }] } } },
  ],
};
assert.deepEqual(extractLastTodos([withTodo]), [{ content: "one" }]);
assert.equal(extractLastTodos([user]), null);

assert.equal(ocErrorMessage({ name: "ApiError", data: { message: "boom" } }), "boom");
assert.equal(ocErrorMessage(null), null);

const q = toQuestion({ id: "q1", sessionID: "s", questions: [{ question: "ok?", options: [] }] });
assert.equal(q?.requestID, "q1");
assert.equal(q?.questions[0].custom, true);

const editMsg: OcMessageEntry = {
  info: { id: "e", role: "assistant" },
  parts: [
    {
      id: "t1",
      type: "tool",
      tool: "edit",
      state: {
        status: "completed",
        input: { filePath: "/r/a.ts" },
        metadata: { diff: "@@\n-old\n+new\n+more" },
      },
    },
  ],
};
const diffs = collectSessionDiffs([editMsg]);
assert.equal(diffs.length, 1);
assert.equal(diffs[0].file, "/r/a.ts");
assert.equal(diffs[0].additions, 2);
assert.equal(diffs[0].deletions, 1);

const mentions = buildMentionParts("fix @a.ts please", ["a.ts", "b.ts"], "/root/");
assert.equal(mentions.length, 1);
assert.equal(mentions[0].filename, "a.ts");
assert.equal(mentions[0].mime, "text/typescript");
assert.equal(buildMentionParts("x", ["a.ts"], null).length, 0);

const catalog = buildModelCatalog({
  connected: ["anthropic"],
  default: { anthropic: "claude" },
  all: [
    {
      id: "anthropic",
      name: "Anthropic",
      models: {
        claude: { name: "Claude", variants: { high: {}, low: {} } },
        old: { status: "deprecated" },
      },
    },
    { id: "openai", models: { gpt: {} } },
  ],
});
assert.equal(catalog.length, 1);
assert.equal(catalog[0].label, "anthropic/claude");
assert.equal(catalog[0].isDefault, true);
assert.deepEqual(catalog[0].variants, ["high", "low"]);

const done: OcMessageEntry = {
  info: { id: "a1", role: "assistant", time: { created: 100, completed: 200 } },
  parts: [],
};
assert.equal(turnStart([user, done]), undefined);
assert.equal(turnStart([done]), undefined);

const running: OcMessageEntry = {
  info: { id: "a2", role: "assistant", time: { created: 300 } },
  parts: [],
};
assert.equal(turnStart([user, running]), undefined);

const userEntry: OcMessageEntry = { info: { id: "u3", role: "user", time: { created: 400 } }, parts: [] };
assert.equal(turnStart([done, userEntry]), 400);
assert.equal(turnStart([]), undefined);

const longTask: OcMessageEntry[] = [
  { info: { id: "u6", role: "user", time: { created: 1_000 } }, parts: [] },
  { info: { id: "a6", role: "assistant", time: { created: 2_000, completed: 20_000 } }, parts: [] },
  { info: { id: "a7", role: "assistant", time: { created: 30_000, completed: 121_000 } }, parts: [] },
];
assert.equal(turnStart(longTask), 1_000);
assert.equal(lastTurnDuration(longTask), 120_000);
assert.equal(formatElapsed(120_000), "2m 00s");
assert.equal(formatElapsed(0), "0s");

const prompt: OcMessageEntry = { info: { id: "u4", role: "user", time: { created: 100 } }, parts: [] };
assert.equal(lastTurnDuration([prompt, done]), 100);
const idlePrompt: OcMessageEntry = { info: { id: "u5", role: "user", time: { created: 600 } }, parts: [] };
assert.equal(lastTurnDuration([prompt, done, idlePrompt]), 100);
assert.equal(lastTurnDuration([running]), undefined);
assert.equal(lastTurnDuration([]), undefined);

const ctxMsgs: OcMessageEntry[] = [
  { info: { id: "a1", role: "assistant", tokens: { total: 5000 }, modelID: "m1", providerID: "p1" }, parts: [] },
  {
    info: { id: "a2", role: "assistant", tokens: { total: 68210, input: 53534, cache: { read: 14336 } }, modelID: "m2", providerID: "p2" },
    parts: [],
  },
  { info: { id: "u9", role: "user" }, parts: [] },
  { info: { id: "a3", role: "assistant", tokens: { total: 0 } }, parts: [] },
];
assert.deepEqual(contextUsed(ctxMsgs), { tokens: 68210, modelID: "m2", providerID: "p2" });
assert.equal(contextUsed([]), null);
assert.equal(contextUsed([{ info: { id: "u", role: "user" }, parts: [] }]), null);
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
assert.equal(formatTokens(191_234), "191k");
assert.equal(formatTokens(65_934), "66k");
assert.equal(formatTokens(852), "852");

const withCtx = buildModelCatalog({
  connected: ["p"],
  all: [{ id: "p", models: { m: { limit: { context: 200000 } } } }],
});
assert.equal(withCtx[0].context, 200000);

console.log("opencode.check: ok");