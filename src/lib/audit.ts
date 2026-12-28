export type AuditRole = "admin" | "editor" | "viewer";

export interface AuditRoleInfo {
  id: AuditRole;
  label: string;
  capabilities: string[];
}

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

export interface AuditSummary {
  total: number;
  ok: number;
  errors: number;
  denied: number;
  byCategory: Record<string, number>;
}

export interface AuditListResponse {
  entries: AuditEntry[];
  total: number;
  summary: AuditSummary;
  role: AuditRole;
  roles: AuditRoleInfo[];
}

export interface AuditAccessResponse {
  ok?: boolean;
  role: AuditRole;
  roles: AuditRoleInfo[];
}

export interface AuditFilters {
  method: string;
  status: string;
  category: string;
  search: string;
}

export const DEFAULT_AUDIT_FILTERS: AuditFilters = {
  method: "ALL",
  status: "all",
  category: "all",
  search: "",
};

export const DEFAULT_AUDIT_ROLES: AuditRoleInfo[] = [
  { id: "admin", label: "Admin", capabilities: ["read", "write", "agent", "admin"] },
  { id: "editor", label: "Editor", capabilities: ["read", "write", "agent"] },
  { id: "viewer", label: "Viewer", capabilities: ["read"] },
];

export const AUDIT_METHODS = ["ALL", "GET", "POST", "PUT", "PATCH", "DELETE"] as const;

export const AUDIT_STATUS_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "2xx", label: "2xx success" },
  { value: "4xx", label: "4xx client error" },
  { value: "5xx", label: "5xx server error" },
] as const;

export const AUDIT_CATEGORY_OPTIONS = [
  "all",
  "files",
  "tasks",
  "agent",
  "projects",
  "connections",
  "docker",
  "settings",
  "system",
  "access",
  "delete",
  "other",
] as const;

export function buildAuditQuery(filters: AuditFilters, limit = 250): string {
  const params = new URLSearchParams();
  if (filters.method && filters.method !== "ALL") {
    params.set("method", filters.method.toUpperCase());
  }
  if (filters.status && filters.status !== "all") {
    params.set("status", filters.status);
  }
  if (filters.category && filters.category !== "all") {
    params.set("category", filters.category);
  }
  const search = filters.search.trim();
  if (search) params.set("search", search);
  if (Number.isFinite(limit) && limit > 0) {
    params.set("limit", String(Math.floor(limit)));
  }
  return params.toString();
}

export function roleDescription(role: AuditRole): string {
  if (role === "admin") return "Full access, including clearing the audit log.";
  if (role === "editor") return "Can edit files and run agents, but cannot clear audit history.";
  return "Read-only access; mutating API requests are rejected.";
}

export function canClearAudit(role: AuditRole): boolean {
  return role === "admin";
}

export function auditStatusTone(status: number): "ok" | "warn" | "error" | "neutral" {
  if (status >= 200 && status < 400) return "ok";
  if (status >= 400 && status < 500) return "warn";
  if (status >= 500) return "error";
  return "neutral";
}

export function formatAuditDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return "0ms";
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`;
  if (durationMs < 60_000) return `${(durationMs / 1000).toFixed(1)}s`;
  return `${(durationMs / 60_000).toFixed(1)}m`;
}

export function formatAuditTime(iso: string, now = Date.now()): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "—";
  const diff = Math.max(0, now - ts);
  if (diff < 60_000) return "just now";
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(ts).toISOString().slice(0, 10);
}

export function exportAuditJson(entries: AuditEntry[], now = Date.now()): string {
  return JSON.stringify(
    {
      exportedAt: new Date(now).toISOString(),
      count: entries.length,
      entries,
    },
    null,
    2,
  );
}

export function categoryLabel(category: string): string {
  if (!category) return "other";
  return category.charAt(0).toUpperCase() + category.slice(1);
}
