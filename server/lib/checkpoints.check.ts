import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createCheckpoint, isGitRepo, restoreCheckpoint } from "./checkpoints.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "infinite-ckpt-"));
const g = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "pipe" });
g("init", "-q");
g("config", "user.email", "t@example.com");
g("config", "user.name", "Test");
fs.writeFileSync(path.join(dir, ".gitignore"), "ignored.txt\n");
fs.writeFileSync(path.join(dir, "a.txt"), "A");
g("add", "-A");
g("commit", "-q", "-m", "init");

assert.equal(await isGitRepo(dir), true);
assert.equal(await createCheckpoint(os.tmpdir(), "not repo"), null);

fs.writeFileSync(path.join(dir, "a.txt"), "A1");
fs.writeFileSync(path.join(dir, "b.txt"), "B");
fs.writeFileSync(path.join(dir, "ignored.txt"), "I");
const commit = await createCheckpoint(dir, "cp1");
assert.ok(commit, "checkpoint created");

fs.rmSync(path.join(dir, "a.txt"));
fs.writeFileSync(path.join(dir, "b.txt"), "B2");
fs.writeFileSync(path.join(dir, "c.txt"), "C");
fs.mkdirSync(path.join(dir, "nested"));
fs.writeFileSync(path.join(dir, "nested", "c2.txt"), "C2");
fs.writeFileSync(path.join(dir, "ignored.txt"), "I2");

await restoreCheckpoint(dir, commit);

assert.equal(fs.readFileSync(path.join(dir, "a.txt"), "utf8"), "A1", "tracked restored");
assert.equal(fs.readFileSync(path.join(dir, "b.txt"), "utf8"), "B", "untracked restored");
assert.equal(fs.existsSync(path.join(dir, "c.txt")), false, "added file removed");
assert.equal(fs.existsSync(path.join(dir, "nested")), false, "added dir pruned");
assert.equal(fs.readFileSync(path.join(dir, "ignored.txt"), "utf8"), "I2", "ignored file untouched");

fs.rmSync(dir, { recursive: true, force: true });
console.log("checkpoints.check: ok");
