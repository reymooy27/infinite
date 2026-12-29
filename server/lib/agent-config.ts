export interface RuleFileDefinition {
  id: string;
  label: string;
  path: string;
}

export const RULE_FILES: RuleFileDefinition[] = [
  { id: "agents", label: "AGENTS.md", path: "AGENTS.md" },
  { id: "claude", label: "CLAUDE.md", path: "CLAUDE.md" },
  { id: "cursorrules", label: ".cursorrules", path: ".cursorrules" },
  { id: "windsurfrules", label: ".windsurfrules", path: ".windsurfrules" },
  {
    id: "copilot",
    label: "Copilot instructions",
    path: ".github/copilot-instructions.md",
  },
];

export const MCP_CONFIG_PATH = ".mcp.json";
export const PERMISSIONS_PATH = ".infinite/permissions.json";
export const AGENT_CONFIG_MAX_BYTES = 200 * 1024;

export const ENV_FILE_NAMES = [
  ".env",
  ".env.local",
  ".env.development",
  ".env.development.local",
  ".env.production",
  ".env.production.local",
  ".env.test",
  ".env.test.local",
];

export function findRuleFile(idOrPath: string): RuleFileDefinition | null {
  const key = idOrPath.trim();
  if (!key) return null;
  return (
    RULE_FILES.find((rule) => rule.id === key || rule.path === key) ?? null
  );
}

export interface McpServerSummary {
  name: string;
  transport: string;
  command: string | null;
  url: string | null;
  args: string[];
  envKeys: string[];
}

export interface McpParseResult {
  valid: boolean;
  error: string | null;
  servers: McpServerSummary[];
}

function normalizeTransport(entry: Record<string, unknown>): string {
  if (typeof entry.type === "string" && entry.type.trim()) {
    return entry.type.trim().toLowerCase();
  }
  if (typeof entry.transport === "string" && entry.transport.trim()) {
    return entry.transport.trim().toLowerCase();
  }
  if (typeof entry.command === "string" && entry.command.trim()) return "stdio";
  if (typeof entry.url === "string" && entry.url.trim()) return "http";
  return "unknown";
}

function summarizeMcpServer(
  name: string,
  raw: unknown,
): McpServerSummary | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const entry = raw as Record<string, unknown>;
  const args = Array.isArray(entry.args)
    ? entry.args.filter((arg): arg is string => typeof arg === "string")
    : [];
  const envKeys =
    entry.env &&
    typeof entry.env === "object" &&
    !Array.isArray(entry.env)
      ? Object.keys(entry.env as Record<string, unknown>).sort()
      : [];
  return {
    name,
    transport: normalizeTransport(entry),
    command:
      typeof entry.command === "string" && entry.command.trim()
        ? entry.command.trim()
        : null,
    url:
      typeof entry.url === "string" && entry.url.trim()
        ? entry.url.trim()
        : null,
    args,
    envKeys,
  };
}

export function parseMcpConfig(content: string | null): McpParseResult {
  if (content === null || !content.trim()) {
    return { valid: true, error: null, servers: [] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch (error) {
    return {
      valid: false,
      error: `Invalid JSON: ${error instanceof Error ? error.message : "parse error"}`,
      servers: [],
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      valid: false,
      error: "MCP config must be a JSON object",
      servers: [],
    };
  }
  const root = parsed as Record<string, unknown>;
  const rawServers = root.mcpServers ?? root.servers;
  if (rawServers === undefined) {
    return { valid: true, error: null, servers: [] };
  }
  if (Array.isArray(rawServers)) {
    const servers: McpServerSummary[] = [];
    for (const item of rawServers) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Record<string, unknown>;
      const name =
        typeof entry.name === "string" && entry.name.trim()
          ? entry.name.trim()
          : `server-${servers.length + 1}`;
      const summary = summarizeMcpServer(name, entry);
      if (summary) servers.push(summary);
    }
    return { valid: true, error: null, servers };
  }
  if (!rawServers || typeof rawServers !== "object") {
    return {
      valid: false,
      error: "mcpServers must be an object mapping server names to configs",
      servers: [],
    };
  }
  const servers: McpServerSummary[] = [];
  for (const [name, raw] of Object.entries(
    rawServers as Record<string, unknown>,
  )) {
    const summary = summarizeMcpServer(name, raw);
    if (summary) servers.push(summary);
  }
  servers.sort((a, b) => a.name.localeCompare(b.name));
  return { valid: true, error: null, servers };
}

export interface PermissionPolicy {
  allow: string[];
  deny: string[];
  ask: string[];
  error: string | null;
}

export function normalizeStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const list: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    list.push(trimmed);
  }
  return list;
}

