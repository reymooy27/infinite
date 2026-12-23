import fs from "node:fs";
import net from "node:net";
import path from "node:path";

// Per-task isolation = one git worktree per task. Worktrees live NEXT TO the
// project (`.infinite-worktrees/<project>/<slug>`), not inside it: an in-repo
// worktree would show up as untracked in every git status and the agent would
// walk into it. Sibling paths are the same on local and remote (POSIX) hosts.
// ponytail: uses host `path`; a Windows backend would need path.win32 handling.

export type GitResult = { ok: boolean; stdout: string; stderr: string };
export type GitRunner = (args: string[]) => Promise<GitResult>;

// Dev-server port range for tasks. Kept clear of opencode serve (4791-4891)
// and the Infinite backend ports (7891/7890), so a task's dev server never
// fights the harness for a port.
export const TASK_PORT_START = 3100;
export const TASK_PORT_END = 3999;

export function taskSlug(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || "task";
}

export function worktreeDir(
  projectDir: string,
  slug: string,
  flavor: "host" | "posix" | "windows" = "host",
): string {
  const p = flavor === "posix" ? path.posix : flavor === "windows" ? path.win32 : path;
  return p.join(p.dirname(projectDir), ".infinite-worktrees", p.basename(projectDir), slug);
}

export async function currentBranch(runGit: GitRunner): Promise<string> {
  const r = await runGit(["rev-parse", "--abbrev-ref", "HEAD"]);
  const branch = r.stdout.trim();
  if (!r.ok || !branch) throw new Error(r.stderr.trim() || "cannot read the current branch");
  if (branch === "HEAD") throw new Error("the project is on a detached HEAD — check out a branch first");
  return branch;
}

export async function createWorktree(
  runGit: GitRunner,
  opts: { branch: string; dir: string; baseBranch: string },
): Promise<void> {
  // Self-healing: worktrees left behind by a crashed run are pruned here.
  await runGit(["worktree", "prune"]).catch(() => null);
  const r = await runGit(["worktree", "add", "-b", opts.branch, opts.dir, opts.baseBranch]);
  if (!r.ok) throw new Error(r.stderr.trim() || r.stdout.trim() || "git worktree add failed");
}

export async function removeWorktree(
  runGit: GitRunner,
  dir: string,
  force: boolean,
): Promise<void> {
  const args = ["worktree", "remove", dir];
  if (force) args.push("--force");
  const r = await runGit(args);
  if (!r.ok) {
    throw new Error(
      r.stderr.trim() || r.stdout.trim() || "git worktree remove failed (uncommitted changes? use force)",
    );
  }
  await runGit(["worktree", "prune"]).catch(() => null);
}

function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port, "127.0.0.1");
  });
}

export async function allocatePort(taken: Set<number>): Promise<number | null> {
  for (let port = TASK_PORT_START; port <= TASK_PORT_END; port++) {
    if (taken.has(port)) continue;
    if (await isPortFree(port)) return port;
  }
  return null;
}

// Remote tasks reserve ports on the SSH host, not the backend host. Read the
// remote listening ports (ss, falling back to netstat) and skip those too.
export async function allocatePortRemote(
  runShell: (script: string) => Promise<GitResult>,
  taken: Set<number>,
): Promise<number | null> {
  const r = await runShell(
    "(ss -ltnH 2>/dev/null || netstat -ltn 2>/dev/null || netstat -an 2>/dev/null) | awk '{print $4}'",
  ).catch(() => null);
  const used = new Set<number>();
  for (const token of (r?.stdout ?? "").split(/\s+/)) {
    const match = /[:.](\d+)$/.exec(token);
    if (!match) continue;
    const port = Number(match[1]);
    if (port >= TASK_PORT_START && port <= TASK_PORT_END) used.add(port);
  }
  for (let port = TASK_PORT_START; port <= TASK_PORT_END; port++) {
    if (!taken.has(port) && !used.has(port)) return port;
  }
  return null;
}

// Files a task worktree needs that git does not check out: ignored env files
// and node_modules. Copying .env is safe (per-task edits stay local); a symlink
// for node_modules is enough for Node ecosystems and costs no disk.
// ponytail: only .env and node_modules; a project that needs another bootstrap
// should run its own install script in the worktree.
const ENV_FILES = [".env", ".env.local", ".env.development", ".env.development.local"];
const LINKED_DIRS = ["node_modules"];

export async function bootstrapWorktree(projectDir: string, worktreeDir: string): Promise<void> {
  for (const name of ENV_FILES) {
    const src = path.join(projectDir, name);
    const dest = path.join(worktreeDir, name);
    if (!fs.existsSync(src) || fs.existsSync(dest)) continue;
    try {
      fs.copyFileSync(src, dest);
    } catch {
      /* best-effort: a read-only env file should not block the task */
    }
  }
  for (const name of LINKED_DIRS) {
    const src = path.join(projectDir, name);
    const dest = path.join(worktreeDir, name);
    if (!fs.existsSync(src) || fs.existsSync(dest)) continue;
    try {
      fs.symlinkSync(src, dest, "dir");
    } catch {
      /* best-effort */
    }
  }
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

// Same bootstrap on a POSIX SSH host: the worktree lives on the remote
// filesystem, so copy env files and link node_modules over ssh instead of fs.
export async function bootstrapWorktreeRemote(
  runShell: (script: string) => Promise<GitResult>,
  projectDir: string,
  worktreeDir: string,
): Promise<void> {
  const lines = [`src=${shellQuote(projectDir)}`, `dest=${shellQuote(worktreeDir)}`];
  for (const name of ENV_FILES) {
    lines.push(
      `if [ -e "$src/${name}" ] && [ ! -e "$dest/${name}" ]; then cp "$src/${name}" "$dest/${name}" 2>/dev/null || true; fi`,
    );
  }
  for (const name of LINKED_DIRS) {
    lines.push(
      `if [ -d "$src/${name}" ] && [ ! -e "$dest/${name}" ]; then ln -s "$src/${name}" "$dest/${name}" 2>/dev/null || true; fi`,
    );
  }
  await runShell(lines.join("\n")).catch(() => null);
}