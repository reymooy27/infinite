import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildApplyPatchScript,
  buildPatchForHunks,
  parseUnifiedDiff,
} from "./diff-review.js";

// 1. Parser handles multi-file, multi-hunk, new, renamed, deleted and binary diffs.
const sample = `diff --git a/src/a.txt b/src/a.txt
index 1111111..2222222 100644
--- a/src/a.txt
+++ b/src/a.txt
@@ -1,3 +1,3 @@
 line1
-old
+new
 line3
@@ -10,2 +10,3 @@
 line10
+added
 line11
diff --git a/new.txt b/new.txt
new file mode 100644
index 0000000..3333333
--- /dev/null
+++ b/new.txt
@@ -0,0 +1,2 @@
+hello
+world
diff --git a/old.txt b/gone.txt
similarity index 100%
rename from old.txt
rename to gone.txt
diff --git a/deleted.txt b/deleted.txt
deleted file mode 100644
index 4444444..0000000
--- a/deleted.txt
+++ /dev/null
@@ -1 +0,0 @@
-bye
diff --git a/bin.png b/bin.png
index 5555555..6666666 100644
Binary files a/bin.png and b/bin.png differ
`;

const files = parseUnifiedDiff(sample);
assert.equal(files.length, 5);

const aFile = files[0];
assert.equal(aFile.path, "src/a.txt");
assert.equal(aFile.oldPath, "src/a.txt");
assert.equal(aFile.status, "modified");
assert.equal(aFile.hunks.length, 2);
assert.equal(aFile.hunks[0].id, "h0");
assert.equal(aFile.hunks[0].header, "@@ -1,3 +1,3 @@");
assert.equal(aFile.hunks[0].oldStart, 1);
assert.equal(aFile.hunks[0].oldLines, 3);
assert.equal(aFile.hunks[0].newStart, 1);
assert.equal(aFile.hunks[0].newLines, 3);
assert.equal(aFile.hunks[0].additions, 1);
assert.equal(aFile.hunks[0].deletions, 1);
assert.deepEqual(aFile.hunks[0].lines, [" line1", "-old", "+new", " line3"]);
assert.equal(aFile.hunks[1].id, "h1");
assert.equal(aFile.hunks[1].oldLines, 2);
assert.equal(aFile.hunks[1].newLines, 3);
assert.deepEqual(aFile.hunks[1].lines, [" line10", "+added", " line11"]);

const newFile = files[1];
assert.equal(newFile.status, "added");
assert.equal(newFile.isNew, true);
assert.equal(newFile.oldPath, null);
assert.equal(newFile.path, "new.txt");
assert.equal(newFile.hunks[0].oldLines, 0);
assert.equal(newFile.hunks[0].additions, 2);

const renamed = files[2];
assert.equal(renamed.status, "renamed");
assert.equal(renamed.renamed, true);
assert.equal(renamed.path, "gone.txt");
assert.equal(renamed.oldPath, "old.txt");
assert.equal(renamed.hunks.length, 0);

const deleted = files[3];
assert.equal(deleted.status, "deleted");
assert.equal(deleted.isDeleted, true);
assert.equal(deleted.path, "deleted.txt");
assert.equal(deleted.hunks[0].deletions, 1);
assert.equal(deleted.hunks[0].newLines, 0);

const binary = files[4];
assert.equal(binary.status, "binary");
assert.equal(binary.binary, true);
assert.equal(binary.hunks.length, 0);

assert.deepEqual(parseUnifiedDiff(""), []);

// 2. No-newline markers stay inside the hunk and do not consume line counts.
const noNewline = `diff --git a/noeol.txt b/noeol.txt
index 1234567..89abcde 100644
--- a/noeol.txt
+++ b/noeol.txt
@@ -1 +1 @@
-old
\\ No newline at end of file
+new
\\ No newline at end of file
`;
const noNewlineFiles = parseUnifiedDiff(noNewline);
assert.equal(noNewlineFiles.length, 1);
assert.deepEqual(noNewlineFiles[0].hunks[0].lines, [
  "-old",
  "\\ No newline at end of file",
  "+new",
  "\\ No newline at end of file",
]);
assert.equal(noNewlineFiles[0].hunks[0].additions, 1);
assert.equal(noNewlineFiles[0].hunks[0].deletions, 1);

