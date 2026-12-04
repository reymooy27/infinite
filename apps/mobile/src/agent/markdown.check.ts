// Run: node_modules/.bin/tsx apps/mobile/src/agent/markdown.check.ts
import assert from "node:assert/strict";
import { parseInline, parseMarkdown } from "./markdown";

const inline = parseInline("a **b** `c` [d](https://x.y) *e*");
assert.deepEqual(
  inline.map((n) => n.kind),
  ["text", "bold", "text", "code", "text", "link", "text", "italic"],
);
assert.deepEqual(inline[1], { kind: "bold", text: "b" });
assert.deepEqual(inline[5], { kind: "link", text: "d", url: "https://x.y" });

const blocks = parseMarkdown(
  "# Title\n\nhello **world**\n\n- one\n- two\n\n1. first\n\n> quote\n\n```ts\nconst x = 1;\n```",
);
assert.deepEqual(
  blocks.map((b) => b.type),
  ["heading", "paragraph", "bullet", "bullet", "ordered", "quote", "code"],
);
const code = blocks[6];
assert.equal(code.type === "code" && code.text, "const x = 1;");

const unclosed = parseMarkdown("```\nstill code");
assert.equal(unclosed[0].type === "code" && unclosed[0].text, "still code");

console.log("markdown.check: ok");