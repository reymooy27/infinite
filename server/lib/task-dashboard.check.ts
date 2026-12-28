import assert from "node:assert/strict";
import {
  buildPrCreateArgs,
  checkBucket,
  createTaskPullRequest,
  loadTaskDashboardRow,
  normalizeChecks,
  parseGhPrListJson,
  parsePorcelainStatus,
  parsePrCreateUrl,
  PR_DASHBOARD_JSON_FIELDS,
  summarizeChecks,
  type CommandResult,
  type DashboardTask,
  type TaskRunner,
} from "./task-dashboard.js";

// 1. Porcelain status parsing.
const gitSummary = parsePorcelainStatus(
  [
    "## main...origin/main [ahead 2, behind 1]",
    "M  a.ts",
    " M b.ts",
    "MM c.ts",
    "?? d.ts",
    "UU e.ts",
    "!! ignored.ts",
  ].join("\n"),
);
assert.equal(gitSummary.branch, "main");
assert.equal(gitSummary.ahead, 2);
assert.equal(gitSummary.behind, 1);
assert.equal(gitSummary.staged, 2);
assert.equal(gitSummary.unstaged, 2);
assert.equal(gitSummary.untracked, 1);
assert.equal(gitSummary.conflicted, 1);
assert.equal(gitSummary.changedFiles, 5);
assert.equal(gitSummary.clean, false);
assert.equal(gitSummary.error, null);

const noCommits = parsePorcelainStatus("## No commits yet on feature/one\n");
assert.equal(noCommits.branch, "feature/one");
assert.equal(noCommits.clean, true);
assert.equal(parsePorcelainStatus("## HEAD (no branch)\n").branch, "HEAD");
assert.equal(parsePorcelainStatus("## dev\n").branch, "dev");
assert.equal(parsePorcelainStatus("").clean, true);

// 2. Check buckets.
assert.equal(checkBucket({ status: "COMPLETED", conclusion: "SUCCESS" }), "pass");
assert.equal(checkBucket({ status: "COMPLETED", conclusion: "FAILURE" }), "fail");
assert.equal(checkBucket({ status: "COMPLETED", conclusion: "TIMED_OUT" }), "fail");
assert.equal(checkBucket({ status: "IN_PROGRESS", conclusion: "" }), "pending");
assert.equal(checkBucket({ status: "QUEUED", conclusion: null }), "pending");
assert.equal(checkBucket({ state: "SUCCESS" }), "pass");
assert.equal(checkBucket({ state: "FAILURE" }), "fail");
assert.equal(checkBucket({ state: "PENDING" }), "pending");
assert.equal(checkBucket({ conclusion: "SKIPPED" }), "skipped");
assert.equal(checkBucket({ status: "COMPLETED", conclusion: "NEUTRAL" }), "neutral");
assert.equal(checkBucket({}), "pending");

const checks = normalizeChecks([
  {
    __typename: "CheckRun",
    name: "build",
    status: "COMPLETED",
    conclusion: "SUCCESS",
    detailsUrl: "https://example.test/1",
    workflowName: "CI",
  },
  {
    __typename: "StatusContext",
    context: "lint",
    state: "FAILURE",
    targetUrl: "https://example.test/2",
  },
  { name: "deploy", status: "IN_PROGRESS", conclusion: "" },
  { state: "PENDING" },
  { name: "skip", conclusion: "SKIPPED" },
  { conclusion: "NEUTRAL" },
  null,
]);
assert.equal(checks.length, 6);
assert.equal(checks[0].name, "build");
assert.equal(checks[0].bucket, "pass");
assert.equal(checks[0].url, "https://example.test/1");
assert.equal(checks[0].workflow, "CI");
assert.equal(checks[1].name, "lint");
assert.equal(checks[1].bucket, "fail");
assert.equal(checks[1].url, "https://example.test/2");
assert.equal(checks[2].bucket, "pending");
assert.equal(checks[3].name, "check");
assert.equal(checks[3].bucket, "pending");
assert.equal(checks[4].bucket, "skipped");
assert.equal(checks[5].bucket, "neutral");

const wrappedChecks = normalizeChecks({ nodes: [{ name: "wrapped", conclusion: "SUCCESS" }] });
assert.equal(wrappedChecks.length, 1);
assert.equal(wrappedChecks[0].bucket, "pass");
assert.deepEqual(normalizeChecks(null), []);

assert.deepEqual(summarizeChecks(checks), {
  total: 6,
  pass: 1,
  fail: 1,
  pending: 2,
  skipped: 1,
  neutral: 1,
  status: "failure",
});
assert.equal(summarizeChecks([]).status, "none");
assert.equal(
  summarizeChecks([{ name: "a", status: "COMPLETED", conclusion: "SUCCESS", bucket: "pass", url: null, workflow: null }]).status,
  "success",
);
assert.equal(
  summarizeChecks([{ name: "a", status: "IN_PROGRESS", conclusion: null, bucket: "pending", url: null, workflow: null }]).status,
  "pending",
);

