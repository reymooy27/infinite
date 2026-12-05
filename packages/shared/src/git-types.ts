// Git contracts (server/routes/git-lib.ts). Field names match the server.

export type GitChange = {
  path: string;
  originalPath: string | null;
  indexStatus: string;
  workTreeStatus: string;
  label: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  conflicted: boolean;
};

export type GitLastCommit = {
  hash: string;
  subject: string;
  relativeDate: string;
  authorName: string;
};

export type GitBranchEntry = {
  name: string;
  committedAt: number | null;
};

export type GitStashEntry = {
  selector: string;
  subject: string;
};

export type GitStatusPayload = {
  projectId: string;
  projectName: string;
  directory: string | null;
  available: boolean;
  isRepo: boolean;
  reason: string | null;
  repoRoot: string | null;
  branch: string | null;
  detached: boolean;
  upstream: string | null;
  hasUpstream: boolean;
  ahead: number;
  behind: number;
  stagedCount: number;
  unstagedCount: number;
  untrackedCount: number;
  conflictedCount: number;
  stashCount: number;
  branches: GitBranchEntry[];
  lastCommit: GitLastCommit | null;
  recentCommits: GitLastCommit[];
  stashes: GitStashEntry[];
  clean: boolean;
  changes: GitChange[];
  scannedAt: string;
  remoteUrl: string | null;
};

export type GitAction =
  | "stage"
  | "stage_all"
  | "unstage"
  | "unstage_all"
  | "discard"
  | "commit"
  | "checkout_branch"
  | "create_branch"
  | "pull"
  | "push"
  | "fetch"
  | "stash"
  | "stash_pop"
  | "stash_apply"
  | "stash_drop"
  | "merge"
  | "revert"
  | "cherry_pick"
  | "resolve_ours"
  | "resolve_theirs";

export type GitActionResult = {
  ok: boolean;
  stdout: string;
  stderr: string;
  nextStatus: GitStatusPayload;
};

export type GitCommitFile = {
  path: string;
  status: "added" | "modified" | "deleted" | "renamed";
  originalPath?: string;
};

export type GitCommitDetails = {
  hash: string;
  subject: string;
  authorName: string;
  authorEmail: string;
  relativeDate: string;
  body: string;
  files: GitCommitFile[];
  diff: string;
};

export type GitPullRequest = {
  number: number;
  title: string;
  state: string;
  isDraft: boolean;
  author: string;
  headRefName: string;
  baseRefName: string;
  url: string;
  updatedAt: string;
  mergeable: string | null;
  additions: number;
  deletions: number;
};

export type GitPullRequestList = {
  available: boolean;
  reason: string | null;
  pullRequests: GitPullRequest[];
};

export type GitPullRequestMergeResult = {
  ok: boolean;
  stdout: string;
  stderr: string;
};
