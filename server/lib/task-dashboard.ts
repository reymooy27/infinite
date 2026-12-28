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

export interface CommandResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface TaskRunner {
  runGit: (args: string[]) => Promise<CommandResult>;
  runGh: (args: string[]) => Promise<CommandResult>;
}

export interface CreatePrResult {
  ok: boolean;
  url: string | null;
  pullRequest: TaskPullRequest | null;
}

export const PR_DASHBOARD_JSON_FIELDS =
  "number,title,state,isDraft,url,headRefName,baseRefName,mergeable,reviewDecision,additions,deletions,updatedAt,statusCheckRollup";

const CONFLICT_STATUSES = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);
const FAIL_CONCLUSIONS = new Set([
  "FAILURE",
  "ERROR",
  "TIMED_OUT",
  "CANCELLED",
  "ACTION_REQUIRED",
  "STARTUP_FAILURE",
  "STALE",
]);
const PENDING_STATES = new Set([
  "IN_PROGRESS",
  "QUEUED",
  "PENDING",
  "WAITING",
  "REQUESTED",
  "EXPECTED",
]);

export function emptyTaskGitSummary(error: string | null = null): TaskGitSummary {
  return {
    branch: null,
    ahead: 0,
    behind: 0,
    staged: 0,
    unstaged: 0,
    untracked: 0,
    conflicted: 0,
    changedFiles: 0,
    clean: true,
    error,
  };
}

function emptyGitSummary(): TaskGitSummary {
  return emptyTaskGitSummary(null);
}

function parseAheadBehind(token: string): { ahead?: number; behind?: number } {
  const trimmed = token.trim();
  const ahead = /^ahead\s+(\d+)$/i.exec(trimmed);
  if (ahead) return { ahead: Number.parseInt(ahead[1], 10) };
  const behind = /^behind\s+(\d+)$/i.exec(trimmed);
  if (behind) return { behind: Number.parseInt(behind[1], 10) };
  return {};
}

export function parsePorcelainStatus(stdout: string): TaskGitSummary {
  const summary = emptyGitSummary();
  for (const rawLine of stdout.split(/\r?\n/)) {
    if (!rawLine) continue;
    if (rawLine.startsWith("## ")) {
      const rest = rawLine.slice(3).trim();
      if (rest === "HEAD (no branch)") {
        summary.branch = "HEAD";
        continue;
      }
      if (rest.startsWith("No commits yet on ")) {
        summary.branch = rest.slice("No commits yet on ".length).trim() || null;
        continue;
      }
      const bracketStart = rest.indexOf(" [");
      const headPart = bracketStart >= 0 ? rest.slice(0, bracketStart) : rest;
      const trackingPart =
        bracketStart >= 0
          ? rest.slice(bracketStart + 2, rest.endsWith("]") ? -1 : undefined)
          : "";
      const branchName = headPart.split("...")[0]?.trim() || null;
      summary.branch = branchName;
      for (const token of trackingPart.split(",")) {
        const parsed = parseAheadBehind(token);
        if (parsed.ahead !== undefined) summary.ahead = parsed.ahead;
        if (parsed.behind !== undefined) summary.behind = parsed.behind;
      }
      continue;
    }
    if (rawLine.length < 3) continue;
    const x = rawLine[0];
    const y = rawLine[1];
    const code = `${x}${y}`;
    if (code === "!!") continue;
    summary.changedFiles += 1;
    if (code === "??") {
      summary.untracked += 1;
      continue;
    }
    if (CONFLICT_STATUSES.has(code)) {
      summary.conflicted += 1;
      continue;
    }
    if (x !== " ") summary.staged += 1;
    if (y !== " ") summary.unstaged += 1;
  }
  summary.clean = summary.changedFiles === 0;
  return summary;
}

