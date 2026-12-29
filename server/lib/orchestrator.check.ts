// Run: node_modules/.bin/tsx server/lib/orchestrator.check.ts
import assert from "node:assert/strict";
import {
  DEFAULT_MAX_CONCURRENCY,
  DEFAULT_MAX_WORKERS,
  MAX_CONCURRENCY_CAP,
  MAX_WORKERS_CAP,
  canRetryWorker,
  formatEventDigest,
  isOrchestrationActive,
  isWorkerActive,
  normalizeLimits,
  orchestratorMcpServer,
} from "./orchestrator.js";
import { toAcpMcpServers } from "./harness/acp.js";

assert.deepEqual(normalizeLimits({}), {
  maxConcurrency: DEFAULT_MAX_CONCURRENCY,
  maxWorkers: DEFAULT_MAX_WORKERS,
});
assert.deepEqual(normalizeLimits({ maxConcurrency: 99, maxWorkers: 999 }), {
  maxConcurrency: MAX_CONCURRENCY_CAP,
  maxWorkers: MAX_WORKERS_CAP,
});
assert.deepEqual(normalizeLimits({ maxConcurrency: 0, maxWorkers: -3 }), {
  maxConcurrency: 1,
  maxWorkers: 1,
});
assert.deepEqual(normalizeLimits({ maxConcurrency: 2.9, maxWorkers: "8" }), {
  maxConcurrency: 2,
  maxWorkers: DEFAULT_MAX_WORKERS,
});

assert.equal(isWorkerActive("queued"), true);
assert.equal(isWorkerActive("running"), true);
assert.equal(isWorkerActive("waiting"), true);
assert.equal(isWorkerActive("done"), false);
assert.equal(isWorkerActive("error"), false);
assert.equal(isWorkerActive("cancelled"), false);

assert.equal(isOrchestrationActive("idle"), true);
assert.equal(isOrchestrationActive("running"), true);
assert.equal(isOrchestrationActive("waiting"), true);
assert.equal(isOrchestrationActive("done"), false);
assert.equal(isOrchestrationActive("error"), false);
assert.equal(isOrchestrationActive("cancelled"), false);

assert.equal(canRetryWorker("error"), true);
assert.equal(canRetryWorker("cancelled"), true);
assert.equal(canRetryWorker("running"), false);
assert.equal(canRetryWorker("done"), false);

const digest = formatEventDigest([
  {
    kind: "worker_done",
    workerId: "w1",
    payload: { name: "worker-1", resultSummary: "Implemented feature" },
  },
  {
    kind: "worker_feedback",
    workerId: "w2",
    payload: { name: "worker-2", message: "Blocked on API key" },
  },
  {
    kind: "worker_error",
    workerId: "w3",
    payload: { name: "worker-3", error: "Tests failed" },
  },
]);
assert.match(digest, /worker_done · worker-1: Implemented feature/);
assert.match(digest, /worker_feedback · worker-2: Blocked on API key/);
assert.match(digest, /worker_error · worker-3: Tests failed/);
assert.equal(digest.split("\n").length, 3);

const mcp = orchestratorMcpServer("tok-123");
assert.equal(mcp.name, "infinite-orchestrator");
assert.equal(mcp.command, process.execPath);
assert.match(mcp.env?.INFINITE_MCP_URL ?? "", /\/api\/orchestrator\/mcp$/);
assert.equal(mcp.env?.INFINITE_MCP_TOKEN, "tok-123");
assert.ok(mcp.args?.[0].endsWith("orchestration-mcp-bridge.mjs"));

const acp = toAcpMcpServers([
  {
    name: "infinite-orchestrator",
    command: "node",
    args: ["bridge.mjs"],
    env: { TOKEN: "abc" },
  },
  {
    name: "remote",
    url: "http://localhost:1234/mcp",
    headers: { Authorization: "Bearer x" },
  },
]);
assert.deepEqual(acp[0], {
  name: "infinite-orchestrator",
  command: "node",
  args: ["bridge.mjs"],
  env: [{ name: "TOKEN", value: "abc" }],
});
assert.deepEqual(acp[1], {
  type: "http",
  name: "remote",
  url: "http://localhost:1234/mcp",
  headers: [{ name: "Authorization", value: "Bearer x" }],
});
assert.deepEqual(toAcpMcpServers(undefined), []);

console.log("orchestrator.check: ok");
