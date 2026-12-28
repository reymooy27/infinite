import assert from "node:assert/strict";
import {
  basicAuthHeader,
  buildFormAnswer,
  buildV2CommandRequest,
  buildV2PromptRequest,
  createV2StreamState,
  formToV1Question,
  isPermissionReply,
  modelRefFromProviderModel,
  normalizeModelRef,
  parseModelLabel,
  promptResponseToV1Entry,
  toV1Commands,
  toV1Config,
  toV1FilePaths,
  toV1ProviderCatalog,
  toV1Session,
  toV1StatusMap,
  translateV2Event,
  translateV2Messages,
} from "./opencode-v2.js";

const j = (o: unknown) => JSON.stringify(o);

// --- auth / model refs -----------------------------------------------------
assert.equal(
  basicAuthHeader("secret"),
  `Basic ${Buffer.from("opencode:secret", "utf8").toString("base64")}`,
);
assert.deepEqual(normalizeModelRef({ providerID: "p", modelID: "m" }), {
  id: "m",
  providerID: "p",
});
assert.deepEqual(normalizeModelRef(j({ providerID: "p", id: "m", variant: "high" })), {
  id: "m",
  providerID: "p",
  variant: "high",
});
assert.equal(normalizeModelRef({ providerID: "p" }), undefined);
assert.equal(normalizeModelRef("not json"), undefined);

assert.deepEqual(parseModelLabel("openrouter/tencent/hy4.1-flash:tee#high"), {
  id: "tencent/hy4.1-flash:tee",
  providerID: "openrouter",
  variant: "high",
});
assert.deepEqual(parseModelLabel("opencode/deepseek"), {
  id: "deepseek",
  providerID: "opencode",
});
assert.equal(parseModelLabel("no-slash"), undefined);
assert.equal(parseModelLabel(""), undefined);

// --- model catalog ---------------------------------------------------------
const catalog = toV1ProviderCatalog(
  [
    {
      id: "z/model1",
      modelID: "model1",
      providerID: "p1",
      name: "Model 1",
      status: "active",
      enabled: true,
      limit: { context: 128000 },
      capabilities: { tools: true },
      variants: [
        { id: "high", settings: { reasoning: { effort: "high" } } },
        { id: "none", settings: {} },
      ],
    },
    {
      id: "p1/dep",
      modelID: "dep",
      providerID: "p1",
      status: "deprecated",
      enabled: true,
    },
    { id: "p2/off", modelID: "off", providerID: "p2", enabled: false },
    { modelID: "orphan", providerID: "p3" },
  ],
  [
    { id: "p1", name: "Provider One" },
    { id: "p2", name: "Provider Two" },
    { id: "p3", name: "Provider Three" },
  ],
  { id: "m", modelID: "model1", providerID: "p1" },
);
assert.deepEqual(
  catalog.all.map((p) => p.id),
  ["p1", "p3"],
);
assert.deepEqual(catalog.connected, ["p1", "p3"]);
assert.deepEqual(catalog.default, { p1: "model1" });
const p1 = catalog.all[0];
assert.equal(p1.name, "Provider One");
assert.deepEqual(p1.models.model1, {
  name: "Model 1",
  status: "active",
  limit: { context: 128000 },
  capabilities: { toolcall: true },
  variants: { high: { reasoning: { effort: "high" } }, none: {} },
});
assert.equal(p1.models.dep.status, "deprecated");
assert.equal(catalog.all[1].id, "p3");

assert.deepEqual(
  toV1Config({ id: "deepseek", modelID: "deepseek", providerID: "memkernel" }),
  { model: "memkernel/deepseek" },
);
assert.deepEqual(toV1Config({}), {});

assert.deepEqual(
  toV1Commands([
    { name: "review", description: "Review changes" },
    { name: "init" },
    { description: "missing name" },
  ]),
  [{ name: "review", description: "Review changes" }, { name: "init" }],
);

assert.deepEqual(
  toV1FilePaths(
    [
      { path: "src/a.ts", type: "file" },
      { path: "src", type: "dir" },
      { path: "src/b.ts" },
      { path: "src/c.ts", type: "file" },
    ],
    2,
  ),
  ["src/a.ts", "src/b.ts"],
);