// 3. PR JSON parsing.
const prList = parseGhPrListJson(
  JSON.stringify([
    {
      number: 42,
      title: "Fix login",
      state: "OPEN",
      isDraft: false,
      url: "https://github.com/o/r/pull/42",
      headRefName: "infinite/fix-login-abcd",
      baseRefName: "master",
      mergeable: "MERGEABLE",
      reviewDecision: "APPROVED",
      additions: 10,
      deletions: 2,
      updatedAt: "2026-01-01T00:00:00Z",
      statusCheckRollup: [
        { name: "test", status: "COMPLETED", conclusion: "SUCCESS" },
        { context: "build", state: "FAILURE" },
      ],
    },
  ]),
);
assert.equal(prList?.number, 42);
assert.equal(prList?.title, "Fix login");
assert.equal(prList?.state, "OPEN");
assert.equal(prList?.isDraft, false);
assert.equal(prList?.baseRefName, "master");
assert.equal(prList?.reviewDecision, "APPROVED");
assert.equal(prList?.checks.length, 2);
assert.equal(prList?.checks[0].bucket, "pass");
assert.equal(prList?.checks[1].bucket, "fail");
assert.equal(parseGhPrListJson("[]"), null);
assert.equal(parseGhPrListJson(""), null);
assert.equal(parseGhPrListJson(JSON.stringify({ number: 7, title: "single" }))?.number, 7);
assert.throws(() => parseGhPrListJson("not json"), /Failed to parse gh output/);

// 4. PR create args and URL parsing.
assert.deepEqual(
  buildPrCreateArgs({
    branch: " infinite/task ",
    baseBranch: " master ",
    title: " Add feature ",
    body: "Body text",
  }),
  [
    "pr",
    "create",
    "--head",
    "infinite/task",
    "--base",
    "master",
    "--title",
    "Add feature",
    "--body",
    "Body text",
  ],
);
assert.deepEqual(
  buildPrCreateArgs({
    branch: "b",
    baseBranch: "main",
    title: "t",
    body: "",
    draft: true,
  }).slice(-1),
  ["--draft"],
);
assert.throws(() => buildPrCreateArgs({ branch: "", baseBranch: "main", title: "t" }), /Task branch is required/);
assert.throws(() => buildPrCreateArgs({ branch: "b", baseBranch: "", title: "t" }), /Base branch is required/);
assert.throws(() => buildPrCreateArgs({ branch: "b", baseBranch: "main", title: " " }), /PR title is required/);
assert.equal(
  parsePrCreateUrl("Creating pull request...\nhttps://github.com/o/r/pull/99\n"),
  "https://github.com/o/r/pull/99",
);
assert.equal(parsePrCreateUrl("no url"), null);

// 5. Dashboard row orchestration with a fake runner.
const task: DashboardTask = {
  id: "task-1",
  projectId: "proj-1",
  name: "Fix login",
  branch: "infinite/fix-login-abcd",
  baseBranch: "master",
  directory: "/wt/task-1",
  port: 4100,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
};

const gitCalls: string[][] = [];
const ghCalls: string[][] = [];
const runner: TaskRunner = {
  runGit: async (args): Promise<CommandResult> => {
    gitCalls.push(args);
    if (args[0] === "status") {
      return { ok: true, stdout: "## infinite/fix-login-abcd...origin/x [ahead 3]\n M file.ts\n", stderr: "", exitCode: 0 };
    }
    if (args[0] === "rev-list" && args[2] === "master..HEAD") {
      return { ok: true, stdout: "3\n", stderr: "", exitCode: 0 };
    }
    if (args[0] === "rev-list") {
      return { ok: true, stdout: "1\n", stderr: "", exitCode: 0 };
    }
    return { ok: true, stdout: "", stderr: "", exitCode: 0 };
  },
  runGh: async (args): Promise<CommandResult> => {
    ghCalls.push(args);
    return {
      ok: true,
      stdout: JSON.stringify([{ number: 5, title: "Fix", state: "OPEN", url: "https://x/pull/5", statusCheckRollup: [] }]),
      stderr: "",
      exitCode: 0,
    };
  },
};

