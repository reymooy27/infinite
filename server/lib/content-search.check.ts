import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildRemoteSearchCommand,
  parseGrepOutput,
  parseRemoteSearchOutput,
  parseRgJsonOutput,
  searchContentLocal,
  searchContentWithNode,
} from "./content-search.js";

// 1. Ripgrep JSON parsing: multiple files/lines, UTF-8 byte offsets, clipping.
const utf8Line = "const x = café; // café\n";
const rgOut = [
  JSON.stringify({
    type: "begin",
    data: { path: { text: "./src/app.ts" } },
  }),
  JSON.stringify({
    type: "match",
    data: {
      path: { text: "./src/app.ts" },
      lines: { text: utf8Line },
      line_number: 12,
      submatches: [
        { match: { text: "café" }, start: 10, end: 15 },
      ],
    },
  }),
  JSON.stringify({
    type: "match",
    data: {
      path: { text: "src/other.ts" },
      lines: { text: "const answer = 42;\n" },
      line_number: 2,
      submatches: [{ match: { text: "answer" }, start: 6, end: 12 }],
    },
  }),
  "",
].join("\n");

const parsed = parseRgJsonOutput(rgOut);
assert.equal(parsed.engine, "ripgrep");
assert.equal(parsed.totalMatches, 2);
assert.equal(parsed.truncated, false);
assert.deepEqual(parsed.files.map((file) => file.path), ["src/app.ts", "src/other.ts"]);
const firstMatch = parsed.files[0].matches[0];
assert.equal(firstMatch.line, 12);
assert.equal(firstMatch.column, 11);
assert.equal(firstMatch.match, "café");
assert.equal(firstMatch.text, "const x = café; // café");
assert.equal(parsed.files[1].matches[0].line, 2);
assert.equal(parsed.files[1].matches[0].column, 7);

// Long lines are clipped around the match while preserving the match column.
const longLine = `${"a".repeat(400)}NEEDLE${"b".repeat(400)}\n`;
const longParsed = parseRgJsonOutput(
  JSON.stringify({
    type: "match",
    data: {
      path: { text: "big.min.js" },
      lines: { text: longLine },
      line_number: 1,
      submatches: [{ match: { text: "NEEDLE" }, start: 400, end: 406 }],
    },
  }),
);
const clipped = longParsed.files[0].matches[0];
assert.ok(clipped.text.length <= 322, "snippet should be clipped");
assert.ok(clipped.text.startsWith("…"));
const relativeStart = clipped.column - 1;
assert.equal(clipped.text.slice(relativeStart, relativeStart + 6), "NEEDLE");

// Truncation caps matches and files.
const twoMatches = [
  JSON.stringify({
    type: "match",
    data: {
      path: { text: "a.ts" },
      lines: { text: "foo\n" },
      line_number: 1,
      submatches: [{ match: { text: "foo" }, start: 0, end: 3 }],
    },
  }),
  JSON.stringify({
    type: "match",
    data: {
      path: { text: "b.ts" },
      lines: { text: "foo\n" },
      line_number: 1,
      submatches: [{ match: { text: "foo" }, start: 0, end: 3 }],
    },
  }),
].join("\n");
const capped = parseRgJsonOutput(twoMatches, { maxMatches: 1 });
assert.equal(capped.totalMatches, 1);
assert.equal(capped.truncated, true);
assert.equal(capped.files.length, 1);
const fileCapped = parseRgJsonOutput(twoMatches, { maxFiles: 1 });
assert.equal(fileCapped.files.length, 1);
assert.equal(fileCapped.truncated, true);

// Multiple submatches on one line each become a match result.
const multiSub = parseRgJsonOutput(
  JSON.stringify({
    type: "match",
    data: {
      path: { text: "m.ts" },
      lines: { text: "foo bar foo\n" },
      line_number: 3,
      submatches: [
        { match: { text: "foo" }, start: 0, end: 3 },
        { match: { text: "foo" }, start: 8, end: 11 },
      ],
    },
  }),
);
assert.equal(multiSub.totalMatches, 2);
assert.deepEqual(multiSub.files[0].matches.map((m) => m.column), [1, 9]);

