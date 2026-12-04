// Run: node_modules/.bin/tsx apps/mobile/src/git/tree.check.ts
import assert from "node:assert/strict";
import type { GitChange } from "@infinite/shared";
import {
  buildGitTree,
  flattenVisibleRows,
  getStatusText,
  hasDiscardable,
  hasPendingStage,
  hasStagedOnly,
  parseGitHubUrl,
} from "./tree";

function ch(path: string, opts: Partial<GitChange> = {}): GitChange {
  return {
    path,
    originalPath: null,
    indexStatus: " ",
    workTreeStatus: "M",
    label: "M",
    staged: false,
    unstaged: true,
    untracked: false,
    conflicted: false,
    ...opts,
  };
}

const tree = buildGitTree([
  ch("src/a.ts"),
  ch("src/deep/b.ts", { path: "src/deep/b.ts" }),
  ch("README.md"),
]);

assert.deepEqual(tree.folders.map((f) => f.name), ["src"]);
assert.deepEqual(tree.files.map((f) => f.name), ["README.md"]);
assert.deepEqual(tree.folders[0].files.map((f) => f.name), ["a.ts"]);
assert.deepEqual(tree.folders[0].folders.map((f) => f.name), ["deep"]);
assert.equal(tree.folders[0].folders[0].files[0].path, "src/deep/b.ts");
assert.equal(tree.folders[0].files[0].depth, 1);
assert.equal(tree.folders[0].folders[0].files[0].depth, 2);

const expanded = flattenVisibleRows(tree.folders, tree.files, {});
assert.deepEqual(
  expanded.map((r) => r.id),
  ["folder:src", "folder:src/deep", "file:src/deep/b.ts", "file:src/a.ts", "file:README.md"],
);

const collapsed = flattenVisibleRows(tree.folders, tree.files, { src: true });
assert.deepEqual(
  collapsed.map((r) => r.id),
  ["folder:src", "file:README.md"],
);
assert.deepEqual(
  (collapsed[0] as Extract<(typeof collapsed)[number], { kind: "folder" }>).folderPaths,
  ["src/a.ts", "src/deep/b.ts"],
);

assert.equal(hasPendingStage([ch("a")]), true);
assert.equal(hasStagedOnly([ch("a", { staged: true, unstaged: false })]), true);
assert.equal(hasDiscardable([ch("a")]), true);
assert.equal(hasDiscardable([ch("a", { staged: true, unstaged: false })]), false);

assert.equal(getStatusText(ch("a", { conflicted: true })), "U");
assert.equal(getStatusText(ch("a", { untracked: true })), "A");
assert.equal(getStatusText(ch("a", { indexStatus: "R", workTreeStatus: " " })), "R");
assert.equal(getStatusText(ch("a", { indexStatus: "D", workTreeStatus: " " })), "D");

assert.deepEqual(parseGitHubUrl("git@github.com:o/r.git"), { owner: "o", repo: "r" });
assert.deepEqual(parseGitHubUrl("https://github.com/o/r.git"), { owner: "o", repo: "r" });
assert.equal(parseGitHubUrl("https://gitlab.com/o/r"), null);

console.log("git/tree: all checks passed");
