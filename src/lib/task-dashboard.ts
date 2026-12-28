export type CheckBucket = "pass" | "fail" | "pending" | "skipped" | "neutral";

export interface TaskCheck {
  name: string;
  status: string;
  conclusion: string | null;
  bucket: CheckBucket;
  url: string | null;
  workflow: string | null;
}

export interface TaskPullRequest {
  number: number;
  title: string;
  state: string;
  isDraft: boolean;
  url: string;
  headRefName: string;
  baseRefName: string;
  mergeable: string | null;
  reviewDecision: string | null;
  additions: number;
  deletions: number;
  updatedAt: string;
  checks: TaskCheck[];
}

export interface TaskPrSummary {
  available: boolean;
  reason: string | null;
  pullRequest: TaskPullRequest | null;
}

export interface TaskGitSummary {
  branch: string | null;
  ahead: number;
  behind: number;
  staged: number;
  unstaged: number;
  untracked: number;
  conflicted: number;
  changedFiles: number;
  clean: boolean;
  error: string | null;
}

export interface DashboardTask {
  id: string;
  projectId: string;
  name: string;
  branch: string;
  baseBranch: string;
  directory: string;
  port: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskDashboardRow {
  task: DashboardTask;
  git: TaskGitSummary;
  pr: TaskPrSummary;
}

export interface TaskDashboardResponse {
  tasks: TaskDashboardRow[];
  generatedAt: string;
}

export interface CheckSummary {
  total: number;
  pass: number;
  fail: number;
  pending: number;
  skipped: number;
  neutral: number;
  status: "success" | "failure" | "pending" | "none";
}

export interface CreatePrResponse {
  ok: boolean;
  url: string | null;
  pullRequest: TaskPullRequest | null;
}

export function summarizeTaskChecks(checks: TaskCheck[]): CheckSummary {
  const summary: CheckSummary = {
    total: checks.length,
    pass: 0,
    fail: 0,
    pending: 0,
    skipped: 0,
    neutral: 0,
    status: "none",
  };
  for (const check of checks) {
    switch (check.bucket) {
      case "pass":
        summary.pass += 1;
        break;
      case "fail":
        summary.fail += 1;
        break;
      case "pending":
        summary.pending += 1;
        break;
      case "skipped":
        summary.skipped += 1;
        break;
      default:
        summary.neutral += 1;
    }
  }
  if (summary.total === 0) summary.status = "none";
  else if (summary.fail > 0) summary.status = "failure";
  else if (summary.pending > 0) summary.status = "pending";
  else summary.status = "success";
  return summary;
}

export function checkBucketLabel(bucket: CheckBucket): string {
  switch (bucket) {
    case "pass":
      return "Passed";
    case "fail":
      return "Failed";
    case "pending":
      return "Pending";
    case "skipped":
      return "Skipped";
    default:
      return "Neutral";
  }
}

export function checkBucketClass(bucket: CheckBucket): string {
  switch (bucket) {
    case "pass":
      return "text-emerald-300 border-emerald-500/30 bg-emerald-500/10";
    case "fail":
      return "text-rose-300 border-rose-500/30 bg-rose-500/10";
    case "pending":
      return "text-amber-300 border-amber-500/30 bg-amber-500/10";
    case "skipped":
      return "text-neutral-400 border-neutral-700 bg-neutral-800/60";
    default:
      return "text-sky-300 border-sky-500/30 bg-sky-500/10";
  }
}

export function describeGitSummary(git: TaskGitSummary): string {
  if (git.error) return git.error;
  if (git.clean && git.changedFiles === 0) return "Clean working tree";
  const parts: string[] = [];
  if (git.staged) parts.push(`${git.staged} staged`);
  if (git.unstaged) parts.push(`${git.unstaged} modified`);
  if (git.untracked) parts.push(`${git.untracked} untracked`);
  if (git.conflicted) parts.push(`${git.conflicted} conflict${git.conflicted === 1 ? "" : "s"}`);
  return parts.length > 0 ? parts.join(" · ") : `${git.changedFiles} changed`;
}

export function prStateLabel(pr: TaskPullRequest): string {
  if (pr.isDraft) return "Draft";
  const state = pr.state.trim().toUpperCase();
  if (state === "OPEN") return "Open";
  if (state === "MERGED") return "Merged";
  if (state === "CLOSED") return "Closed";
  return state || "Unknown";
}
