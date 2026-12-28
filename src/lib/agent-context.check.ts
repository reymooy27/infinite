import assert from "node:assert/strict";
import {
  formatCodeSelectionPrompt,
  formatSearchMatchPrompt,
} from "./agent-context.js";

const single = formatCodeSelectionPrompt({
  path: "src/app.ts",
  text: "const x = 1;",
  startLine: 4,
  endLine: 4,
});
assert.equal(
  single,
  "Context from src/app.ts (line 4):\n\n```\nconst x = 1;\n```\n\n",
);

const range = formatCodeSelectionPrompt({
  path: "src/app.ts",
  text: "line one\nline ``` two\n\n",
  startLine: 4,
  endLine: 5,
});
assert.ok(range.startsWith("Context from src/app.ts (lines 4-5):"));
assert.ok(range.includes("````\nline one\nline ``` two\n````"));
assert.ok(!range.endsWith("\n\n\n"));

const search = formatSearchMatchPrompt({
  path: "server/index.ts",
  line: 42,
  text: "  app.use(searchRouter);",
});
assert.equal(
  search,
  "Context from server/index.ts:42:\n\n```\n  app.use(searchRouter);\n```\n\n",
);

console.log("agent-context.check: ok");
