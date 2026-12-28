import assert from "node:assert/strict";
import {
  buildAgentConfigUrl,
  countConfiguredRules,
  formatPolicyList,
  mcpServerEndpoint,
  missingSecretCount,
  splitPolicyList,
  totalSecretCount,
  transportLabel,
  type McpServerSummary,
  type RuleEntry,
  type SecretFileEntry,
} from "./agent-config.js";

assert.deepEqual(splitPolicyList(" bash \n\n git \n"), ["bash", "git"]);
assert.deepEqual(splitPolicyList(""), []);
assert.equal(formatPolicyList(["bash", "git"]), "bash\ngit");

assert.equal(transportLabel("stdio"), "stdio");
assert.equal(transportLabel("SSE"), "SSE");
assert.equal(transportLabel("streamable-http"), "HTTP");
assert.equal(transportLabel("unknown"), "Unknown");
assert.equal(transportLabel(""), "Unknown");
assert.equal(transportLabel("grpc"), "grpc");

const stdioServer: McpServerSummary = {
  name: "files",
  transport: "stdio",
  command: "npx",
  url: null,
  args: ["-y", "server"],
  envKeys: [],
};
assert.equal(mcpServerEndpoint(stdioServer), "npx -y server");
const httpServer: McpServerSummary = {
  ...stdioServer,
  name: "remote",
  transport: "http",
  command: null,
  url: "https://mcp.test",
  args: [],
};
assert.equal(mcpServerEndpoint(httpServer), "https://mcp.test");
assert.equal(
  mcpServerEndpoint({ ...stdioServer, command: null, args: [] }),
  "Not configured",
);

const rules: RuleEntry[] = [
  { id: "agents", label: "AGENTS.md", path: "AGENTS.md", exists: true, content: "" },
  { id: "claude", label: "CLAUDE.md", path: "CLAUDE.md", exists: false, content: "" },
];
assert.equal(countConfiguredRules(rules), 1);

const secrets: SecretFileEntry[] = [
  {
    file: ".env",
    keys: [
      { key: "A", hasValue: true },
      { key: "B", hasValue: false },
    ],
  },
  { file: ".env.local", keys: [{ key: "C", hasValue: false }] },
];
assert.equal(totalSecretCount(secrets), 3);
assert.equal(missingSecretCount(secrets), 2);
assert.equal(buildAgentConfigUrl("task 1"), "/api/projects/task%201/agent-config");

console.log("agent-config.check: ok");
