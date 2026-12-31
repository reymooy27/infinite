// Run: node_modules/.bin/tsx server/lib/harness/acp-mcp.check.ts
import assert from "node:assert/strict";
import { toAcpMcpServers } from "./acp.js";
import { buildArgs as claudeBuildArgs } from "./claude.js";
import { buildArgs as codexBuildArgs } from "./codex.js";
import type { RunHarnessOptions } from "./adapter.js";

assert.deepEqual(toAcpMcpServers([
  { name: "orch", command: "/usr/bin/node", args: ["bridge.mjs"], env: { TOKEN: "t" } },
]), [
  {
    name: "orch",
    command: "/usr/bin/node",
    args: ["bridge.mjs"],
    env: [{ name: "TOKEN", value: "t" }],
  },
]);
assert.deepEqual(toAcpMcpServers([
  { name: "http-orch", url: "http://127.0.0.1:7891/api/orchestrator/mcp", headers: { Authorization: "Bearer x" } },
]), [
  {
    type: "http",
    name: "http-orch",
    url: "http://127.0.0.1:7891/api/orchestrator/mcp",
    headers: [{ name: "Authorization", value: "Bearer x" }],
  },
]);
assert.deepEqual(toAcpMcpServers(undefined), []);

const base: RunHarnessOptions = {
  harness: "claude",
  directory: "/tmp",
  prompt: "hi",
  signal: new AbortController().signal,
  onEvent: () => {},
  mcpServers: [
    {
      name: "infinite-orchestrator",
      command: "/usr/bin/node",
      args: ["/repo/server/lib/orchestration-mcp-bridge.mjs"],
      env: {
        INFINITE_MCP_URL: "http://127.0.0.1:7891/api/orchestrator/mcp",
        INFINITE_MCP_TOKEN: "tok",
      },
    },
  ],
};

const claudeArgs = claudeBuildArgs(base, false);
const configIndex = claudeArgs.indexOf("--mcp-config");
assert.ok(configIndex >= 0, "claude CLI gets --mcp-config");
const claudeConfig = JSON.parse(claudeArgs[configIndex + 1]);
assert.equal(claudeConfig.mcpServers["infinite-orchestrator"].command, "/usr/bin/node");
assert.equal(
  claudeConfig.mcpServers["infinite-orchestrator"].env.INFINITE_MCP_TOKEN,
  "tok",
);
assert.ok(claudeArgs.indexOf("--mcp-config") > -1);
assert.equal(
  claudeBuildArgs({ ...base, harness: "claude", mcpServers: undefined }, false).includes(
    "--mcp-config",
  ),
  false,
);

const codexArgs = codexBuildArgs({ ...base, harness: "codex" });
assert.ok(
  codexArgs.some(
    (arg) =>
      arg ===
      'mcp_servers.infinite-orchestrator.command="/usr/bin/node"',
  ),
  "codex CLI gets mcp server command override",
);
assert.ok(
  codexArgs.includes(
    'mcp_servers.infinite-orchestrator.args=["/repo/server/lib/orchestration-mcp-bridge.mjs"]',
  ),
);
assert.ok(
  codexArgs.includes(
    'mcp_servers.infinite-orchestrator.env.INFINITE_MCP_TOKEN="tok"',
  ),
);

console.log("acp-mcp.check: ok");
