// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Download,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import {
  AUDIT_CATEGORY_OPTIONS,
  AUDIT_METHODS,
  AUDIT_STATUS_OPTIONS,
  DEFAULT_AUDIT_FILTERS,
  DEFAULT_AUDIT_ROLES,
  auditStatusTone,
  buildAuditQuery,
  canClearAudit,
  categoryLabel,
  exportAuditJson,
  formatAuditDuration,
  formatAuditTime,
  roleDescription,
  type AuditEntry,
  type AuditFilters,
  type AuditListResponse,
  type AuditRole,
  type AuditRoleInfo,
  type AuditSummary,
} from "@/lib/audit";

interface AuditPanelProps {
  onClose?: () => void;
}

const EMPTY_SUMMARY: AuditSummary = {
  total: 0,
  ok: 0,
  errors: 0,
  denied: 0,
  byCategory: {},
};

function statusClasses(status: number): string {
  const tone = auditStatusTone(status);
  if (tone === "ok") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
  if (tone === "warn") return "border-amber-500/30 bg-amber-500/10 text-amber-300";
  if (tone === "error") return "border-rose-500/30 bg-rose-500/10 text-rose-300";
  return "border-neutral-600 bg-neutral-800 text-neutral-300";
}

function methodClasses(method: string): string {
  if (method === "GET") return "text-sky-300";
  if (method === "POST") return "text-emerald-300";
  if (method === "PUT" || method === "PATCH") return "text-amber-300";
  if (method === "DELETE") return "text-rose-300";
  return "text-neutral-300";
}

