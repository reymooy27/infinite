import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export interface AuditEntry {
  id: string;
  timestamp: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  actor: string;
  category: string;
  action: string;
  ok: boolean;
}

export interface AuditEntryInput {
  method: string;
  path: string;
  status: number;
  durationMs: number;
  actor?: string;
}

export interface AuditFilters {
  method?: string;
  status?: string;
  category?: string;
  search?: string;
  limit?: number;
}

export const MAX_AUDIT_ENTRIES = 500;

export function sanitizeAuditPath(raw: string): string {
  const withoutQuery = raw.split("?")[0].split("#")[0] || "/";
  const redacted = withoutQuery.replace(
    /\/(permission|question)\/[^/]+/g,
    "/$1/…",
  );
  return redacted.length > 300 ? `${redacted.slice(0, 297)}…` : redacted;
}

export function classifyAuditCategory(method: string, path: string): string {
  const clean = sanitizeAuditPath(path);
  if (clean.startsWith("/api/projects") && clean.includes("/files")) return "files";
  if (clean.startsWith("/api/projects") && clean.includes("/tasks")) return "tasks";
  if (clean.startsWith("/api/projects") && clean.includes("/threads")) return "agent";
  if (clean.startsWith("/api/threads") || clean.startsWith("/api/harness")) return "agent";
  if (clean.startsWith("/api/opencode")) return "agent";
  if (clean.startsWith("/api/connections")) return "connections";
  if (clean.startsWith("/api/docker")) return "docker";
  if (clean.startsWith("/api/prefs")) return "settings";
  if (clean.startsWith("/api/audit")) return "access";
  if (clean.startsWith("/api/projects")) return "projects";
  if (clean.startsWith("/api/push") || clean.startsWith("/api/voice")) return "system";
  if (method.toUpperCase() === "DELETE") return "delete";
  return "other";
}

export function auditActionLabel(methodRaw: string, pathRaw: string): string {
  const method = methodRaw.toUpperCase();
  const clean = sanitizeAuditPath(pathRaw);
  if (clean === "/api/audit/access" || clean === "/api/access") {
    return "Change workspace role";
  }
  if (clean === "/api/audit") return "Audit log";
  if (clean.includes("/files/write")) return "Write file";
  if (clean.includes("/files/create")) return "Create file or folder";
  if (clean.includes("/files/rename")) return "Rename file or folder";
  if (clean.includes("/files") && method === "DELETE") return "Delete file or folder";
  if (/\/threads\/[^/]+\/run$/.test(clean)) return "Run agent thread";
  if (/\/threads\/[^/]+\/interrupt$/.test(clean)) return "Interrupt agent run";
  if (/\/threads\/[^/]+\/permission(?:\/|$)/.test(clean)) return "Reply to permission";
  if (/\/threads\/[^/]+\/question(?:\/|$)/.test(clean)) return "Answer agent question";
  if (clean.endsWith("/compact")) return "Compact agent thread";
  if (clean.includes("/checkpoints/")) return "Restore checkpoint";
  if (clean.endsWith("/checkpoints")) return "Create checkpoint";
  if (/\/threads\/[^/]+\/checkpoints$/.test(clean)) return "Create checkpoint";
  if (clean.includes("/threads")) return method === "POST" ? "Create agent thread" : "Update agent thread";
  if (clean.startsWith("/api/harness/")) return "Agent harness control";
  if (clean.startsWith("/api/opencode")) return "OpenCode control";
  if (clean.includes("/tasks") && clean.endsWith("/pr")) return "Open task pull request";
  if (clean.includes("/tasks")) return method === "POST" ? "Create/act on task" : "Update task";
  if (clean.startsWith("/api/connections")) return "Manage SSH connection";
  if (clean.startsWith("/api/docker")) return "Docker operation";
  if (clean.startsWith("/api/prefs")) return "Save preference";
  if (clean.startsWith("/api/projects")) return method === "POST" ? "Create project resource" : "Modify project";
  return `${method} ${clean}`;
}

