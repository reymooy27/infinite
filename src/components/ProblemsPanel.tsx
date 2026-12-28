import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CircleAlert,
  Info,
  LoaderCircle,
  RefreshCw,
  Search,
  Sparkles,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  countDiagnostics,
  diagnosticKey,
  filterDiagnostics,
  formatDiagnosticPrompt,
  type DiagnosticItem,
  type DiagnosticSourceStatus,
} from "@/lib/diagnostics";
import { useDiagnosticsStore } from "@/stores/useDiagnosticsStore";

interface ProblemsPanelProps {
  open: boolean;
  projectId: string | null;
  connectionId?: number;
  onOpenFile: (path: string, line: number, column: number) => void;
  onAskAgent: (prompt: string) => void;
  onClose: () => void;
  /** When true, omits the aside positioning/background — for use inside an external wrapper. */
  embedded?: boolean;
}

type SeverityFilter = "all" | "error" | "warning";

function severityIcon(item: DiagnosticItem) {
  if (item.severity === "error") {
    return <CircleAlert size={12} className="shrink-0 text-rose-400" />;
  }
  if (item.severity === "warning") {
    return <TriangleAlert size={12} className="shrink-0 text-amber-400" />;
  }
  return <Info size={12} className="shrink-0 text-sky-400" />;
}