function toUpperString(value: unknown): string {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

export function checkBucket(input: {
  status?: unknown;
  state?: unknown;
  conclusion?: unknown;
}): CheckBucket {
  const status = toUpperString(input.status);
  const state = toUpperString(input.state);
  const conclusion = toUpperString(input.conclusion) || state;

  if (status && status !== "COMPLETED") {
    if (PENDING_STATES.has(status) || status === "IN_PROGRESS") return "pending";
  }
  if (FAIL_CONCLUSIONS.has(conclusion) || FAIL_CONCLUSIONS.has(state)) {
    return "fail";
  }
  if (conclusion === "SUCCESS" || state === "SUCCESS") return "pass";
  if (conclusion === "SKIPPED" || state === "SKIPPED") return "skipped";
  if (conclusion === "NEUTRAL" || state === "NEUTRAL") return "neutral";
  if (PENDING_STATES.has(status) || PENDING_STATES.has(conclusion) || PENDING_STATES.has(state)) {
    return "pending";
  }
  if (!conclusion && !status && !state) return "pending";
  if (status && status !== "COMPLETED") return "pending";
  return "neutral";
}

export function normalizeChecks(rollup: unknown): TaskCheck[] {
  let entries: unknown[] = [];
  if (Array.isArray(rollup)) {
    entries = rollup;
  } else if (
    rollup &&
    typeof rollup === "object" &&
    Array.isArray((rollup as { nodes?: unknown }).nodes)
  ) {
    entries = (rollup as { nodes: unknown[] }).nodes;
  }

  const checks: TaskCheck[] = [];
  for (const raw of entries) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    const name =
      (typeof entry.name === "string" && entry.name.trim()) ||
      (typeof entry.context === "string" && entry.context.trim()) ||
      (typeof entry.workflowName === "string" && entry.workflowName.trim()) ||
      "check";
    const statusValue =
      (typeof entry.status === "string" && entry.status) ||
      (typeof entry.state === "string" && entry.state) ||
      (typeof entry.conclusion === "string" && entry.conclusion) ||
      "UNKNOWN";
    const conclusion =
      typeof entry.conclusion === "string" && entry.conclusion.trim()
        ? entry.conclusion
        : typeof entry.state === "string" && entry.state.trim()
          ? entry.state
          : null;
    const url =
      (typeof entry.detailsUrl === "string" && entry.detailsUrl) ||
      (typeof entry.targetUrl === "string" && entry.targetUrl) ||
      (typeof entry.link === "string" && entry.link) ||
      null;
    const workflow =
      typeof entry.workflowName === "string" && entry.workflowName.trim()
        ? entry.workflowName
        : null;
    checks.push({
      name,
      status: String(statusValue),
      conclusion,
      bucket: checkBucket({
        status: entry.status,
        state: entry.state,
        conclusion: entry.conclusion,
      }),
      url,
      workflow,
    });
  }
  return checks;
}

export function summarizeChecks(checks: TaskCheck[]): CheckSummary {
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

function parsePullRequestObject(raw: unknown): TaskPullRequest | null {
  if (!raw || typeof raw !== "object") return null;
  const entry = raw as Record<string, unknown>;
  return {
    number: Number(entry.number) || 0,
    title: String(entry.title ?? ""),
    state: String(entry.state ?? ""),
    isDraft: Boolean(entry.isDraft),
    url: String(entry.url ?? ""),
    headRefName: String(entry.headRefName ?? ""),
    baseRefName: String(entry.baseRefName ?? ""),
    mergeable: entry.mergeable ? String(entry.mergeable) : null,
    reviewDecision: entry.reviewDecision ? String(entry.reviewDecision) : null,
    additions: Number(entry.additions) || 0,
    deletions: Number(entry.deletions) || 0,
    updatedAt: String(entry.updatedAt ?? ""),
    checks: normalizeChecks(entry.statusCheckRollup),
  };
}

export function parseGhPrListJson(stdout: string): TaskPullRequest | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error("Failed to parse gh output");
  }
  if (parsed === null) return null;
  if (Array.isArray(parsed)) {
    if (parsed.length === 0) return null;
    return parsePullRequestObject(parsed[0]);
  }
  if (typeof parsed === "object") return parsePullRequestObject(parsed);
  return null;
}

export function buildPrCreateArgs(input: {
  branch: string;
  baseBranch: string;
  title: string;
  body?: string | null;
  draft?: boolean;
}): string[] {
  const branch = input.branch.trim();
  const baseBranch = input.baseBranch.trim();
  const title = input.title.trim();
  if (!branch) throw new Error("Task branch is required");
  if (!baseBranch) throw new Error("Base branch is required");
  if (!title) throw new Error("PR title is required");
  const args = [
    "pr",
    "create",
    "--head",
    branch,
    "--base",
    baseBranch,
    "--title",
    title,
    "--body",
    input.body ?? "",
  ];
  if (input.draft) args.push("--draft");
  return args;
}