const row = await loadTaskDashboardRow(task, runner);
assert.equal(row.task.id, "task-1");
assert.equal(row.git.branch, "infinite/fix-login-abcd");
assert.equal(row.git.ahead, 3);
assert.equal(row.git.behind, 1);
assert.equal(row.git.unstaged, 1);
assert.equal(row.git.changedFiles, 1);
assert.equal(row.git.error, null);
assert.equal(row.pr.available, true);
assert.equal(row.pr.reason, null);
assert.equal(row.pr.pullRequest?.number, 5);
assert.ok(gitCalls.some((args) => args[0] === "status" && args.includes("--porcelain=v1")));
assert.ok(gitCalls.some((args) => args[0] === "rev-list" && args[2] === "master..HEAD"));
assert.ok(ghCalls[0].includes("--head"));
assert.ok(ghCalls[0].includes(task.branch));
assert.ok(ghCalls[0].includes(PR_DASHBOARD_JSON_FIELDS));
assert.ok(PR_DASHBOARD_JSON_FIELDS.includes("statusCheckRollup"));

const failRunner: TaskRunner = {
  runGit: async (args) => {
    if (args[0] === "status") {
      return { ok: false, stdout: "", stderr: "not a git repository", exitCode: 128 };
    }
    return { ok: false, stdout: "", stderr: "base missing", exitCode: 128 };
  },
  runGh: async () => ({ ok: false, stdout: "", stderr: "gh not found", exitCode: 127 }),
};
const failedRow = await loadTaskDashboardRow(task, failRunner);
assert.equal(failedRow.git.error, "not a git repository");
assert.equal(failedRow.git.clean, true);
assert.equal(failedRow.pr.available, false);
assert.equal(failedRow.pr.reason, "gh not found");

const noBranchRow = await loadTaskDashboardRow({ ...task, branch: "" }, failRunner);
assert.equal(noBranchRow.pr.available, false);
assert.equal(noBranchRow.pr.reason, "Task has no branch");

const badJsonRow = await loadTaskDashboardRow(task, {
  ...failRunner,
  runGit: async () => ({ ok: true, stdout: "", stderr: "", exitCode: 0 }),
  runGh: async () => ({ ok: true, stdout: "not json", stderr: "", exitCode: 0 }),
});
assert.equal(badJsonRow.pr.available, false);
assert.equal(badJsonRow.pr.reason, "Failed to parse gh output");

// 6. PR creation orchestration.
const createGitCalls: string[][] = [];
const createGhCalls: string[][] = [];
const createRunner: TaskRunner = {
  runGit: async (args) => {
    createGitCalls.push(args);
    return { ok: true, stdout: "", stderr: "", exitCode: 0 };
  },
  runGh: async (args) => {
    createGhCalls.push(args);
    if (args[1] === "create") {
      return { ok: true, stdout: "https://github.com/o/r/pull/77\n", stderr: "", exitCode: 0 };
    }
    return {
      ok: true,
      stdout: JSON.stringify([{ number: 77, title: "T", state: "OPEN", url: "https://github.com/o/r/pull/77", statusCheckRollup: [] }]),
      stderr: "",
      exitCode: 0,
    };
  },
};
const created = await createTaskPullRequest({
  task,
  runner: createRunner,
  title: "T",
  body: "B",
});
assert.equal(created.ok, true);
assert.equal(created.url, "https://github.com/o/r/pull/77");
assert.equal(created.pullRequest?.number, 77);
assert.deepEqual(createGitCalls[0], ["push", "-u", "origin", task.branch]);
assert.equal(createGhCalls[0][0], "pr");
assert.equal(createGhCalls[0][1], "create");
assert.ok(createGhCalls[0].includes("--head"));
assert.ok(createGhCalls[0].includes(task.branch));
assert.ok(createGhCalls[0].includes("master"));

const noPushGit: string[][] = [];
await createTaskPullRequest({
  task,
  runner: {
    runGit: async (args) => {
      noPushGit.push(args);
      return { ok: true, stdout: "", stderr: "", exitCode: 0 };
    },
    runGh: createRunner.runGh,
  },
  title: "T",
  push: false,
});
assert.equal(noPushGit.length, 0);

let ghCalled = false;
await assert.rejects(
  () =>
    createTaskPullRequest({
      task,
      runner: {
        runGit: async () => ({ ok: false, stdout: "", stderr: "push rejected", exitCode: 1 }),
        runGh: async () => {
          ghCalled = true;
          return { ok: true, stdout: "", stderr: "", exitCode: 0 };
        },
      },
      title: "T",
    }),
  /push rejected/,
);
assert.equal(ghCalled, false);

await assert.rejects(
  () =>
    createTaskPullRequest({
      task,
      runner: { runGit: async () => ({ ok: true, stdout: "", stderr: "", exitCode: 0 }), runGh: createRunner.runGh },
      title: " ",
    }),
  /PR title is required/,
);

await assert.rejects(
  () =>
    createTaskPullRequest({
      task,
      runner: {
        runGit: async () => ({ ok: true, stdout: "", stderr: "", exitCode: 0 }),
        runGh: async () => ({ ok: false, stdout: "", stderr: "already exists", exitCode: 1 }),
      },
      title: "T",
    }),
  /already exists/,
);

console.log("task-dashboard.check: ok");