// --- sessions / status -----------------------------------------------------
assert.deepEqual(
  toV1Session({
    id: "ses_1",
    title: "Hi",
    location: { directory: "/work/proj" },
    model: j({ id: "m", providerID: "p", variant: "high" }),
  }),
  {
    id: "ses_1",
    title: "Hi",
    location: { directory: "/work/proj" },
    directory: "/work/proj",
    model: { id: "m", providerID: "p", variant: "high" },
  },
);
const noModel = toV1Session({ id: "ses_2", location: { directory: "/x" } });
assert.equal("model" in noModel, false);

assert.deepEqual(
  toV1StatusMap({ data: { ses_1: { type: "running" }, ses_2: {} } }),
  { ses_1: { type: "busy" }, ses_2: { type: "busy" } },
);
assert.deepEqual(toV1StatusMap({ data: {} }), {});

// --- messages / parts ------------------------------------------------------
const translated = translateV2Messages([
  {
    id: "msg_u1",
    type: "user",
    time: { created: 10 },
    text: "hello",
    files: [
      {
        data: "AAA",
        mime: "image/png",
        name: "shot.png",
        source: { type: "inline" },
      },
    ],
  },
  {
    id: "msg_a1",
    type: "assistant",
    time: { created: 20, completed: 30 },
    model: { id: "model-x", providerID: "prov" },
    tokens: { input: 10, output: 5, reasoning: 2, cache: { read: 3, write: 1 } },
    content: [
      { type: "reasoning", text: "thinking" },
      { type: "text", text: "answer" },
      {
        type: "tool",
        id: "call_1",
        name: "edit",
        time: { created: 100, ran: 101, completed: 102 },
        state: {
          status: "completed",
          input: { filePath: "src/a.ts", oldString: "a", newString: "b" },
          content: [{ type: "text", text: "edited" }],
          metadata: { diff: "@@ -1 +1 @@\n-a\n+b" },
        },
      },
      {
        type: "tool",
        id: "call_2",
        name: "shell",
        state: {
          status: "error",
          input: { command: "false" },
          content: [{ type: "text", text: "bad" }],
          error: { type: "ToolError", message: "boom" },
        },
      },
    ],
  },
  {
    id: "msg_c1",
    type: "compaction",
    status: "running",
    reason: "auto",
    time: { created: 40 },
  },
  {
    id: "msg_c2",
    type: "compaction",
    status: "completed",
    reason: "manual",
    time: { created: 50 },
  },
  { id: "msg_idle", type: "idle", time: { created: 60 } },
  { id: "msg_sys", type: "system", text: "ignored" },
]);

assert.equal(translated.length, 4, "only user/assistant/compaction translated");

const userEntry = translated[0];
assert.deepEqual(
  (userEntry.info as Record<string, unknown>).id,
  "msg_u1",
);
assert.equal((userEntry.info as Record<string, unknown>).role, "user");
const userParts = userEntry.parts as Array<Record<string, unknown>>;
assert.equal(userParts.length, 2);
assert.deepEqual(userParts[0], {
  id: "msg_u1:file:0",
  messageID: "msg_u1",
  type: "file",
  mime: "image/png",
  filename: "shot.png",
  url: "data:image/png;base64,AAA",
});
assert.deepEqual(userParts[1], {
  id: "msg_u1:text:0",
  messageID: "msg_u1",
  type: "text",
  text: "hello",
});

const assistant = translated[1];
assert.deepEqual(assistant.info, {
  id: "msg_a1",
  role: "assistant",
  time: { created: 20, completed: 30 },
  modelID: "model-x",
  providerID: "prov",
  tokens: {
    total: 21,
    input: 10,
    output: 5,
    reasoning: 2,
    cache: { read: 3, write: 1 },
  },
});
const aParts = assistant.parts as Array<Record<string, unknown>>;
assert.deepEqual(
  aParts.map((p) => [p.id, p.type]),
  [
    ["msg_a1:reasoning:0", "reasoning"],
    ["msg_a1:text:0", "text"],
    ["call_1", "tool"],
    ["call_2", "tool"],
  ],
);
assert.equal(aParts[0].text, "thinking");
assert.equal(aParts[1].text, "answer");
assert.deepEqual(aParts[2], {
  id: "call_1",
  messageID: "msg_a1",
  type: "tool",
  toolUseId: "call_1",
  tool: "edit",
  state: {
    status: "completed",
    input: { filePath: "src/a.ts", oldString: "a", newString: "b" },
    output: "edited",
    metadata: { diff: "@@ -1 +1 @@\n-a\n+b" },
    time: { start: 100, end: 102 },
  },
});
assert.deepEqual(aParts[3], {
  id: "call_2",
  messageID: "msg_a1",
  type: "tool",
  toolUseId: "call_2",
  tool: "shell",
  state: {
    status: "error",
    input: { command: "false" },
    output: "bad",
    error: "boom",
  },
});