export default function AuditPanel({ onClose }: AuditPanelProps) {
  const [role, setRole] = useState<AuditRole>("admin");
  const [roles, setRoles] = useState<AuditRoleInfo[]>(DEFAULT_AUDIT_ROLES);
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [summary, setSummary] = useState<AuditSummary>(EMPTY_SUMMARY);
  const [total, setTotal] = useState(0);
  const [filters, setFilters] = useState<AuditFilters>({
    ...DEFAULT_AUDIT_FILTERS,
  });
  const [loading, setLoading] = useState(false);
  const [busyRole, setBusyRole] = useState<AuditRole | null>(null);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const query = buildAuditQuery(filters);
        const res = await api.get<AuditListResponse>(
          `/api/audit${query ? `?${query}` : ""}`,
        );
        if (cancelled) return;
        setEntries(Array.isArray(res.entries) ? res.entries : []);
        setSummary(res.summary ?? EMPTY_SUMMARY);
        setTotal(typeof res.total === "number" ? res.total : 0);
        if (res.role) setRole(res.role);
        if (Array.isArray(res.roles) && res.roles.length > 0) {
          setRoles(res.roles);
        }
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load audit log");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [filters, refreshTick]);

  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(""), 2500);
    return () => clearTimeout(timer);
  }, [feedback]);

  const categories = useMemo(() => {
    const set = new Set<string>(AUDIT_CATEGORY_OPTIONS);
    for (const key of Object.keys(summary.byCategory ?? {})) set.add(key);
    return Array.from(set);
  }, [summary.byCategory]);

  const updateFilter = <K extends keyof AuditFilters>(key: K, value: AuditFilters[K]) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const changeRole = async (next: AuditRole) => {
    if (next === role || busyRole) return;
    setBusyRole(next);
    setError("");
    setFeedback("");
    try {
      const res = await api.put<{ ok?: boolean; role: AuditRole; roles?: AuditRoleInfo[] }>(
        "/api/audit/access",
        { role: next },
      );
      setRole(res.role);
      if (Array.isArray(res.roles) && res.roles.length > 0) setRoles(res.roles);
      setFeedback(`Workspace role set to ${res.role}`);
      setRefreshTick((tick) => tick + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to change role");
    } finally {
      setBusyRole(null);
    }
  };

  const clearLog = async () => {
    if (clearing) return;
    if (!window.confirm("Clear the entire audit log? This cannot be undone.")) return;
    setClearing(true);
    setError("");
    setFeedback("");
    try {
      await api.delete<{ ok: boolean }>("/api/audit");
      setEntries([]);
      setSummary(EMPTY_SUMMARY);
      setTotal(0);
      setFeedback("Audit log cleared");
      setRefreshTick((tick) => tick + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to clear audit log");
    } finally {
      setClearing(false);
    }
  };

  const exportLog = () => {
    const payload = exportAuditJson(entries);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `infinite-audit-${new Date()
      .toISOString()
      .slice(0, 19)
      .replace(/[:T]/g, "-")}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setFeedback(`Exported ${entries.length} ${entries.length === 1 ? "entry" : "entries"}`);
  };

  const hasFilters =
    filters.method !== "ALL" ||
    filters.status !== "all" ||
    filters.category !== "all" ||
    filters.search.trim().length > 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-neutral-900">
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-neutral-800 px-3 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ShieldCheck size={14} className="text-neutral-400" />
            <h2 className="text-[13px] font-medium text-neutral-100">
              Access &amp; audit
            </h2>
            <span className="rounded-full border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-neutral-400">
              {role}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-neutral-500">
            Control what mutating requests this local workspace allows and inspect the recent action log.
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            title="Close access & audit"
            aria-label="Close access & audit"
            className="shrink-0 cursor-pointer rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white"
          >
            <X size={14} />
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="space-y-3 border-b border-neutral-800 p-2.5">
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-medium uppercase tracking-wide text-neutral-400">
                Workspace role
              </h3>
              {busyRole && (
                <span className="text-[10px] text-neutral-500">
                  Switching to {busyRole}…
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
              {roles.map((info) => {
                const active = info.id === role;
                return (
                  <button
                    key={info.id}
                    type="button"
                    onClick={() => void changeRole(info.id)}
                    disabled={busyRole !== null}
                    aria-pressed={active}
                    className={`cursor-pointer rounded-lg border p-2 text-left transition-colors disabled:cursor-wait ${
                      active
                        ? "border-sky-500/50 bg-sky-500/10"
                        : "border-neutral-800 bg-neutral-950/60 hover:border-neutral-600"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-[12px] font-medium ${
                          active ? "text-sky-200" : "text-neutral-200"
                        }`}
                      >
                        {info.label}
                      </span>
                      {active && <Check size={12} className="text-sky-300" />}
                    </div>
                    <p className="mt-1 text-[10px] leading-snug text-neutral-500">
                      {roleDescription(info.id)}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {info.capabilities.map((cap) => (
                        <span
                          key={cap}
                          className="rounded-full border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-[9px] text-neutral-400"
                        >
                          {cap}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            <div className="rounded-md border border-neutral-800 bg-neutral-950/60 px-2.5 py-1.5">
              <div className="text-[10px] text-neutral-500">Stored</div>
              <div className="text-[13px] font-medium text-neutral-200">{summary.total}</div>
            </div>
            <div className="rounded-md border border-neutral-800 bg-neutral-950/60 px-2.5 py-1.5">
              <div className="text-[10px] text-neutral-500">Succeeded</div>
              <div className="text-[13px] font-medium text-emerald-300">{summary.ok}</div>
            </div>
            <div className="rounded-md border border-neutral-800 bg-neutral-950/60 px-2.5 py-1.5">
              <div className="text-[10px] text-neutral-500">Errors</div>
              <div className="text-[13px] font-medium text-rose-300">{summary.errors}</div>
            </div>
            <div className="rounded-md border border-neutral-800 bg-neutral-950/60 px-2.5 py-1.5">
              <div className="text-[10px] text-neutral-500">Denied</div>
              <div className="text-[13px] font-medium text-amber-300">{summary.denied}</div>
            </div>
          </div>
        </div>

        <div className="space-y-2 border-b border-neutral-800 p-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative min-w-[10rem] flex-1">
              <Search
                size={12}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-500"
              />
              <input
                value={filters.search}
                onChange={(e) => updateFilter("search", e.target.value)}
                placeholder="Search path, action, actor…"
                aria-label="Search audit log"
                className="w-full rounded-md border border-neutral-700 bg-neutral-950 py-1.5 pl-7 pr-2.5 text-[11px] text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-500"
              />
            </div>
            <button
              type="button"
              onClick={() => setRefreshTick((tick) => tick + 1)}
              disabled={loading}
              title="Refresh audit log"
              className="flex cursor-pointer items-center gap-1.5 rounded-md border border-neutral-700 px-2.5 py-1.5 text-[11px] text-neutral-300 transition-colors hover:border-neutral-600 hover:text-white disabled:cursor-wait disabled:opacity-50"
            >
              <RefreshCw size={11} className={loading ? "animate-spin" : ""} />
              Refresh
            </button>
            <button
              type="button"
              onClick={exportLog}
              disabled={entries.length === 0}
              title="Export visible audit entries as JSON"
              className="flex cursor-pointer items-center gap-1.5 rounded-md border border-neutral-700 px-2.5 py-1.5 text-[11px] text-neutral-300 transition-colors hover:border-neutral-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Download size={11} />
              Export
            </button>
            <button
              type="button"
              onClick={() => void clearLog()}
              disabled={clearing || !canClearAudit(role) || summary.total === 0}
              title={
                canClearAudit(role)
                  ? "Clear audit log"
                  : "Only admins can clear the audit log"
              }
              className="flex cursor-pointer items-center gap-1.5 rounded-md border border-rose-500/30 px-2.5 py-1.5 text-[11px] text-rose-300 transition-colors hover:border-rose-500/60 hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 size={11} />
              Clear
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={filters.method}
              onChange={(e) => updateFilter("method", e.target.value)}
              aria-label="Filter by method"
              className="rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-[11px] text-neutral-200 outline-none focus:border-neutral-500"
            >
              {AUDIT_METHODS.map((method) => (
                <option key={method} value={method}>
                  {method === "ALL" ? "All methods" : method}
                </option>
              ))}
            </select>
            <select
              value={filters.status}
              onChange={(e) => updateFilter("status", e.target.value)}
              aria-label="Filter by status"
              className="rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-[11px] text-neutral-200 outline-none focus:border-neutral-500"
            >
              {AUDIT_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <select
              value={filters.category}
              onChange={(e) => updateFilter("category", e.target.value)}
              aria-label="Filter by category"
              className="rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-[11px] text-neutral-200 outline-none focus:border-neutral-500"
            >
              {categories.map((category) => (
                <option key={category} value={category}>
                  {category === "all" ? "All categories" : categoryLabel(category)}
                </option>
              ))}
            </select>
            {hasFilters && (
              <button
                type="button"
                onClick={() => setFilters({ ...DEFAULT_AUDIT_FILTERS })}
                className="cursor-pointer rounded-md px-2 py-1.5 text-[11px] text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-white"
              >
                Reset filters
              </button>
            )}
            <span className="ml-auto text-[10px] text-neutral-600">
              Showing {entries.length} of {total}
            </span>
          </div>

          {error && (
            <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300">
              {error}
            </div>
          )}
          {feedback && (
            <div className="flex items-center gap-1.5 text-[10px] text-emerald-300">
              <Check size={11} />
              {feedback}
            </div>
          )}
        </div>

        <div className="p-2.5">
          {loading && entries.length === 0 ? (
            <div className="py-10 text-center text-[11px] text-neutral-500">
              Loading audit log…
            </div>
          ) : entries.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
              <ShieldCheck size={28} strokeWidth={1} className="text-neutral-500" />
              <p className="text-xs text-neutral-300">
                {hasFilters ? "No entries match the current filters" : "No audit entries yet"}
              </p>
              <p className="max-w-xs text-[11px] text-neutral-500">
                {hasFilters
                  ? "Try clearing filters or refreshing the log."
                  : "Mutating requests such as file writes, task changes, and agent runs are recorded here."}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {entries.map((entry) => (
                <article
                  key={entry.id}
                  className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-2.5 py-2"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`w-14 shrink-0 font-mono text-[10px] font-semibold ${methodClasses(entry.method)}`}
                    >
                      {entry.method}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-neutral-200">
                      {entry.action}
                    </span>
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[9px] ${statusClasses(entry.status)}`}
                    >
                      {entry.status}
                    </span>
                    <span className="font-mono text-[9px] text-neutral-500">
                      {formatAuditDuration(entry.durationMs)}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <code className="min-w-0 break-all font-mono text-[10px] text-neutral-400">
                      {entry.path}
                    </code>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[9px] text-neutral-600">
                    <span className="rounded-full border border-neutral-800 bg-neutral-900 px-1.5 py-0.5 text-neutral-400">
                      {categoryLabel(entry.category)}
                    </span>
                    <span>actor: {entry.actor}</span>
                    <span title={entry.timestamp}>{formatAuditTime(entry.timestamp)}</span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
