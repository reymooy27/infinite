import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

const execFileAsync = promisify(execFile);
const MAX_BUFFER = 32 * 1024 * 1024;

async function git(
  directory: string,
  args: string[],
  env?: NodeJS.ProcessEnv,
): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd: directory,
    env: env ? { ...process.env, ...env } : process.env,
    maxBuffer: MAX_BUFFER,
  });
  return stdout;
}

export async function isGitRepo(directory: string): Promise<boolean> {
  try {
    return (await git(directory, ["rev-parse", "--is-inside-work-tree"])).trim() === "true";
  } catch {
    return false;
  }
}

export async function createCheckpoint(
  directory: string,
  label: string,
): Promise<string | null> {
  if (!(await isGitRepo(directory))) return null;
  const index = path.join(os.tmpdir(), `infinite-ckpt-${randomUUID()}`);
  const env = { GIT_INDEX_FILE: index };
  try {
    let hasHead = true;
    try {
      await git(directory, ["rev-parse", "--verify", "HEAD"], env);
    } catch {
      hasHead = false;
    }
    if (hasHead) await git(directory, ["read-tree", "HEAD"], env);
    await git(directory, ["add", "-A"], env);
    const tree = (await git(directory, ["write-tree"], env)).trim();
    const args = [
      "-c",
      "user.name=Infinite",
      "-c",
      "user.email=infinite@local",
      "commit-tree",
      tree,
      "-m",
      `infinite checkpoint: ${label}`.slice(0, 200),
    ];
    if (hasHead) args.push("-p", "HEAD");
    const commit = (await git(directory, args, env)).trim();
    await git(directory, ["update-ref", `refs/infinite/checkpoints/${commit}`, commit]);
    return commit;
  } catch {
    return null;
  } finally {
    fs.rmSync(index, { force: true });
  }
}

function pruneEmptyDirs(start: string, root: string): void {
  let dir = start;
  while (dir.startsWith(root + path.sep) && dir !== root) {
    try {
      if (fs.readdirSync(dir).length > 0) return;
      fs.rmdirSync(dir);
    } catch {
      return;
    }
    dir = path.dirname(dir);
  }
}

export async function restoreCheckpoint(directory: string, commit: string): Promise<void> {
  if (!(await isGitRepo(directory))) throw new Error("Project is not a git repository");
  await git(directory, ["rev-parse", "--verify", `${commit}^{commit}`]);
  const snapshotFiles = new Set(
    (await git(directory, ["ls-tree", "-r", "--name-only", commit]))
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  );

  const writeIndex = path.join(os.tmpdir(), `infinite-restore-${randomUUID()}`);
  const scanIndex = path.join(os.tmpdir(), `infinite-scan-${randomUUID()}`);
  try {
    const writeEnv = { GIT_INDEX_FILE: writeIndex };
    await git(directory, ["read-tree", commit], writeEnv);
    await git(directory, ["checkout-index", "-a", "-f"], writeEnv);

    const scanEnv = { GIT_INDEX_FILE: scanIndex };
    await git(directory, ["read-tree", "--empty"], scanEnv);
    await git(directory, ["add", "-A"], scanEnv);
    const current = (await git(directory, ["ls-files"], scanEnv))
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

    const root = path.resolve(directory);
    for (const rel of current) {
      if (snapshotFiles.has(rel)) continue;
      if (rel === ".git" || rel.startsWith(".git/")) continue;
      const abs = path.resolve(root, rel);
      if (!abs.startsWith(root + path.sep)) continue;
      try {
        fs.rmSync(abs, { force: true });
        pruneEmptyDirs(path.dirname(abs), root);
      } catch {
        /* best effort */
      }
    }
  } finally {
    fs.rmSync(writeIndex, { force: true });
    fs.rmSync(scanIndex, { force: true });
  }
}