const compactRunning = translated[2];
assert.equal((compactRunning.info as Record<string, unknown>).summary, true);
assert.deepEqual((compactRunning.info as Record<string, unknown>).time, {
  created: 40,
});
assert.deepEqual(compactRunning.parts, [
  { id: "msg_c1:compaction", messageID: "msg_c1", type: "compaction", auto: true },
]);
const compactDone = translated[3];
assert.deepEqual((compactDone.info as Record<string, unknown>).time, {
  created: 50,
  completed: 50,
});
assert.deepEqual(compactDone.parts, [
  { id: "msg_c2:compaction", messageID: "msg_c2", type: "compaction", auto: false },
]);

// --- prompt / command ------------------------------------------------------
const promptEntry = promptResponseToV1Entry({
  data: {
    id: "msg_p1",
    sessionID: "ses_1",
    time: { created: 500 },
    type: "user",
    payload: {
      text: "do it",
      files: [
        { data: "QQ", mime: "text/plain", name: "a.txt", source: { type: "inline" } },
      ],
    },
    delivery: "steer",
  },
});
assert.deepEqual(promptEntry.info, {
  id: "msg_p1",
  role: "user",
  time: { created: 500 },
});
assert.deepEqual(promptEntry.parts, [
  {
    id: "msg_p1:file:0",
    messageID: "msg_p1",
    type: "file",
    mime: "text/plain",
    filename: "a.txt",
    url: "data:text/plain;base64,QQ",
  },
  {
    id: "msg_p1:text:0",
    messageID: "msg_p1",
    type: "text",
    text: "do it",
  },
]);

const builtPrompt = buildV2PromptRequest({
  parts: [
    { type: "file", mime: "image/png", filename: "shot.png", url: "data:image/png;base64,AAA" },
    {
      type: "file",
      mime: "text/plain",
      filename: "note.txt",
      url: "file:///home/me/My%20Files/note.txt",
    },
    { type: "text", text: "line1" },
    { type: "text", text: "line2" },
  ],
  agent: "build",
  model: { providerID: "p", modelID: "m" },
  variant: "high",
});
assert.equal(builtPrompt.agent, "build");
assert.deepEqual(builtPrompt.model, { id: "m", providerID: "p", variant: "high" });
assert.deepEqual(builtPrompt.prompt, {
  text: "line1\n\nline2",
  files: [
    {
      uri: "data:image/png;base64,AAA",
      name: "shot.png",
      source: { type: "inline" },
    },
    {
      uri: "file:///home/me/My%20Files/note.txt",
      name: "note.txt",
      source: { type: "uri", uri: "/home/me/My Files/note.txt" },
    },
  ],
});
assert.deepEqual(buildV2PromptRequest({ parts: [{ type: "text", text: "hi" }] }).prompt, {
  text: "hi",
});

const builtCommand = buildV2CommandRequest({
  command: "review",
  arguments: "src/a.ts",
  model: "openrouter/tencent/hy4.1-flash:tee#high",
  variant: "low",
});
assert.deepEqual(builtCommand.model, {
  id: "tencent/hy4.1-flash:tee",
  providerID: "openrouter",
  variant: "low",
});
assert.deepEqual(builtCommand.command, { name: "review", text: "src/a.ts" });
assert.deepEqual(modelRefFromProviderModel({ providerID: "p", modelID: "m" }), {
  id: "m",
  providerID: "p",
});

// --- permissions / forms ---------------------------------------------------
assert.equal(isPermissionReply("once"), true);
assert.equal(isPermissionReply("always"), true);
assert.equal(isPermissionReply("reject"), true);
assert.equal(isPermissionReply("allow"), false);
assert.equal(isPermissionReply(undefined), false);

