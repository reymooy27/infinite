import assert from "node:assert/strict";
import {
  buildPowerShellReadFileCommand,
  buildPowerShellWriteFileCommand,
  buildRemoteReadFileCommand,
  buildRemoteWriteFileCommand,
  ENV_FILE_NAMES,
  findRuleFile,
  isAllowedAgentConfigWritePath,
  isAllowedRulePath,
  MCP_CONFIG_PATH,
  parseEnvSecretKeys,
  parseMcpConfig,
  parsePermissions,
  parseRemoteReadFileOutput,
  PERMISSIONS_PATH,
  RULE_FILES,
  serializePermissions,
  validatePermissionInput,
} from "./agent-config.js";

// 1. Rule file allowlist.
assert.equal(findRuleFile("agents")?.path, "AGENTS.md");
assert.equal(findRuleFile("CLAUDE.md")?.id, "claude");
assert.equal(findRuleFile(".github/copilot-instructions.md")?.label, "Copilot instructions");
assert.equal(findRuleFile("../../etc/passwd"), null);
assert.equal(findRuleFile(""), null);
assert.equal(isAllowedRulePath("AGENTS.md"), true);
assert.equal(isAllowedRulePath(".windsurfrules"), true);
assert.equal(isAllowedRulePath("random.md"), false);
assert.equal(isAllowedAgentConfigWritePath(MCP_CONFIG_PATH), true);
assert.equal(isAllowedAgentConfigWritePath(PERMISSIONS_PATH), true);
assert.equal(isAllowedAgentConfigWritePath(".env"), false);
assert.ok(RULE_FILES.length >= 5);

// 2. Env secret key parsing never needs values.
const envKeys = parseEnvSecretKeys(
  [
    "# comment",
    "",
    "DATABASE_URL=postgres://secret",
    "export API_KEY='abc'",
    "EMPTY=",
    "QUOTED_EMPTY=\"\"",
    "NO_EQUALS",
    "1BAD=value",
    "DATABASE_URL=duplicate",
    "  SPACED = value ",
  ].join("\n"),
);
assert.deepEqual(envKeys, [
  { key: "DATABASE_URL", hasValue: true },
  { key: "API_KEY", hasValue: true },
  { key: "EMPTY", hasValue: false },
  { key: "QUOTED_EMPTY", hasValue: false },
  { key: "SPACED", hasValue: true },
]);
assert.deepEqual(parseEnvSecretKeys(""), []);
assert.ok(!JSON.stringify(envKeys).includes("postgres"));
assert.ok(ENV_FILE_NAMES.includes(".env"));
assert.ok(ENV_FILE_NAMES.includes(".env.local"));

// 3. MCP config parsing.
assert.deepEqual(parseMcpConfig(null), { valid: true, error: null, servers: [] });
assert.deepEqual(parseMcpConfig("   "), { valid: true, error: null, servers: [] });
assert.equal(parseMcpConfig("{bad").valid, false);
assert.ok(parseMcpConfig("[]").error?.includes("JSON object"));
assert.ok(parseMcpConfig("{\"mcpServers\": 5}").error?.includes("mcpServers"));

