// Run: node_modules/.bin/tsx apps/mobile/src/agent/markdown.check.ts
import assert from "node:assert/strict";
import { parseInline, parseMarkdown, softWrap } from "./markdown";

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

const table = parseMarkdown("| Name | Value |\n| --- | --- |\n| a | 1 |\n| b | 2 |");
assert.equal(table[0].type, "table");
if (table[0].type === "table") {
  assert.deepEqual(table[0].header, ["Name", "Value"]);
  assert.equal(table[0].rows.length, 2);
  assert.deepEqual(table[0].rows[1], ["b", "2"]);
}

const auto = parseInline("see https://example.com/a_b, ok");
assert.deepEqual(auto[1], {
  kind: "link",
  text: "https://example.com/a_b",
  url: "https://example.com/a_b",
});
assert.deepEqual(auto[2], { kind: "text", text: "," });
assert.deepEqual(auto[3], { kind: "text", text: " ok" });

const wrap = softWrap("a".repeat(60));
assert.equal(wrap.includes("\u200B"), true);
assert.equal(wrap.split("\u200B").join(""), "a".repeat(60));
assert.equal(softWrap("short words here"), "short words here");

console.log("markdown.check: ok");