const formFields = [
  { key: "target", type: "string", title: "Target", description: "Where?", options: [] },
  {
    key: "langs",
    type: "multiselect",
    title: "Langs",
    custom: false,
    options: [
      { value: "ts", label: "TypeScript", description: "TS" },
      { value: "rs", label: "Rust" },
    ],
  },
  { key: "confirm", type: "boolean", title: "Confirm?" },
  { key: "ratio", type: "number" },
  { key: "count", type: "integer" },
  { key: "skip", type: "string" },
  { key: "secret", type: "string", hidden: true },
  { key: "ext", type: "external", url: "https://example.test" },
  { key: "other", type: "string", hidden: false, description: "Other" },
];
const question = formToV1Question({
  id: "form_1",
  sessionID: "ses_1",
  title: "Form",
  fields: formFields,
});
assert.equal(question.id, "form_1");
assert.equal(question.sessionID, "ses_1");
assert.equal(question.questions.length, 7, "hidden + external fields skipped");
assert.deepEqual(question.questions[0], {
  header: "Target",
  question: "Where?",
  options: [],
  multiple: false,
  custom: true,
});
assert.deepEqual(question.questions[1], {
  header: "Langs",
  question: "Langs",
  options: [
    { label: "TypeScript", description: "TS" },
    { label: "Rust" },
  ],
  multiple: true,
  custom: false,
});
assert.deepEqual(question.questions[2].options, [{ label: "Yes" }, { label: "No" }]);
assert.equal(question.questions[2].custom, false);
assert.equal(question.questions[6].question, "Other");

assert.deepEqual(
  buildFormAnswer(formFields, [
    [" src/a.ts "],
    ["TypeScript", "rs"],
    ["Yes"],
    ["3.5"],
    ["4.9"],
    [],
    ["other value"],
  ]),
  {
    target: "src/a.ts",
    langs: ["ts", "rs"],
    confirm: true,
    ratio: 3.5,
    count: 4,
    other: "other value",
  },
);
assert.deepEqual(
  buildFormAnswer([{ key: "ok", type: "boolean" }], [["No"]]),
  { ok: false },
);

// --- SSE translation -------------------------------------------------------
const state = createV2StreamState();

const stepStart = translateV2Event(
  {
    type: "session.step.started",
    created: 500,
    data: {
      sessionID: "s1",
      agent: "build",
      model: { id: "model-x", providerID: "prov" },
      assistantMessageID: "m1",
      started: 400,
    },
  },
  state,
);
assert.deepEqual(stepStart, [
  { type: "session.status", properties: { sessionID: "s1", status: { type: "busy" } } },
  {
    type: "message.updated",
    properties: {
      sessionID: "s1",
      info: {
        id: "m1",
        role: "assistant",
        time: { created: 400 },
        modelID: "model-x",
        providerID: "prov",
      },
    },
  },
]);

const textStart = translateV2Event(
  {
    type: "session.text.started",
    data: { sessionID: "s1", assistantMessageID: "m1", ordinal: 0 },
  },
  state,
);
assert.deepEqual(textStart, [
  {
    type: "message.part.updated",
    properties: {
      sessionID: "s1",
      messageID: "m1",
      part: { id: "m1:text:0", messageID: "m1", type: "text", text: "" },
    },
  },
]);
const textDelta = translateV2Event(
  {
    type: "session.text.delta",
    data: { sessionID: "s1", assistantMessageID: "m1", ordinal: 0, delta: "Hel" },
  },
  state,
);
assert.deepEqual(textDelta, [
  {
    type: "message.part.delta",
    properties: {
      sessionID: "s1",
      messageID: "m1",
      partID: "m1:text:0",
      field: "text",
      delta: "Hel",
    },
  },
]);
const textEnd = translateV2Event(
  {
    type: "session.text.ended",
    data: { sessionID: "s1", assistantMessageID: "m1", ordinal: 0, text: "Hello" },
  },
  state,
);
assert.deepEqual(textEnd[0].properties, {
  sessionID: "s1",
  messageID: "m1",
  part: { id: "m1:text:0", messageID: "m1", type: "text", text: "Hello" },
});

const reasoningStart = translateV2Event(
  {
    type: "session.reasoning.started",
    data: { sessionID: "s1", assistantMessageID: "m1", ordinal: 1 },
  },
  state,
);
assert.equal(
  ((reasoningStart[0].properties.part as Record<string, unknown>).id),
  "m1:reasoning:1",
);
const reasoningEnd = translateV2Event(
  {
    type: "session.reasoning.ended",
    data: { sessionID: "s1", assistantMessageID: "m1", ordinal: 1, text: "thought" },
  },
  state,
);
assert.deepEqual(reasoningEnd[0].properties.part, {
  id: "m1:reasoning:1",
  messageID: "m1",
  type: "reasoning",
  text: "thought",
});

