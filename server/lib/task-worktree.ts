import path from "node:path";

// Per-task isolation = one git worktree per task. Worktrees live NEXT TO the
// project (`.infinite-worktrees/<project>/<slug>`), not inside it: an in-repo
// worktree would show up as untracked in every git status and the agent would
// walk into it. Sibling paths are the same on local and remote (POSIX) hosts.
// ponytail: uses host `path`; a Windows backend would need path.win32 handling.

export type GitResult = { ok: boolean; stdout: string; stderr: string };
export type GitRunner = (args: string[]) => Promise<GitResult>;

export function taskSlug(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || "task";
}

export function worktreeDir(projectDir: string, slug: string): string {
  return path.join(path.dirname(projectDir), ".infinite-worktrees", path.basename(projectDir), slug);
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