export function parsePrCreateUrl(stdout: string): string | null {
  const match = /https?:\/\/[^\s]+\/pull\/\d+/.exec(stdout);
  return match ? match[0] : null;
}

function parseCount(result: CommandResult | null): number {
  if (!result?.ok) return 0;
  const parsed = Number.parseInt(result.stdout.trim(), 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export async function loadTaskDashboardRow(
  task: DashboardTask,
  runner: TaskRunner,
): Promise<TaskDashboardRow> {
  const baseBranch = task.baseBranch?.trim() || "";
  const [statusRes, aheadRes, behindRes] = await Promise.all([
    runner.runGit(["status", "--porcelain=v1", "-b"]),
    baseBranch
      ? runner.runGit(["rev-list", "--count", `${baseBranch}..HEAD`])
      : Promise.resolve(null),
    baseBranch
      ? runner.runGit(["rev-list", "--count", `HEAD..${baseBranch}`])
      : Promise.resolve(null),
  ]);

  let git: TaskGitSummary;
  if (statusRes.ok) {
    git = parsePorcelainStatus(statusRes.stdout);
    git.ahead = parseCount(aheadRes);
    git.behind = parseCount(behindRes);
  } else {
    git = {
      ...emptyGitSummary(),
      error:
        statusRes.stderr.trim() ||
        statusRes.stdout.trim() ||
        "git status failed",
    };
  }

  let pr: TaskPrSummary;
  if (!task.branch.trim()) {
    pr = { available: false, reason: "Task has no branch", pullRequest: null };
  } else {
    const prRes = await runner.runGh([
      "pr",
      "list",
      "--state",
      "all",
      "--head",
      task.branch,
      "--limit",
      "1",
      "--json",
      PR_DASHBOARD_JSON_FIELDS,
    ]);
    if (!prRes.ok) {
      pr = {
        available: false,
        reason:
          prRes.stderr.trim() ||
          prRes.stdout.trim() ||
          "gh CLI unavailable or not authenticated",
        pullRequest: null,
      };
    } else {
      try {
        pr = {
          available: true,
          reason: null,
          pullRequest: parseGhPrListJson(prRes.stdout),
        };
      } catch (error) {
        pr = {
          available: false,
          reason: error instanceof Error ? error.message : "Failed to parse gh output",
          pullRequest: null,
        };
      }
    }
  }

  return { task, git, pr };
}

export async function createTaskPullRequest(input: {
  task: DashboardTask;
  runner: TaskRunner;
  title: string;
  body?: string | null;
  baseBranch?: string | null;
  draft?: boolean;
  push?: boolean;
}): Promise<CreatePrResult> {
  const branch = input.task.branch.trim();
  const baseBranch = input.baseBranch?.trim() || input.task.baseBranch?.trim() || "main";
  const args = buildPrCreateArgs({
    branch,
    baseBranch,
    title: input.title,
    body: input.body,
    draft: input.draft,
  });

  if (input.push !== false) {
    const pushRes = await input.runner.runGit(["push", "-u", "origin", branch]);
    if (!pushRes.ok) {
      throw new Error(
        pushRes.stderr.trim() ||
          pushRes.stdout.trim() ||
          "Failed to push task branch",
      );
    }
  }

  const result = await input.runner.runGh(args);
  if (!result.ok) {
    throw new Error(
      result.stderr.trim() || result.stdout.trim() || "gh pr create failed",
    );
  }

  let pullRequest: TaskPullRequest | null = null;
  try {
    const refreshed = await input.runner.runGh([
      "pr",
      "list",
      "--state",
      "all",
      "--head",
      branch,
      "--limit",
      "1",
      "--json",
      PR_DASHBOARD_JSON_FIELDS,
    ]);
    if (refreshed.ok) pullRequest = parseGhPrListJson(refreshed.stdout);
  } catch {
    pullRequest = null;
  }

  return {
    ok: true,
    url: parsePrCreateUrl(result.stdout) ?? pullRequest?.url ?? null,
    pullRequest,
  };
}