const mcp = parseMcpConfig(
  JSON.stringify({
    mcpServers: {
      files: {
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"],
        env: { SECRET_TOKEN: "supersecret", DEBUG: "1" },
      },
      remote: {
        type: "http",
        url: "https://mcp.example.test/sse",
        env: { AUTH: "hidden" },
      },
      legacy: { url: "https://legacy.example.test" },
      custom: { transport: "sse", command: " " },
      broken: "not-an-object",
    },
  }),
);
assert.equal(mcp.valid, true);
assert.equal(mcp.error, null);
assert.deepEqual(
  mcp.servers.map((server) => server.name),
  ["custom", "files", "legacy", "remote"],
);
const filesServer = mcp.servers.find((server) => server.name === "files");
assert.equal(filesServer?.transport, "stdio");
assert.equal(filesServer?.command, "npx");
assert.deepEqual(filesServer?.args, ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"]);
assert.deepEqual(filesServer?.envKeys, ["DEBUG", "SECRET_TOKEN"]);
assert.ok(!JSON.stringify(mcp).includes("supersecret"));
assert.ok(!JSON.stringify(mcp).includes("hidden"));
const remoteServer = mcp.servers.find((server) => server.name === "remote");
assert.equal(remoteServer?.transport, "http");
assert.equal(remoteServer?.url, "https://mcp.example.test/sse");
assert.equal(remoteServer?.command, null);
const legacyServer = mcp.servers.find((server) => server.name === "legacy");
assert.equal(legacyServer?.transport, "http");
assert.equal(mcp.servers.find((server) => server.name === "custom")?.transport, "sse");

const arrayMcp = parseMcpConfig(
  JSON.stringify({ servers: [{ name: "arr", command: "node", args: "bad" }, { command: "x" }] }),
);
assert.equal(arrayMcp.valid, true);
assert.equal(arrayMcp.servers.length, 2);
assert.deepEqual(arrayMcp.servers[0].args, []);
assert.equal(arrayMcp.servers[1].name, "server-2");
assert.deepEqual(parseMcpConfig("{}").servers, []);

// 4. Permissions parsing/normalization.
assert.deepEqual(parsePermissions(null), { allow: [], deny: [], ask: [], error: null });
assert.equal(parsePermissions("{oops").error?.startsWith("Invalid JSON"), true);
assert.equal(parsePermissions("[]").error, "Permissions policy must be a JSON object");
const parsedPolicy = parsePermissions(
  JSON.stringify({
    allow: [" bash ", "bash", "", 5],
    deny: ["rm -rf"],
    ask: "invalid",
  }),
);
assert.deepEqual(parsedPolicy, {
  allow: ["bash"],
  deny: ["rm -rf"],
  ask: [],
  error: null,
});
const serialized = serializePermissions({
  allow: [" read ", "read"],
  deny: [" write "],
  ask: [" git "],
});
assert.equal(
  serialized,
  `${JSON.stringify({ allow: ["read"], deny: ["write"], ask: ["git"] }, null, 2)}\n`,
);
assert.deepEqual(parsePermissions(serialized), {
  allow: ["read"],
  deny: ["write"],
  ask: ["git"],
  error: null,
});
assert.equal(validatePermissionInput({ allow: ["bash"] }), null);
assert.equal(validatePermissionInput({ deny: [] }), null);
assert.equal(validatePermissionInput(null), "Permissions payload must be an object");
assert.equal(validatePermissionInput({ allow: "bash" }), "allow must be an array of strings");
assert.equal(validatePermissionInput({ ask: [1] }), "ask must contain only strings");

// 5. Remote command builders / decoders.
const readCmd = buildRemoteReadFileCommand("/repo", "AGENTS.md");
assert.ok(readCmd.includes("if [ -f '/repo/AGENTS.md' ]"));
assert.ok(readCmd.includes("base64 -- '/repo/AGENTS.md'"));
const encoded = Buffer.from("hello\nworld", "utf8").toString("base64");
assert.deepEqual(parseRemoteReadFileOutput(`FOUND:${encoded}\n`), {
  found: true,
  content: "hello\nworld",
});
assert.deepEqual(parseRemoteReadFileOutput("MISSING"), { found: false, content: null });
assert.deepEqual(parseRemoteReadFileOutput(""), { found: false, content: null });
assert.equal(parseRemoteReadFileOutput("nonsense").error, "Unexpected remote read output");

const writeCmd = buildRemoteWriteFileCommand("/repo", ".github/copilot-instructions.md", "hi");
assert.ok(writeCmd.includes("mkdir -p -- '/repo/.github'"));
assert.ok(writeCmd.includes(`> '/repo/.github/copilot-instructions.md'`));
assert.ok(writeCmd.includes(quoteBase64("hi")));

const psRead = buildPowerShellReadFileCommand("C:\\repo", "AGENTS.md");
assert.ok(psRead.includes("'C:/repo/AGENTS.md'"));
assert.ok(psRead.includes("Test-Path -LiteralPath"));
const psWrite = buildPowerShellWriteFileCommand("C:\\repo", ".mcp.json", "{}");
assert.ok(psWrite.includes("New-Item -ItemType Directory -Force"));
assert.ok(psWrite.includes("'C:/repo/.mcp.json'"));
assert.ok(psWrite.includes(quoteBase64("{}")));

function quoteBase64(value: string): string {
  return Buffer.from(value, "utf8").toString("base64");
}

console.log("agent-config.check: ok");