// Tool lifecycle: input deltas -> called -> success (name omitted).
let toolFrames = translateV2Event(
  {
    type: "session.tool.input.started",
    created: 1000,
    data: { sessionID: "s1", assistantMessageID: "m1", id: "c1", name: "shell" },
  },
  state,
);
assert.deepEqual(toolFrames[0].properties.part, {
  id: "c1",
  messageID: "m1",
  type: "tool",
  toolUseId: "c1",
  tool: "shell",
  state: { status: "pending", input: {}, time: { start: 1000 } },
});
assert.deepEqual(
  translateV2Event(
    {
      type: "session.tool.input.delta",
      data: { sessionID: "s1", assistantMessageID: "m1", id: "c1", delta: '{"command"' },
    },
    state,
  ),
  [],
);
translateV2Event(
  {
    type: "session.tool.input.delta",
    data: { sessionID: "s1", assistantMessageID: "m1", id: "c1", delta: ':"ls"}' },
  },
  state,
);
toolFrames = translateV2Event(
  {
    type: "session.tool.input.ended",
    created: 1010,
    data: { sessionID: "s1", assistantMessageID: "m1", id: "c1" },
  },
  state,
);
assert.deepEqual(toolFrames[0].properties.part, {
  id: "c1",
  messageID: "m1",
  type: "tool",
  toolUseId: "c1",
  tool: "shell",
  state: { status: "pending", input: { command: "ls" }, time: { start: 1000 } },
});
toolFrames = translateV2Event(
  {
    type: "session.tool.called",
    data: {
      sessionID: "s1",
      assistantMessageID: "m1",
      id: "c1",
      input: { command: "ls -la" },
      executed: false,
    },
  },
  state,
);
assert.deepEqual(toolFrames[0].properties.part, {
  id: "c1",
  messageID: "m1",
  type: "tool",
  toolUseId: "c1",
  tool: "shell",
  state: { status: "running", input: { command: "ls -la" }, time: { start: 1000 } },
});
toolFrames = translateV2Event(
  {
    type: "session.tool.success",
    created: 1050,
    data: {
      sessionID: "s1",
      assistantMessageID: "m1",
      id: "c1",
      content: [{ type: "text", text: "hi\n" }],
      metadata: { diff: "@@ -1 +1 @@" },
      executed: false,
    },
  },
  state,
);
assert.deepEqual(toolFrames[0].properties.part, {
  id: "c1",
  messageID: "m1",
  type: "tool",
  toolUseId: "c1",
  tool: "shell",
  state: {
    status: "completed",
    input: { command: "ls -la" },
    output: "hi\n",
    metadata: { diff: "@@ -1 +1 @@" },
    time: { start: 1000, end: 1050 },
  },
});

// Failed tool.
translateV2Event(
  {
    type: "session.tool.input.started",
    created: 2000,
    data: { sessionID: "s1", assistantMessageID: "m2", id: "c2", name: "bash" },
  },
  state,
);
toolFrames = translateV2Event(
  {
    type: "session.tool.failed",
    created: 2050,
    data: {
      sessionID: "s1",
      assistantMessageID: "m2",
      id: "c2",
      content: [{ type: "text", text: "bad" }],
      error: { type: "ToolError", message: "boom" },
    },
  },
  state,
);
assert.deepEqual(toolFrames[0].properties.part, {
  id: "c2",
  messageID: "m2",
  type: "tool",
  toolUseId: "c2",
  tool: "bash",
  state: {
    status: "error",
    input: {},
    output: "bad",
    error: "boom",
    time: { start: 2000, end: 2050 },
  },
});

const stepEnded = translateV2Event(
  {
    type: "session.step.ended",
    created: 1500,
    data: {
      sessionID: "s1",
      assistantMessageID: "m1",
      finish: "stop",
      tokens: { input: 10, output: 5, reasoning: 2, cache: { read: 1, write: 0 } },
      cost: 0,
    },
  },
  state,
);
assert.deepEqual(stepEnded, [
  {
    type: "message.updated",
    properties: {
      sessionID: "s1",
      info: {
        id: "m1",
        role: "assistant",
        time: { completed: 1500 },
        tokens: { total: 18, input: 10, output: 5, reasoning: 2, cache: { read: 1, write: 0 } },
      },
    },
  },
]);

const stepFailed = translateV2Event(
  {
    type: "session.step.failed",
    created: 1600,
    data: {
      sessionID: "s1",
      assistantMessageID: "m1",
      error: { type: "ProviderError", message: "boom" },
    },
  },
  state,
);
assert.deepEqual(stepFailed, [
  {
    type: "message.updated",
    properties: {
      sessionID: "s1",
      info: {
        id: "m1",
        role: "assistant",
        time: { completed: 1600 },
        error: {
          type: "ProviderError",
          message: "boom",
          name: "ProviderError",
          data: { message: "boom" },
        },
      },
    },
  },
]);

