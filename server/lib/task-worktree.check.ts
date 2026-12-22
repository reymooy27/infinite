import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createWorktree,
  currentBranch,
  removeWorktree,
  taskSlug,
  worktreeDir,
} from "./task-worktree.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "infinite-task-"));
const project = path.join(root, "repo");
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: project, encoding: "utf8", stdio: "pipe" });
const runner = (cwd: string) => async (args: string[]) => {
  try {
    return { ok: true, stdout: execFileSync("git", args, { cwd, encoding: "utf8" }), stderr: "" };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string };
    return { ok: false, stdout: e.stdout ?? "", stderr: e.stderr ?? "" };
  }
};

fs.mkdirSync(project, { recursive: true });
git("init", "-q", "-b", "main");
git("config", "user.email", "t@example.com");
git("config", "user.name", "Test");
fs.writeFileSync(path.join(project, "a.txt"), "base");
git("add", "-A");
git("commit", "-q", "-m", "init");

const run = runner(project);

// slug: filesystem+branch safe, never empty
assert.equal(taskSlug("Fix Login Bug!"), "fix-login-bug");
assert.equal(taskSlug("///"), "task");

// worktree is a sibling, never inside the project (would pollute git status)
const dir = worktreeDir(project, taskSlug("t1"));
assert.ok(!dir.startsWith(project + path.sep), "worktree must live outside the project");

assert.equal(await currentBranch(run), "main");

await createWorktree(run, { branch: "infinite/t1", dir, baseBranch: "main" });
assert.ok(fs.existsSync(path.join(dir, "a.txt")), "worktree has the base commit");
assert.equal(fs.readFileSync(path.join(dir, "a.txt"), "utf8"), "base");

// edits in the worktree do not leak into the project
fs.writeFileSync(path.join(dir, "a.txt"), "task change");
assert.equal(fs.readFileSync(path.join(project, "a.txt"), "utf8"), "base");
assert.equal(git("status", "--porcelain"), "", "project stays clean");

// a second task is independent of the first
const dir2 = worktreeDir(project, taskSlug("t2"));
await createWorktree(run, { branch: "infinite/t2", dir: dir2, baseBranch: "main" });
assert.equal(fs.readFileSync(path.join(dir2, "a.txt"), "utf8"), "base", "second task starts from base");

// removing a dirty worktree needs force, and the error says so
await assert.rejects(() => removeWorktree(run, dir, false), /use --force/);
await removeWorktree(run, dir, true);
assert.equal(fs.existsSync(dir), false);

// creating on a branch name that already exists fails loudly
await assert.rejects(
  () => createWorktree(run, { branch: "infinite/t2", dir: path.join(root, "dupe"), baseBranch: "main" }),
  /already exists|git worktree add failed/,
);

fs.rmSync(root, { recursive: true, force: true });
console.log("task-worktree.check: ok");