// 2. Grep fallback parser.
const grepParsed = parseGrepOutput(
  "./src/a.ts:3:const foo = bar;\n./src/b.ts:7:bar()\n",
  "bar",
  { caseSensitive: true },
);
assert.equal(grepParsed.engine, "grep");
assert.equal(grepParsed.totalMatches, 2);
assert.deepEqual(grepParsed.files.map((f) => f.path), ["src/a.ts", "src/b.ts"]);
assert.equal(grepParsed.files[0].matches[0].line, 3);
assert.equal(grepParsed.files[0].matches[0].column, 13);
assert.equal(grepParsed.files[0].matches[0].match, "bar");

// Remote parser selects JSON vs grep based on output shape.
assert.equal(parseRemoteSearchOutput(rgOut, "café").engine, "ripgrep");
assert.equal(
  parseRemoteSearchOutput("./a.ts:1:needle\n", "needle").engine,
  "grep",
);

// 3. Remote command builder quotes paths/queries and selects flags.
const cmd = buildRemoteSearchCommand({
  directory: "/tmp/it's here",
  query: "a'b",
  regex: false,
  caseSensitive: true,
});
assert.ok(cmd.includes("cd -- '/tmp/it'\\''s here'"));
assert.ok(cmd.includes("--case-sensitive"));
assert.ok(cmd.includes("--fixed-strings"));
assert.ok(cmd.includes("-e 'a'\\''b'"));
assert.ok(cmd.includes("command -v rg"));
assert.ok(cmd.includes("grep "));
assert.ok(cmd.includes("--exclude-dir=node_modules"));
const regexCmd = buildRemoteSearchCommand({
  directory: "/repo",
  query: "a.*b",
  regex: true,
  caseSensitive: false,
});
assert.ok(regexCmd.includes("--ignore-case"));
assert.ok(!regexCmd.includes("--fixed-strings"));
assert.ok(regexCmd.includes("grep -rnI -i -E "));
assert.ok(regexCmd.includes("-e 'a.*b'"));
assert.ok(regexCmd.includes(" -i "));

// 4. Local search semantics: ignores hidden/ignored/binary files, supports options.
const repo = fs.mkdtempSync(path.join(os.tmpdir(), "infinite-content-search-"));
fs.mkdirSync(path.join(repo, "src"), { recursive: true });
fs.mkdirSync(path.join(repo, "node_modules", "pkg"), { recursive: true });
fs.mkdirSync(path.join(repo, ".hidden"), { recursive: true });
fs.writeFileSync(
  path.join(repo, "src", "app.ts"),
  "export const Foo = 1;\n// Needle here\nconst needle = 2;\n",
);
fs.writeFileSync(path.join(repo, "src", "other.ts"), "const needle = 3;\n");
fs.writeFileSync(
  path.join(repo, "node_modules", "pkg", "index.js"),
  "// needle in deps\n",
);
fs.writeFileSync(path.join(repo, ".hidden", "secret.txt"), "needle\n");
fs.writeFileSync(path.join(repo, "binary.dat"), Buffer.from([0, 1, 2, 110, 101, 101, 100, 108, 101]));

for (const search of [searchContentWithNode, searchContentLocal]) {
  const all = await search(repo, "needle");
  assert.deepEqual(all.files.map((f) => f.path), ["src/app.ts", "src/other.ts"]);
  assert.equal(all.totalMatches, 3);

  const insensitive = await search(repo, "needle", { caseSensitive: false });
  assert.equal(insensitive.totalMatches, 3);
  const sensitive = await search(repo, "needle", { caseSensitive: true });
  assert.equal(sensitive.totalMatches, 2);
  assert.ok(!sensitive.files.some((f) => f.path === "node_modules/pkg/index.js"));

  const regex = await search(repo, "F[o]+", { regex: true, caseSensitive: true });
  assert.equal(regex.totalMatches, 1);
  assert.equal(regex.files[0].path, "src/app.ts");
  assert.equal(regex.files[0].matches[0].line, 1);
  assert.equal(regex.files[0].matches[0].match, "Foo");

  const limited = await search(repo, "needle", { maxMatches: 1 });
  assert.equal(limited.totalMatches, 1);
  assert.equal(limited.truncated, true);

  const none = await search(repo, "definitely-not-present");
  assert.equal(none.totalMatches, 0);
  assert.deepEqual(none.files, []);
}

fs.rmSync(repo, { recursive: true, force: true });
console.log("content-search.check: ok");
