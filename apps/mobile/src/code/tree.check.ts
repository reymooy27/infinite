// Run: node_modules/.bin/tsx apps/mobile/src/code/tree.check.ts
import assert from "node:assert/strict";
import type { FileEntry } from "@infinite/shared";
import {
  baseName,
  flattenTree,
  isIgnored,
  parentPath,
  searchRows,
  sortEntries,
  type ChildrenMap,
} from "./tree";

function e(path: string, isDir = false, size = 0): FileEntry {
  return { name: baseName(path), path, isDir, size, mtime: "" };
}

assert.equal(parentPath("a/b/c.ts"), "a/b");
assert.equal(parentPath("top.ts"), "");
assert.equal(baseName("a/b/c.ts"), "c.ts");
assert.equal(baseName("top.ts"), "top.ts");

const sorted = sortEntries([e("b.ts"), e("src", true), e("a.ts")]);
assert.deepEqual(sorted.map((s) => s.path), ["src", "a.ts", "b.ts"]);

const ignored = new Set(["node_modules/", "dist/out.js", "*.log"]);
assert.equal(isIgnored("node_modules", true, ignored), true);
assert.equal(isIgnored("node_modules/pkg/index.js", false, ignored), true);
assert.equal(isIgnored("dist/out.js", false, ignored), true);
assert.equal(isIgnored("dist/keep.js", false, ignored), false);
assert.equal(isIgnored("src/app.ts", false, ignored), false);
assert.equal(isIgnored("", false, ignored), false);

const children: ChildrenMap = {
  "": [e("src", true), e("README.md", false, 10)],
  src: [e("src/nested", true), e("src/app.ts", false, 20)],
  "src/nested": [e("src/nested/deep.ts", false, 5)],
};

const collapsed = flattenTree(children, new Set(), new Set(), ignored);
assert.deepEqual(collapsed.map((r) => r.id), ["dir:src", "file:README.md"]);
assert.deepEqual(
  (collapsed[0] as Extract<(typeof collapsed)[number], { kind: "dir" }>).expanded,
  false,
);

const open = flattenTree(
  children,
  new Set(["src", "src/nested"]),
  new Set(["src/nested"]),
  ignored,
);
assert.deepEqual(open.map((r) => r.id), [
  "dir:src",
  "dir:src/nested",
  "file:src/nested/deep.ts",
  "file:src/app.ts",
  "file:README.md",
]);
assert.equal(
  (open[1] as Extract<(typeof open)[number], { kind: "dir" }>).loading,
  true,
);
assert.equal(
  (open[2] as Extract<(typeof open)[number], { kind: "file" }>).depth,
  2,
);

const results = searchRows(
  [e("src/app.ts", false, 1), e("src", true), e("other.txt", false, 2)],
  "app",
  ignored,
);
assert.deepEqual(results.map((r) => r.name), ["src/app.ts"]);
assert.equal(results[0].kind, "file");

console.log("code/tree: all checks passed");
