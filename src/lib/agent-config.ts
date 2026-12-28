export interface RuleEntry {
  id: string;
  label: string;
  path: string;
  exists: boolean;
  content: string;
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

export interface McpEntry {
  path: string;
  exists: boolean;
  content: string;
  parsed: McpParseResult;
}

export interface PermissionPolicy {
  allow: string[];
  deny: string[];
  ask: string[];
  error: string | null;
}

export interface PermissionsEntry {
  path: string;
  exists: boolean;
  content: string;
  policy: PermissionPolicy;
}

export interface EnvSecretKey {
  key: string;
  hasValue: boolean;
}

export interface SecretFileEntry {
  file: string;
  keys: EnvSecretKey[];
}

export interface AgentConfigResponse {
  scopeId: string;
  kind: "project" | "task";
  directory: string;
  connectionId: number | null;
  rules: RuleEntry[];
  mcp: McpEntry;
  permissions: PermissionsEntry;
  secrets: SecretFileEntry[];
}

export function splitPolicyList(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function formatPolicyList(items: string[]): string {
  return items.join("\n");
}

export function transportLabel(transport: string): string {
  const normalized = transport.trim().toLowerCase();
  if (normalized === "stdio") return "stdio";
  if (normalized === "sse") return "SSE";
  if (normalized === "http" || normalized === "streamable-http") return "HTTP";
  if (!normalized || normalized === "unknown") return "Unknown";
  return normalized;
}

export function mcpServerEndpoint(server: McpServerSummary): string {
  if (server.url) return server.url;
  if (server.command) {
    return [server.command, ...server.args].join(" ");
  }
  return "Not configured";
}

export function countConfiguredRules(rules: RuleEntry[]): number {
  return rules.filter((rule) => rule.exists).length;
}

export function totalSecretCount(files: SecretFileEntry[]): number {
  return files.reduce((sum, entry) => sum + entry.keys.length, 0);
}

export function missingSecretCount(files: SecretFileEntry[]): number {
  return files.reduce(
    (sum, entry) => sum + entry.keys.filter((key) => !key.hasValue).length,
    0,
  );
}

export function buildAgentConfigUrl(scopeId: string): string {
  return `/api/projects/${encodeURIComponent(scopeId)}/agent-config`;
}
