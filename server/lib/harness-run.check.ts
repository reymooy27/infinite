import assert from "node:assert/strict";
import { buildArgs } from "./harness-run.js";
import { resolveHarnessBin } from "./harness-bin.js";

const base = {
  harness: "codex" as const,
  directory: "/tmp",
  prompt: "hi",
  signal: new AbortController().signal,
  onEvent: () => {},
};

const fresh = buildArgs({ ...base }, false);
assert.equal(fresh[0], "exec", "fresh run starts with exec");
assert.equal(fresh[1], "hi", "prompt is positional after exec");
assert.ok(fresh.includes("--sandbox"), "fresh exec accepts --sandbox");

const resumed = buildArgs({ ...base, resume: "abc-123" }, false);
assert.deepEqual(resumed.slice(0, 5), ["exec", "resume", "abc-123", "hi", "--json"], "resume order");
assert.ok(!resumed.includes("--sandbox"), "exec resume rejects --sandbox");
assert.ok(!resumed.includes("--skip-git-repo-check"), "exec resume rejects --skip-git-repo-check");
assert.ok(
  resumed.includes("sandbox_mode=danger-full-access"),
  "build mode bypasses the codex sandbox on resume",
);

const claude = buildArgs({ ...base, harness: "claude", resume: "s1" }, false);
assert.ok(claude.includes("--resume") && claude.includes("s1"), "claude uses --resume");
assert.ok(
  claude.includes("--dangerously-skip-permissions") &&
    claude.includes("bypassPermissions"),
  "build mode bypasses claude permissions",
);
const planClaude = buildArgs({ ...base, harness: "claude", mode: "plan" }, false);
assert.ok(
  planClaude.includes("plan") && !planClaude.includes("--dangerously-skip-permissions"),
  "plan mode stays read-only",
);

assert.equal(typeof resolveHarnessBin("codex"), "string", "resolver returns a path/bare name");

console.log("harness-run.check: ok");
