import assert from "node:assert/strict";
import {
  checkBucketClass,
  checkBucketLabel,
  describeGitSummary,
  prStateLabel,
  summarizeTaskChecks,
  type TaskCheck,
  type TaskGitSummary,
  type TaskPullRequest,
} from "./task-dashboard.js";

const check = (
  name: string,
  bucket: TaskCheck["bucket"],
): TaskCheck => ({
  name,
  status: "COMPLETED",
  conclusion: null,
  bucket,
  url: null,
  workflow: null,
});

assert.deepEqual(summarizeTaskChecks([]), {
  total: 0,
  pass: 0,
  fail: 0,
  pending: 0,
  skipped: 0,
  neutral: 0,
  status: "none",
});
assert.deepEqual(
  summarizeTaskChecks([check("a", "pass"), check("b", "fail"), check("c", "pending")]),
  {
    total: 3,
    pass: 1,
    fail: 1,
    pending: 1,
    skipped: 0,
    neutral: 0,
    status: "failure",
  },
);
assert.equal(summarizeTaskChecks([check("a", "pass"), check("b", "pending")]).status, "pending");
assert.equal(summarizeTaskChecks([check("a", "pass"), check("b", "skipped")]).status, "success");

assert.equal(checkBucketLabel("pass"), "Passed");
assert.equal(checkBucketLabel("fail"), "Failed");
assert.equal(checkBucketLabel("pending"), "Pending");
assert.equal(checkBucketLabel("skipped"), "Skipped");
assert.equal(checkBucketLabel("neutral"), "Neutral");
assert.ok(checkBucketClass("pass").includes("emerald"));
assert.ok(checkBucketClass("fail").includes("rose"));
assert.ok(checkBucketClass("pending").includes("amber"));
assert.ok(checkBucketClass("skipped").includes("neutral"));
assert.ok(checkBucketClass("neutral").includes("sky"));

const git: TaskGitSummary = {
  branch: "main",
  ahead: 0,
  behind: 0,
  staged: 2,
  unstaged: 1,
  untracked: 3,
  conflicted: 0,
  changedFiles: 6,
  clean: false,
  error: null,
};
assert.equal(describeGitSummary(git), "2 staged · 1 modified · 3 untracked");
assert.equal(
  describeGitSummary({ ...git, conflicted: 1 }),
  "2 staged · 1 modified · 3 untracked · 1 conflict",
);
assert.equal(
  describeGitSummary({ ...git, staged: 0, unstaged: 0, untracked: 0, conflicted: 0, changedFiles: 0, clean: true }),
  "Clean working tree",
);
assert.equal(describeGitSummary({ ...git, error: "not a repo" }), "not a repo");

const pr: TaskPullRequest = {
  number: 1,
  title: "T",
  state: "OPEN",
  isDraft: false,
  url: "https://x/pull/1",
  headRefName: "b",
  baseRefName: "main",
  mergeable: null,
  reviewDecision: null,
  additions: 0,
  deletions: 0,
  updatedAt: "",
  checks: [],
};
assert.equal(prStateLabel(pr), "Open");
assert.equal(prStateLabel({ ...pr, isDraft: true }), "Draft");
assert.equal(prStateLabel({ ...pr, state: "MERGED" }), "Merged");
assert.equal(prStateLabel({ ...pr, state: "CLOSED" }), "Closed");
assert.equal(prStateLabel({ ...pr, state: "" }), "Unknown");

console.log("task-dashboard.check: ok");