function formatDuration(ms: number | undefined) {
  if (ms === undefined) return "";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function sourceTone(source: DiagnosticSourceStatus) {
  if (source.status === "ok") {
    return "border-neutral-800 bg-neutral-900 text-neutral-400";
  }
  if (source.status === "unavailable") {
    return "border-neutral-800 bg-neutral-900/60 text-neutral-600";
  }
  return "border-amber-500/30 bg-amber-500/10 text-amber-300";
}

export default function ProblemsPanel({
  open,
  projectId,
  connectionId,
  onOpenFile,
  onAskAgent,
  onClose,
  embedded = false,
}: ProblemsPanelProps) {
  const entry = useDiagnosticsStore((s) =>
    projectId ? s.byScope[projectId] : undefined,
  );
  const load = useDiagnosticsStore((s) => s.load);
  const [severity, setSeverity] = useState<SeverityFilter>("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open || !projectId) return;
    void load(projectId, { connectionId });
  }, [open, projectId, connectionId, load]);

  const result = entry?.result ?? null;
  const loading = Boolean(entry?.loading);
  const error = entry?.error ?? null;
  const allDiagnostics = useMemo(
    () => result?.diagnostics ?? [],
    [result],
  );
  const counts = useMemo(() => countDiagnostics(allDiagnostics), [allDiagnostics]);
  const filtered = useMemo(
    () => filterDiagnostics(allDiagnostics, { severity, query }),
    [allDiagnostics, severity, query],
  );
  const groups = useMemo(() => {
    const map = new Map<string, DiagnosticItem[]>();
    for (const item of filtered) {
      const list = map.get(item.path);
      if (list) list.push(item);
      else map.set(item.path, [item]);
    }
    return [...map.entries()];
  }, [filtered]);

  const refresh = useCallback(() => {
    if (!projectId) return;
    void load(projectId, { connectionId, refresh: true });
  }, [projectId, connectionId, load]);

  const handleOpen = useCallback(
    (item: DiagnosticItem) => onOpenFile(item.path, item.line, item.column),
    [onOpenFile],
  );

  const hasOkSource = Boolean(
    result?.sources.some((source) => source.status === "ok"),
  );

  return (
    <aside
      aria-hidden={!open}
      style={{ display: open ? undefined : "none" }}
      className={
        embedded
          ? "h-full w-full border-l border-neutral-800 bg-neutral-950 shadow-2xl"
          : "absolute inset-y-0 right-0 z-40 w-full max-w-[56rem] border-l border-neutral-800 bg-neutral-950/95 backdrop-blur-md shadow-2xl"
      }
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-2 border-b border-neutral-800 px-3 py-2.5">
          <CircleAlert size={14} className="shrink-0 text-neutral-300" />
          <p className="min-w-0 flex-1 truncate text-[13px] font-medium text-neutral-100">
            Problems
          </p>
          <span className="shrink-0 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] text-rose-300">
            {counts.errors}
          </span>
          <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
            {counts.warnings}
          </span>
          <button
            type="button"
            onClick={refresh}
            disabled={!projectId || loading}
            title="Refresh diagnostics"
            aria-label="Refresh diagnostics"
            className="rounded p-1 text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close"
            aria-label="Close problems panel"
            className="rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white cursor-pointer"
          >
            <X size={12} />
          </button>
        </div>

        <div className="space-y-2 border-b border-neutral-800 px-2 py-2">
          <div className="flex items-center gap-1.5 rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1">
            <Search size={11} className="shrink-0 text-neutral-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter problems..."
              aria-label="Filter problems"
              className="min-w-0 flex-1 bg-transparent text-[11px] text-neutral-100 outline-none placeholder:text-neutral-600"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                title="Clear filter"
                aria-label="Clear filter"
                className="shrink-0 text-neutral-500 hover:text-white cursor-pointer"
              >
                <X size={10} />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1">
            {(
              [
                { id: "all" as const, label: `All ${allDiagnostics.length}` },
                { id: "error" as const, label: `Errors ${counts.errors}` },
                { id: "warning" as const, label: `Warnings ${counts.warnings}` },
              ]
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setSeverity(option.id)}
                aria-pressed={severity === option.id}
                className={`rounded border px-1.5 py-0.5 text-[10px] transition-colors ${
                  severity === option.id
                    ? "border-sky-500/50 bg-sky-500/15 text-sky-300"
                    : "border-neutral-800 text-neutral-500 hover:text-neutral-200"
                }`}
              >
                {option.label}
              </button>
            ))}
            {loading && result && (
              <span className="ml-auto flex items-center gap-1 text-[10px] text-neutral-500">
                <LoaderCircle size={10} className="animate-spin" />
                updating
              </span>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {error && !result && (
            <div className="mx-2 my-2 rounded-lg border border-red-500/20 bg-red-500/10 px-2.5 py-2 text-[11px] text-red-200">
              {error}
            </div>
          )}
          {error && result && (
            <div className="mx-2 mt-2 rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
              Refresh failed: {error}
            </div>
          )}

          {loading && !result && !error && (
            <div className="flex items-center justify-center py-8 text-neutral-500">
              <LoaderCircle size={14} className="mr-2 animate-spin" />
              <span className="text-xs">Running diagnostics...</span>
            </div>
          )}

          {result && result.sources.length > 0 && (
            <div className="flex flex-wrap gap-1 px-2 pt-2">
              {result.sources.map((source) => (
                <span
                  key={source.name}
                  title={
                    source.message ??
                    `${source.status}${source.count ? ` · ${source.count} diagnostics` : ""}`
                  }
                  className={`rounded border px-1.5 py-0.5 text-[9px] ${sourceTone(source)}`}
                >
                  {source.name}
                  {source.status === "ok"
                    ? ` · ${source.count}`
                    : ` · ${source.status}`}
                  {source.durationMs !== undefined && source.status === "ok"
                    ? ` · ${formatDuration(source.durationMs)}`
                    : ""}
                </span>
              ))}
            </div>
          )}

          {result?.truncated && (
            <div className="mx-2 mt-2 rounded border border-amber-500/20 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200/80">
              Showing the first {result.diagnostics.length} diagnostics. Fix
              these to reveal more.
            </div>
          )}

          {result && result.sources.length === 0 && (
            <div className="px-3 py-6 text-center text-xs text-neutral-500">
              No diagnostic tools detected for this project. Add a tsconfig.json,
              ESLint config, or Python/Ruff project to enable diagnostics.
            </div>
          )}

          {result && result.sources.length > 0 && !hasOkSource && (
            <div className="px-3 py-6 text-center text-xs text-neutral-500">
              No diagnostic tool could run on this project. Check the source
              status shown above.
            </div>
          )}

          {result && hasOkSource && groups.length === 0 && (
            <div className="px-3 py-6 text-center text-xs text-neutral-500">
              {allDiagnostics.length === 0
                ? "No problems detected"
                : "No problems match the current filters"}
            </div>
          )}

          {groups.length > 0 && (
            <div className="space-y-1.5 p-2">
              {groups.map(([filePath, items]) => (
                <div
                  key={filePath}
                  className="overflow-hidden rounded-md border border-neutral-800/70 bg-neutral-900/40"
                >
                  <button
                    type="button"
                    onClick={() => items[0] && handleOpen(items[0])}
                    title={filePath}
                    className="flex w-full items-center gap-1.5 border-b border-neutral-800/70 bg-neutral-900/70 px-2 py-1 text-left text-[11px] text-neutral-300 transition-colors hover:bg-neutral-800 hover:text-white"
                  >
                    <span className="min-w-0 flex-1 truncate font-mono">
                      {filePath}
                    </span>
                    <span className="shrink-0 rounded bg-neutral-800 px-1 text-[9px] text-neutral-400">
                      {items.length}
                    </span>
                  </button>
                  {items.map((item) => (
                    <div
                      key={diagnosticKey(item)}
                      className="group flex items-start gap-1 border-b border-neutral-800/40 last:border-b-0 hover:bg-neutral-800/50"
                    >
                      <button
                        type="button"
                        onClick={() => handleOpen(item)}
                        title={`${item.path}:${item.line}:${item.column}\n${item.message}`}
                        className="flex min-w-0 flex-1 items-start gap-2 px-2 py-1.5 text-left"
                      >
                        <span className="mt-0.5">
                          {severityIcon(item)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[11px] leading-snug text-neutral-300 group-hover:text-neutral-100">
                            {item.message}
                          </span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[9px] text-neutral-600">
                            <span className="font-mono">
                              {item.line}:{item.column}
                            </span>
                            <span>{item.source}</span>
                            {item.code && (
                              <span className="rounded bg-neutral-800 px-1 font-mono text-neutral-400">
                                {item.code}
                              </span>
                            )}
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onAskAgent(formatDiagnosticPrompt(item))}
                        title="Add diagnostic to agent chat"
                        aria-label={`Ask agent about ${item.path} line ${item.line}`}
                        className="mr-1 mt-1 rounded p-1 text-neutral-600 hover:bg-sky-500/10 hover:text-sky-300"
                      >
                        <Sparkles size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
