import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AGENT_CONFIG_READ_PATHS,
  buildPowerShellReadAllCommand,
  buildRemoteReadAllCommand,
  parseRemoteReadAllOutput,
} from "./agent-config.js";

// The Agent Config panel reads rules + MCP + permissions + env files. They must
// all come from ONE remote command so a single SSH connection covers the load.
assert.ok(AGENT_CONFIG_READ_PATHS.includes("AGENTS.md"));
assert.ok(AGENT_CONFIG_READ_PATHS.includes(".mcp.json"));
assert.ok(AGENT_CONFIG_READ_PATHS.includes(".infinite/permissions.json"));
assert.ok(AGENT_CONFIG_READ_PATHS.includes(".env"));
assert.equal(AGENT_CONFIG_READ_PATHS.length, 15);

const posix = buildRemoteReadAllCommand("/srv/app");
assert.equal(
  posix.split("if [ -f ").length - 1,
  AGENT_CONFIG_READ_PATHS.length,
  "every path must be handled in the same command",
);
assert.equal(posix.includes("\n"), false, "the batch must be a single command line");

// End to end against a real shell: present, missing, and nested files.
const dir = mkdtempSync(join(tmpdir(), "infinite-agent-config-"));
try {
  mkdirSync(join(dir, ".github"), { recursive: true });
  writeFileSync(join(dir, "AGENTS.md"), "# Rules\nline two\n");
  writeFileSync(join(dir, ".mcp.json"), '{"mcpServers":{}}');
  writeFileSync(join(dir, ".github", "copilot-instructions.md"), "copilot");

  const stdout = execFileSync("sh", ["-c", buildRemoteReadAllCommand(dir)], {
    encoding: "utf8",
  });
  const parsed = parseRemoteReadAllOutput(stdout);

  assert.deepEqual(parsed.get("AGENTS.md"), {
    found: true,
    content: "# Rules\nline two\n",
  });
  assert.equal(parsed.get(".mcp.json")?.content, '{"mcpServers":{}}');
  assert.equal(parsed.get(".github/copilot-instructions.md")?.content, "copilot");
  assert.deepEqual(parsed.get("CLAUDE.md"), { found: false, content: null });
  assert.deepEqual(parsed.get(".env"), { found: false, content: null });
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// A path with a quote must not break out of the generated shell command.
const tricky = buildRemoteReadAllCommand("/srv/app", ["it's.txt"]);
assert.ok(tricky.includes("it'\\''s.txt'"));

// Windows hosts get the same batch as one PowerShell program.
const pwsh = buildPowerShellReadAllCommand("C:\\app");
assert.equal(
  pwsh.split("Test-Path -LiteralPath").length - 1,
  AGENT_CONFIG_READ_PATHS.length,
);

// Unknown or truncated output never invents content.
const partial = parseRemoteReadAllOutput("@@INFINITE_FILE:.mcp.json:FOUND:");
assert.deepEqual(partial.get(".mcp.json"), { found: true, content: "" });
assert.equal(parseRemoteReadAllOutput("garbage").size, 0);