export function parsePermissions(content: string | null): PermissionPolicy {
  if (content === null || !content.trim()) {
    return { allow: [], deny: [], ask: [], error: null };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch (error) {
    return {
      allow: [],
      deny: [],
      ask: [],
      error: `Invalid JSON: ${error instanceof Error ? error.message : "parse error"}`,
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      allow: [],
      deny: [],
      ask: [],
      error: "Permissions policy must be a JSON object",
    };
  }
  const root = parsed as Record<string, unknown>;
  return {
    allow: normalizeStringList(root.allow),
    deny: normalizeStringList(root.deny),
    ask: normalizeStringList(root.ask),
    error: null,
  };
}

export function serializePermissions(input: {
  allow?: unknown;
  deny?: unknown;
  ask?: unknown;
}): string {
  const policy = {
    allow: normalizeStringList(input.allow),
    deny: normalizeStringList(input.deny),
    ask: normalizeStringList(input.ask),
  };
  return `${JSON.stringify(policy, null, 2)}\n`;
}

export function validatePermissionInput(input: unknown): string | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return "Permissions payload must be an object";
  }
  const record = input as Record<string, unknown>;
  for (const key of ["allow", "deny", "ask"]) {
    const value = record[key];
    if (value === undefined) continue;
    if (!Array.isArray(value)) return `${key} must be an array of strings`;
    if (value.some((item) => typeof item !== "string")) {
      return `${key} must contain only strings`;
    }
  }
  return null;
}

export interface EnvSecretKey {
  key: string;
  hasValue: boolean;
}

export function parseEnvSecretKeys(content: string): EnvSecretKey[] {
  const keys: EnvSecretKey[] = [];
  const seen = new Set<string>();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const withoutExport = line.startsWith("export ")
      ? line.slice("export ".length).trim()
      : line;
    const eq = withoutExport.indexOf("=");
    if (eq <= 0) continue;
    const key = withoutExport.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    const rawValue = withoutExport.slice(eq + 1).trim();
    const hasValue = rawValue.length > 0 && rawValue !== '""' && rawValue !== "''";
    if (!seen.has(key)) {
      seen.add(key);
      keys.push({ key, hasValue });
    } else if (hasValue) {
      const existing = keys.find((entry) => entry.key === key);
      if (existing) existing.hasValue = true;
    }
  }
  return keys;
}

export function isAllowedRulePath(relativePath: string): boolean {
  return RULE_FILES.some((rule) => rule.path === relativePath);
}

export function isAllowedAgentConfigWritePath(relativePath: string): boolean {
  return (
    isAllowedRulePath(relativePath) ||
    relativePath === MCP_CONFIG_PATH ||
    relativePath === PERMISSIONS_PATH
  );
}