// 3. Patch building keeps the file preamble and only selected hunks.
const onlySecond = buildPatchForHunks(aFile, ["h1"]);
assert.match(onlySecond, /^diff --git a\/src\/a\.txt b\/src\/a\.txt\n/);
assert.match(onlySecond, /@@ -10,2 \+10,3 @@/);
assert.doesNotMatch(onlySecond, /@@ -1,3/);
assert.doesNotMatch(onlySecond, /-old/);
assert.match(onlySecond, /\+added/);
assert.equal(buildPatchForHunks(aFile, ["missing"]), "");

// 4. Real git: reverse-apply one unstaged hunk without touching the other.
const repo = fs.mkdtempSync(path.join(os.tmpdir(), "infinite-diff-review-"));
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: "pipe" });
git("init", "-q", "-b", "main");
git("config", "user.email", "t@example.com");
git("config", "user.name", "Test");

const target = path.join(repo, "f.txt");
const baseLines = Array.from({ length: 20 }, (_, i) => `line${i + 1}`);
const base = `${baseLines.join("\n")}\n`;
const modified = `${baseLines
  .map((line, i) => (i === 1 ? "CHANGED_2" : i === 17 ? "CHANGED_18" : line))
  .join("\n")}\n`;
fs.writeFileSync(target, base);
git("add", "f.txt");
git("commit", "-qm", "base");

fs.writeFileSync(target, modified);
const diff = git("diff", "--no-color", "--", "f.txt");
const parsedWorktree = parseUnifiedDiff(diff);
assert.equal(parsedWorktree.length, 1);
assert.equal(parsedWorktree[0].hunks.length, 2);

// Revert the second hunk only.
const secondPatch = buildPatchForHunks(parsedWorktree[0], [parsedWorktree[0].hunks[1].id]);
execFileSync("sh", ["-c", buildApplyPatchScript(secondPatch, { reverse: true })], {
  cwd: repo,
  stdio: "pipe",
});
const afterFirstRevert = fs.readFileSync(target, "utf8");
assert.match(afterFirstRevert, /CHANGED_2/);
assert.doesNotMatch(afterFirstRevert, /CHANGED_18/);
assert.match(afterFirstRevert, /line18/);

// The remaining diff has one hunk; reverting it restores the file completely.
const remaining = parseUnifiedDiff(git("diff", "--no-color", "--", "f.txt"));
assert.equal(remaining[0].hunks.length, 1);
const lastPatch = buildPatchForHunks(remaining[0], [remaining[0].hunks[0].id]);
execFileSync("sh", ["-c", buildApplyPatchScript(lastPatch, { reverse: true })], {
  cwd: repo,
  stdio: "pipe",
});
assert.equal(fs.readFileSync(target, "utf8"), base);

// 5. Real git: staged hunk revert updates only the index.
fs.writeFileSync(target, modified);
git("add", "f.txt");
const stagedDiff = git("diff", "--cached", "--no-color", "--", "f.txt");
const stagedParsed = parseUnifiedDiff(stagedDiff);
assert.equal(stagedParsed[0].hunks.length, 2);

// Revert the first staged hunk in the index.
const stagedPatch = buildPatchForHunks(stagedParsed[0], [stagedParsed[0].hunks[0].id]);
execFileSync("sh", ["-c", buildApplyPatchScript(stagedPatch, { reverse: true, cached: true })], {
  cwd: repo,
  stdio: "pipe",
});

// Working tree still contains both edits; index only has the second edit.
assert.match(fs.readFileSync(target, "utf8"), /CHANGED_2/);
assert.match(fs.readFileSync(target, "utf8"), /CHANGED_18/);
const stagedAfter = parseUnifiedDiff(git("diff", "--cached", "--no-color", "--", "f.txt"));
assert.equal(stagedAfter[0].hunks.length, 1);
const stagedText = stagedAfter[0].hunks[0].lines.join("\n");
assert.doesNotMatch(stagedText, /CHANGED_2/);
assert.match(stagedText, /CHANGED_18/);

const unstagedAfter = parseUnifiedDiff(git("diff", "--no-color", "--", "f.txt"));
assert.equal(unstagedAfter[0].hunks.length, 1);
const unstagedText = unstagedAfter[0].hunks[0].lines.join("\n");
assert.match(unstagedText, /CHANGED_2/);
assert.doesNotMatch(unstagedText, /CHANGED_18/);

fs.rmSync(repo, { recursive: true, force: true });
console.log("diff-review.check: ok");
