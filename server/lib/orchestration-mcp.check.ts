// Run: node_modules/.bin/tsx server/lib/orchestration-mcp.check.ts
import assert from "node:assert/strict";
import {
  LEAD_TOOLS,
  WORKER_TOOLS,
  handleMcpMessage,
  isToolAllowed,
  toolsForRole,
} from "./orchestration-mcp.js";
import type { McpAuthContext } from "./orchestrator.js";

const lead: McpAuthContext = { role: "lead", orchestrationId: "orch-1" };
const worker: McpAuthContext = { role: "worker", orchestrationId: "orch-1", workerId: "w-1" };

assert.deepEqual(
  LEAD_TOOLS.map((t) => t.name),
  [
    "spawn_worker",
    "list_workers",
    "send_worker_message",
    "wait_for_workers",
    "get_worker_output",
    "get_worker_diff",
    "answer_worker",
    "stop_worker",
    "retry_worker",
    "finish_orchestration",
  ],
);
assert.deepEqual(
  WORKER_TOOLS.map((t) => t.name),
  ["feedback_to_orchestrator"],
);
assert.equal(toolsForRole("worker").length, 1);
assert.equal(isToolAllowed("worker", "feedback_to_orchestrator"), true);
assert.equal(isToolAllowed("worker", "spawn_worker"), false);
assert.equal(isToolAllowed("lead", "feedback_to_orchestrator"), false);

for (const tool of [...LEAD_TOOLS, ...WORKER_TOOLS]) {
  assert.ok(tool.description.length > 10, `${tool.name} has description`);
  assert.equal((tool.inputSchema as Record<string, unknown>).type, "object");
}

const init = await handleMcpMessage(
  {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "check" } },
  },
  lead,
);
assert.equal(init?.id, 1);
const initResult = init?.result as Record<string, unknown>;
assert.equal(initResult.protocolVersion, "2025-06-18");
const serverInfo = initResult.serverInfo as Record<string, unknown>;
assert.equal(serverInfo.name, "infinite-orchestrator");
assert.ok((initResult.capabilities as Record<string, unknown>).tools);

assert.equal(
  await handleMcpMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, lead),
  null,
);

const leadList = await handleMcpMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" }, lead);
const leadTools = (leadList?.result as { tools: Array<{ name: string }> }).tools;
assert.equal(leadTools.length, LEAD_TOOLS.length);
assert.ok(leadTools.some((t) => t.name === "spawn_worker"));

const workerList = await handleMcpMessage({ jsonrpc: "2.0", id: 3, method: "tools/list" }, worker);
const workerTools = (workerList?.result as { tools: Array<{ name: string }> }).tools;
assert.deepEqual(workerTools.map((t) => t.name), ["feedback_to_orchestrator"]);

// Worker token cannot invoke lead tools even if it guesses the name.
const forbidden = await handleMcpMessage(
  {
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { name: "spawn_worker", arguments: { prompt: "escape" } },
  },
  worker,
);
assert.equal(forbidden?.error?.code, -32602);
assert.match(forbidden?.error?.message ?? "", /not available/);

// Lead token cannot invoke worker-only tool.
const forbiddenLead = await handleMcpMessage(
  {
    jsonrpc: "2.0",
    id: 5,
    method: "tools/call",
    params: { name: "feedback_to_orchestrator", arguments: { kind: "done", message: "x" } },
  },
  lead,
);
assert.equal(forbiddenLead?.error?.code, -32602);

// Tool-level validation errors are returned as isError results.
const badFeedback = await handleMcpMessage(
  {
    jsonrpc: "2.0",
    id: 6,
    method: "tools/call",
    params: { name: "feedback_to_orchestrator", arguments: { message: "missing kind" } },
  },
  worker,
);
const badResult = badFeedback?.result as { isError: boolean; content: Array<{ text: string }> };
assert.equal(badResult.isError, true);
assert.match(badResult.content[0].text, /kind is required/);

const unknownMethod = await handleMcpMessage(
  { jsonrpc: "2.0", id: 7, method: "resources/list" },
  lead,
);
assert.equal(unknownMethod?.error?.code, -32601);

const ping = await handleMcpMessage({ jsonrpc: "2.0", id: 8, method: "ping" }, lead);
assert.deepEqual(ping?.result, {});

console.log("orchestration-mcp.check: ok");
