import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  allocatePort,
  allocatePortRemote,
  bootstrapWorktree,
  bootstrapWorktreeRemote,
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
fs.writeFileSync(path.join(project, ".gitignore"), ".env*\nnode_modules\n");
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

// bootstrap: env files copied, node_modules symlinked, existing worktree files kept
fs.mkdirSync(path.join(project, "node_modules", "dep"), { recursive: true });
fs.writeFileSync(path.join(project, ".env"), "SECRET=1\n");
fs.writeFileSync(path.join(project, ".env.local"), "LOCAL=1\n");
fs.writeFileSync(path.join(dir2, ".env"), "PREEXISTING=1\n");
await bootstrapWorktree(project, dir2);
assert.equal(fs.readFileSync(path.join(dir2, ".env"), "utf8"), "PREEXISTING=1\n", "existing file not overwritten");
assert.equal(fs.readFileSync(path.join(dir2, ".env.local"), "utf8"), "LOCAL=1\n", "missing env copied");
assert.ok(fs.lstatSync(path.join(dir2, "node_modules")).isSymbolicLink(), "node_modules symlinked");
assert.ok(fs.existsSync(path.join(dir2, "node_modules", "dep")), "symlink resolves to project deps");
// the symlink must not make git think the worktree is dirty
assert.equal(execFileSync("git", ["status", "--porcelain"], { cwd: dir2, encoding: "utf8" }).trim(), "", "ignored link keeps worktree clean");

// remote bootstrap runs the same copy/symlink script through a shell runner
const shRunner = async (script: string) => {
  try {
    return { ok: true, stdout: execFileSync("sh", ["-c", script], { cwd: root, encoding: "utf8" }), stderr: "" };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string };
    return { ok: false, stdout: e.stdout ?? "", stderr: e.stderr ?? "" };
  }
};
const dir3 = worktreeDir(project, taskSlug("t3"), "posix");
await createWorktree(run, { branch: "infinite/t3", dir: dir3, baseBranch: "main" });
fs.writeFileSync(path.join(dir3, ".env"), "PREEXISTING=1\n");
await bootstrapWorktreeRemote(shRunner, project, dir3);
assert.equal(fs.readFileSync(path.join(dir3, ".env"), "utf8"), "PREEXISTING=1\n", "remote keeps existing env");
assert.equal(fs.readFileSync(path.join(dir3, ".env.local"), "utf8"), "LOCAL=1\n", "remote copies missing env");
assert.ok(fs.lstatSync(path.join(dir3, "node_modules")).isSymbolicLink(), "remote links node_modules");

// port allocation: skips taken ports and returns distinct ports
const taken = new Set<number>();
const p1 = await allocatePort(taken);
assert.ok(p1 !== null && p1 >= 3100 && p1 <= 3999, "port in task range");
taken.add(p1 as number);
const p2 = await allocatePort(taken);
assert.ok(p2 !== null && p2 !== p1, "second port differs");

// remote allocation skips ports already listening on the SSH host
const fakeListener = async () => ({
  ok: true,
  stdout: "0.0.0.0:3100\n[::]:3101\n127.0.0.1.3102\n",
  stderr: "",
});
assert.equal(await allocatePortRemote(fakeListener, new Set()), 3103);

fs.rmSync(root, { recursive: true, force: true });
console.log("task-worktree.check: ok");