export function quoteShellArg(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function quotePowerShellSingle(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export function buildRemoteReadFileCommand(
  directory: string,
  relativePath: string,
): string {
  const target = quoteShellArg(`${directory.replace(/\/+$/, "")}/${relativePath}`);
  return `if [ -f ${target} ]; then printf 'FOUND:'; base64 -- ${target} | tr -d '\\n'; else printf 'MISSING'; fi`;
}

export function parseRemoteReadFileOutput(
  stdout: string,
): { found: boolean; content: string | null; error?: string } {
  const trimmed = stdout.trim();
  if (!trimmed || trimmed === "MISSING") return { found: false, content: null };
  if (trimmed.startsWith("FOUND:")) {
    try {
      const content = Buffer.from(trimmed.slice("FOUND:".length), "base64").toString(
        "utf8",
      );
      return { found: true, content };
    } catch {
      return { found: true, content: null, error: "Failed to decode remote file" };
    }
  }
  return { found: false, content: null, error: "Unexpected remote read output" };
}

/**
 * Every path the Agent Config panel reads. Reading them one by one over SSH
 * opens one connection per file; the panel fans out 15 of them per load and
 * sshd drops connections past MaxStartups ("Connection lost before
 * handshake"). One batched command keeps it to a single connection.
 */
export const AGENT_CONFIG_READ_PATHS: string[] = [
  ...RULE_FILES.map((rule) => rule.path),
  MCP_CONFIG_PATH,
  PERMISSIONS_PATH,
  ...ENV_FILE_NAMES,
];

const BATCH_MARKER = "@@INFINITE_FILE";

export interface RemoteFileEntry {
  found: boolean;
  content: string | null;
  error?: string;
}

function batchLine(relativePath: string, status: "FOUND" | "MISSING", payload = "") {
  return `${BATCH_MARKER}:${relativePath}:${status}${status === "FOUND" ? `:${payload}` : ""}`;
}

/** One POSIX command that prints a marker line per file (base64 payload). */
export function buildRemoteReadAllCommand(
  directory: string,
  paths: string[] = AGENT_CONFIG_READ_PATHS,
): string {
  const base = directory.replace(/\/+$/, "");
  return paths
    .map((relativePath) => {
      const target = quoteShellArg(`${base}/${relativePath}`);
      const foundFormat = quoteShellArg(`${batchLine(relativePath, "FOUND")}:%s\\n`);
      const missingFormat = quoteShellArg(`${batchLine(relativePath, "MISSING")}\\n`);
      return (
        `if [ -f ${target} ]; then printf ${foundFormat} "$(base64 -- ${target} | tr -d '\\n')"; ` +
        `else printf ${missingFormat}; fi`
      );
    })
    .join("; ");
}

/** The same batch read for Windows hosts, in one PowerShell program. */
export function buildPowerShellReadAllCommand(
  directory: string,
  paths: string[] = AGENT_CONFIG_READ_PATHS,
): string {
  const base = directory.replace(/\\/g, "/").replace(/\/+$/, "");
  return paths
    .map((relativePath) => {
      const fullPath = quotePowerShellSingle(`${base}/${relativePath}`);
      return (
        `$p = ${fullPath}; if (Test-Path -LiteralPath $p) { ${quotePowerShellSingle(
          batchLine(relativePath, "FOUND") + ":",
        )} + [Convert]::ToBase64String([IO.File]::ReadAllBytes($p)) } else { ${quotePowerShellSingle(
          batchLine(relativePath, "MISSING"),
        )} }`
      );
    })
    .join("; ");
}

export function parseRemoteReadAllOutput(
  stdout: string,
): Map<string, RemoteFileEntry> {
  const entries = new Map<string, RemoteFileEntry>();
  for (const line of stdout.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith(`${BATCH_MARKER}:`)) continue;
    const rest = trimmed.slice(BATCH_MARKER.length + 1);
    const firstSep = rest.indexOf(":");
    if (firstSep === -1) continue;
    const relativePath = rest.slice(0, firstSep);
    const afterPath = rest.slice(firstSep + 1);
    if (afterPath === "MISSING") {
      entries.set(relativePath, { found: false, content: null });
      continue;
    }
    if (!afterPath.startsWith("FOUND:")) {
      entries.set(relativePath, {
        found: false,
        content: null,
        error: "Unexpected remote read output",
      });
      continue;
    }
    const payload = afterPath.slice("FOUND:".length);
    try {
      entries.set(relativePath, {
        found: true,
        content: Buffer.from(payload, "base64").toString("utf8"),
      });
    } catch {
      entries.set(relativePath, {
        found: true,
        content: null,
        error: "Failed to decode remote file",
      });
    }
  }
  return entries;
}

export function buildRemoteWriteFileCommand(
  directory: string,
  relativePath: string,
  content: string,
): string {
  const fullPath = `${directory.replace(/\/+$/, "")}/${relativePath}`;
  const parent = fullPath.slice(0, fullPath.lastIndexOf("/")) || "/";
  const encoded = Buffer.from(content, "utf8").toString("base64");
  return `mkdir -p -- ${quoteShellArg(parent)} && printf '%s' ${quoteShellArg(encoded)} | base64 -d > ${quoteShellArg(fullPath)}`;
}

export function buildPowerShellReadFileCommand(
  directory: string,
  relativePath: string,
): string {
  const fullPath = `${directory.replace(/\\/g, "/").replace(/\/+$/, "")}/${relativePath}`;
  const arg = quotePowerShellSingle(fullPath);
  return `if (Test-Path -LiteralPath ${arg}) { 'FOUND:' + [Convert]::ToBase64String([IO.File]::ReadAllBytes(${arg})) } else { 'MISSING' }`;
}

export function buildPowerShellWriteFileCommand(
  directory: string,
  relativePath: string,
  content: string,
): string {
  const fullPath = `${directory.replace(/\\/g, "/").replace(/\/+$/, "")}/${relativePath}`;
  const parent = fullPath.slice(0, fullPath.lastIndexOf("/")) || "/";
  const encoded = Buffer.from(content, "utf8").toString("base64");
  return `New-Item -ItemType Directory -Force -Path ${quotePowerShellSingle(parent)} | Out-Null; [IO.File]::WriteAllBytes(${quotePowerShellSingle(fullPath)}, [Convert]::FromBase64String(${quotePowerShellSingle(encoded)}))`;
}