export function createAuditEntry(
  input: AuditEntryInput,
  now = Date.now(),
  id = `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
): AuditEntry {
  const status = Number.isFinite(input.status) ? input.status : 0;
  return {
    id,
    timestamp: new Date(now).toISOString(),
    method: input.method.toUpperCase(),
    path: sanitizeAuditPath(input.path),
    status,
    durationMs:
      Number.isFinite(input.durationMs) && input.durationMs > 0
        ? Math.round(input.durationMs)
        : 0,
    actor: input.actor || "local-user",
    category: classifyAuditCategory(input.method, input.path),
    action: auditActionLabel(input.method, input.path),
    ok: status >= 200 && status < 400,
  };
}

function statusMatches(status: number, filter: string | undefined): boolean {
  if (!filter || filter === "all") return true;
  if (filter === "2xx") return status >= 200 && status < 300;
  if (filter === "4xx") return status >= 400 && status < 500;
  if (filter === "5xx") return status >= 500;
  const exact = Number(filter);
  return Number.isFinite(exact) ? status === exact : true;
}

export function filterAuditEntries(
  entries: AuditEntry[],
  filters: AuditFilters = {},
): AuditEntry[] {
  const method = filters.method?.toUpperCase();
  const category = filters.category?.trim().toLowerCase();
  const search = filters.search?.trim().toLowerCase();
  const filtered = entries.filter((entry) => {
    if (method && method !== "ALL" && entry.method !== method) return false;
    if (!statusMatches(entry.status, filters.status)) return false;
    if (category && category !== "all" && entry.category !== category) return false;
    if (search) {
      const haystack = `${entry.method} ${entry.path} ${entry.action} ${entry.category} ${entry.status} ${entry.actor}`.toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  });
  const limit =
    typeof filters.limit === "number" && filters.limit > 0
      ? Math.min(Math.floor(filters.limit), MAX_AUDIT_ENTRIES)
      : filtered.length;
  return filtered.slice(0, limit);
}

export function summarizeAuditEntries(
  entries: AuditEntry[],
): { total: number; ok: number; errors: number; denied: number; byCategory: Record<string, number> } {
  const byCategory: Record<string, number> = {};
  let ok = 0;
  let errors = 0;
  let denied = 0;
  for (const entry of entries) {
    if (entry.ok) ok += 1;
    else errors += 1;
    if (entry.status === 403) denied += 1;
    byCategory[entry.category] = (byCategory[entry.category] ?? 0) + 1;
  }
  return { total: entries.length, ok, errors, denied, byCategory };
}

export function normalizeAuditEntries(raw: unknown, now = Date.now()): AuditEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: AuditEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Partial<AuditEntry>;
    if (
      typeof record.id !== "string" ||
      typeof record.timestamp !== "string" ||
      typeof record.method !== "string" ||
      typeof record.path !== "string"
    ) {
      continue;
    }
    const status = typeof record.status === "number" ? record.status : 0;
    const method = record.method.toUpperCase();
    entries.push({
      id: record.id,
      timestamp: record.timestamp,
      method,
      path: sanitizeAuditPath(record.path),
      status,
      durationMs:
        typeof record.durationMs === "number" && Number.isFinite(record.durationMs)
          ? record.durationMs
          : 0,
      actor: typeof record.actor === "string" ? record.actor : "local-user",
      category:
        typeof record.category === "string"
          ? record.category
          : classifyAuditCategory(method, record.path),
      action:
        typeof record.action === "string"
          ? record.action
          : auditActionLabel(method, record.path),
      ok: typeof record.ok === "boolean" ? record.ok : status >= 200 && status < 400,
    });
  }
  void now;
  return entries;
}

const AUDIT_FILE = path.resolve(process.cwd(), "server/data/audit-log.json");
let cache: AuditEntry[] | null = null;
let loading: Promise<AuditEntry[]> | null = null;
let writing: Promise<void> = Promise.resolve();

async function loadEntries(): Promise<AuditEntry[]> {
  if (cache) return cache;
  if (!loading) {
    loading = readFile(AUDIT_FILE, "utf8")
      .then((raw) => normalizeAuditEntries(JSON.parse(raw)))
      .catch(() => [])
      .then((entries) => {
        cache = entries;
        return entries;
      });
  }
  return loading;
}

function queueWrite(entries: AuditEntry[]): void {
  const payload = JSON.stringify(entries, null, 2);
  writing = writing
    .then(async () => {
      await mkdir(path.dirname(AUDIT_FILE), { recursive: true });
      await writeFile(AUDIT_FILE, payload, "utf8");
    })
    .catch(() => {
      /* audit persistence failure must never break the request */
    });
}

export async function recordAuditEntry(
  input: AuditEntryInput,
  now = Date.now(),
): Promise<AuditEntry> {
  await loadEntries();
  const entry = createAuditEntry(input, now);
  const current = cache ?? [];
  cache = [entry, ...current].slice(0, MAX_AUDIT_ENTRIES);
  queueWrite(cache);
  return entry;
}

export async function listAuditEntries(
  filters: AuditFilters = {},
): Promise<{ entries: AuditEntry[]; total: number; summary: ReturnType<typeof summarizeAuditEntries> }> {
  const all = await loadEntries();
  const filtered = filterAuditEntries(all, filters);
  return {
    entries: filtered,
    total: all.length,
    summary: summarizeAuditEntries(all),
  };
}

export async function clearAuditEntries(): Promise<void> {
  await loadEntries();
  cache = [];
  queueWrite([]);
}