// Execution lifecycle.
assert.deepEqual(
  translateV2Event(
    { type: "session.execution.started", data: { sessionID: "s1" } },
    state,
  ),
  [{ type: "session.status", properties: { sessionID: "s1", status: { type: "busy" } } }],
);
assert.deepEqual(
  translateV2Event(
    { type: "session.execution.succeeded", data: { sessionID: "s1" } },
    state,
  ),
  [{ type: "session.idle", properties: { sessionID: "s1" } }],
);
assert.deepEqual(
  translateV2Event(
    { type: "session.execution.interrupted", data: { sessionID: "s1" } },
    state,
  ),
  [{ type: "session.idle", properties: { sessionID: "s1" } }],
);
const execFailed = translateV2Event(
  {
    type: "session.execution.failed",
    data: { sessionID: "s1", error: { type: "Error", message: "dead" } },
  },
  state,
);
assert.equal(execFailed[0].type, "session.error");
assert.equal(
  ((execFailed[0].properties.error as Record<string, unknown>).data as Record<string, unknown>)
    .message,
  "dead",
);

assert.deepEqual(
  translateV2Event(
    { type: "session.compaction.ended", data: { sessionID: "s1" } },
    state,
  ),
  [{ type: "session.compacted", properties: { sessionID: "s1" } }],
);
assert.equal(
  translateV2Event(
    {
      type: "session.compaction.failed",
      data: { sessionID: "s1", error: "compact failed" },
    },
    state,
  )[0].type,
  "session.error",
);

// Permissions.
assert.deepEqual(
  translateV2Event(
    {
      type: "permission.asked",
      data: {
        id: "per_1",
        sessionID: "s1",
        action: "bash",
        resources: ["ls", "rm"],
        metadata: { x: 1 },
      },
    },
    state,
  ),
  [
    {
      type: "permission.asked",
      properties: {
        id: "per_1",
        sessionID: "s1",
        action: "bash",
        permission: "bash",
        resources: ["ls", "rm"],
        patterns: ["ls", "rm"],
        metadata: { x: 1 },
      },
    },
  ],
);
const permReplied = translateV2Event(
  {
    type: "permission.replied",
    data: { sessionID: "s1", requestID: "per_1", reply: "once" },
  },
  state,
);
assert.deepEqual(permReplied[0], {
  type: "permission.replied",
  properties: {
    sessionID: "s1",
    requestID: "per_1",
    reply: "once",
    id: "per_1",
  },
});

// Forms (questions).
const formCreated = translateV2Event(
  {
    type: "form.created",
    data: {
      form: {
        id: "form_1",
        sessionID: "s1",
        title: "Need input",
        fields: [{ key: "target", type: "string", title: "Target", options: [] }],
      },
    },
  },
  state,
);
assert.equal(formCreated[0].type, "question.asked");
assert.deepEqual(formCreated[0].properties, {
  id: "form_1",
  sessionID: "s1",
  questions: [
    {
      header: "Target",
      question: "Target",
      options: [],
      multiple: false,
      custom: true,
    },
  ],
});
const formReplied = translateV2Event(
  { type: "form.replied", data: { id: "form_1", sessionID: "s1", answer: { target: "x" } } },
  state,
);
assert.deepEqual(formReplied, [
  { type: "question.replied", properties: { id: "form_1", sessionID: "s1" } },
]);
const formCancelled = translateV2Event(
  { type: "form.cancelled", data: { id: "form_1", sessionID: "s1" } },
  state,
);
assert.deepEqual(formCancelled, [
  { type: "question.rejected", properties: { id: "form_1", sessionID: "s1" } },
]);

// Legacy frames pass through and unknown events are dropped.
assert.deepEqual(
  translateV2Event(
    { type: "message.part.updated", properties: { sessionID: "s1", messageID: "m1" } },
    state,
  ),
  [{ type: "message.part.updated", properties: { sessionID: "s1", messageID: "m1" } }],
);
assert.deepEqual(translateV2Event({ type: "server.connected", data: {} }, state), []);
assert.deepEqual(translateV2Event({ type: "session.step.started", data: {} }, state), []);

console.log("opencode-v2.check: OK");
