// @ts-nocheck
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CircleAlert,
  CircleCheck,
  CircleStop,
  CircleX,
  ListChecks,
  LoaderCircle,
  Play,
  RefreshCw,
  WandSparkles,
  X,
} from "lucide-react";
import { api, API_BASE } from "@/lib/api";

type CommandKind = "test" | "lint" | "typecheck" | "build" | "dev";

type DetectedCommand = {
  id: string;
  kind: CommandKind;
  label: string;
  command: string;
  source: string;
  script?: string;
};

type RunStatus = "running" | "passed" | "failed" | "cancelled";

type RunRecord = {
  id: string;
  scopeId: string;
  commandId: string;
  kind: CommandKind;
  label: string;
  command: string;
  status: RunStatus;
  exitCode: number | null;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  output: string;
  truncated: boolean;
  error: string | null;
};

interface ChecksPanelProps {
  open: boolean;
  projectId: string;
  projectName?: string;
  onClose: () => void;
  onFixErrors?: (prompt: string) => void;
}

const enc = encodeURIComponent;

function formatDuration(ms: number) {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function statusIcon(status: RunStatus, size = 12) {
  if (status === "running") return <LoaderCircle size={size} className="shrink-0 animate-spin text-sky-300" />;
  if (status === "passed") return <CircleCheck size={size} className="shrink-0 text-emerald-300" />;
  if (status === "failed") return <CircleX size={size} className="shrink-0 text-rose-300" />;
  return <CircleStop size={size} className="shrink-0 text-neutral-400" />;
}

function statusTextClass(status: RunStatus) {
  if (status === "passed") return "text-emerald-300";
  if (status === "failed") return "text-rose-300";
  if (status === "cancelled") return "text-neutral-400";
  return "text-sky-300";
}

function runTone(status: RunStatus) {
  if (status === "passed") return "border-emerald-500/20 bg-emerald-500/10 text-emerald-200";
  if (status === "failed") return "border-rose-500/20 bg-rose-500/10 text-rose-200";
  if (status === "cancelled") return "border-neutral-700 bg-neutral-900 text-neutral-300";
  return "border-sky-500/20 bg-sky-500/10 text-sky-200";
}

function statusLabel(run: RunRecord) {
  if (run.status === "running") return "Running…";
  if (run.status === "passed") return "Passed";
  if (run.status === "failed") return "Failed";
  return "Cancelled";
}

export default function ChecksPanel({
  open,
  projectId,
  projectName,
  onClose,
  onFixErrors,
}: ChecksPanelProps) {
  const [commands, setCommands] = useState<DetectedCommand[]>([]);
  const [resolvedName, setResolvedName] = useState<string | undefined>(projectName);
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const outputRef = useRef<HTMLPreElement>(null);

  const upsertRun = useCallback((run: RunRecord) => {
    setRuns((prev) => {
      const idx = prev.findIndex((item) => item.id === run.id);
      if (idx === -1) return [run, ...prev];
      const next = [...prev];
      next[idx] = run;
      return next;
    });
  }, []);

  const closeStream = useCallback(() => {
    eventSourceRef.current?.close();
    eventSourceRef.current = null;
  }, []);

  const openStream = useCallback(
    (runId: string) => {
      closeStream();
      const es = new EventSource(`${API_BASE}/api/runs/${enc(runId)}/stream`);
      eventSourceRef.current = es;
      es.addEventListener("snapshot", (event) => {
        try {
          const data = JSON.parse((event as MessageEvent).data);
          if (data?.run) upsertRun(data.run);
        } catch {}
      });
      es.addEventListener("output", (event) => {
        try {
          const data = JSON.parse((event as MessageEvent).data);
          setRuns((prev) =>
            prev.map((run) =>
              run.id === runId
                ? {
                    ...run,
                    output: run.output + (data?.chunk ?? ""),
                    truncated: run.truncated || Boolean(data?.truncated),
                  }
                : run,
            ),
          );
        } catch {}
      });
      es.addEventListener("status", (event) => {
        try {
          const data = JSON.parse((event as MessageEvent).data);
          if (data?.run) upsertRun(data.run);
        } catch {}
        es.close();
        if (eventSourceRef.current === es) eventSourceRef.current = null;
      });
      es.onerror = () => {
        es.close();
        if (eventSourceRef.current === es) eventSourceRef.current = null;
      };
    },
    [closeStream, upsertRun],
  );

  const fetchAll = useCallback(
    async (showSpinner = false) => {
      if (!projectId) return;
      if (showSpinner) setLoading(true);
      try {
        const [commandRes, runRes] = await Promise.all([
          api.get<{ commands: DetectedCommand[]; activeRun: RunRecord | null; projectName?: string }>(
            `/api/projects/${enc(projectId)}/commands`,
          ),
          api.get<{ runs: RunRecord[] }>(`/api/projects/${enc(projectId)}/runs`),
        ]);
        setCommands(commandRes.commands ?? []);
        if (commandRes.projectName) setResolvedName(commandRes.projectName);
        const nextRuns = runRes.runs ?? [];
        const live = commandRes.activeRun;
        setRuns(
          live && !nextRuns.some((run) => run.id === live.id) ? [live, ...nextRuns] : nextRuns,
        );
        setSelectedRunId((prev) => {
          if (prev && nextRuns.some((run) => run.id === prev)) return prev;
          if (live) return live.id;
          return nextRuns[0]?.id ?? null;
        });
        if (live) openStream(live.id);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load checks");
      } finally {
        if (showSpinner) setLoading(false);
      }
    },
    [openStream, projectId],
  );

  useEffect(() => {
    setCommands([]);
    setRuns([]);
    setSelectedRunId(null);
    setError(null);
    setResolvedName(projectName);
    void fetchAll(true);
    return () => closeStream();
  }, [projectId, projectName, fetchAll, closeStream]);

  const activeRun = useMemo(() => runs.find((run) => run.status === "running") ?? null, [runs]);
  const selectedRun = useMemo(
    () => runs.find((run) => run.id === selectedRunId) ?? activeRun ?? runs[0] ?? null,
    [runs, selectedRunId, activeRun],
  );

  const latestByCommand = useMemo(() => {
    const map = new Map<string, RunRecord>();
    for (const run of runs) {
      if (!map.has(run.commandId)) map.set(run.commandId, run);
    }
    return map;
  }, [runs]);

  const outputText = selectedRun?.output ?? "";
  useEffect(() => {
    const el = outputRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [selectedRun?.id, outputText]);

  if (!open) return null;

  const runCommand = async (command: DetectedCommand) => {
    setError(null);
    setStartingId(command.id);
    try {
      const res = await api.post<{ run: RunRecord }>(
        `/api/projects/${enc(projectId)}/runs`,
        { commandId: command.id },
      );
      upsertRun(res.run);
      setSelectedRunId(res.run.id);
      openStream(res.run.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start check");
      void fetchAll(false);
    } finally {
      setStartingId(null);
    }
  };

  const cancelRun = async (runId: string) => {
    setError(null);
    try {
      const res = await api.post<{ run: RunRecord }>(`/api/runs/${enc(runId)}/cancel`);
      if (res?.run) upsertRun(res.run);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to stop check");
    }
  };

  const fixErrors = () => {
    if (!selectedRun) return;
    const tail = selectedRun.output.trim().slice(-6000);
    const exitPart =
      selectedRun.exitCode != null ? ` Exit code: ${selectedRun.exitCode}.` : "";
    const body = tail
      ? `Output (tail):\n\`\`\`\n${tail}\n\`\`\``
      : selectedRun.error ?? "No output was captured.";
    const prompt =
      `Fix the failing ${selectedRun.label.toLowerCase()} check (\`${selectedRun.command}\`).${exitPart}\n\n${body}`;
    if (onFixErrors) {
      onFixErrors(prompt);
    } else {
      window.dispatchEvent(
        new CustomEvent("infinite-agent-prompt", {
          detail: { text: prompt, scopeId: projectId, send: true },
        }),
      );
    }
  };

  return (
    <aside className="h-full w-full border-l border-neutral-800 bg-neutral-950 shadow-2xl">
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-2 border-b border-neutral-800 px-3 py-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <ListChecks size={14} className="shrink-0 text-neutral-300" />
            <div className="min-w-0">
              <p className="truncate text-[13px] font-medium text-neutral-100">Checks</p>
              <p className="truncate text-[10px] text-neutral-500">
                {resolvedName ?? "Active project"}
              </p>
            </div>
          </div>
          <button
            onClick={() => void fetchAll(true)}
            disabled={loading}
            title="Refresh checks"
            className="rounded p-1.5 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
          <button
            onClick={onClose}
            title="Close checks panel"
            className="rounded p-1.5 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-3 py-2.5">
          {loading && commands.length === 0 && (
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/80 px-3 py-5 text-center text-xs text-neutral-400">
              Detecting project checks…
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              <CircleAlert size={14} className="mt-0.5 shrink-0" />
              <span className="min-w-0 break-words">{error}</span>
            </div>
          )}

          {!loading && !error && commands.length === 0 && (
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 px-3 py-4 text-xs leading-relaxed text-neutral-400">
              No checks detected. Add scripts like{" "}
              <code className="font-mono text-neutral-300">test</code>,{" "}
              <code className="font-mono text-neutral-300">lint</code>,{" "}
              <code className="font-mono text-neutral-300">typecheck</code>, or{" "}
              <code className="font-mono text-neutral-300">build</code> to package.json, or
              add targets to a Makefile.
            </div>
          )}

          {commands.length > 0 && (
            <section className="space-y-1.5">
              <p className="text-[10px] font-medium uppercase tracking-wider text-neutral-500">
                Commands
              </p>
              {commands.map((command) => {
                const last = latestByCommand.get(command.id);
                const runningThis = activeRun?.commandId === command.id;
                return (
                  <div
                    key={command.id}
                    className="rounded-xl border border-neutral-800 bg-neutral-900/70 px-3 py-2"
                  >
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-medium text-neutral-100">
                            {command.label}
                          </span>
                          <span className="rounded bg-neutral-800 px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-neutral-400">
                            {command.source}
                          </span>
                          {last && last.status !== "running" && (
                            <span
                              className={`flex items-center gap-1 text-[10px] ${statusTextClass(last.status)}`}
                            >
                              {statusIcon(last.status, 11)}
                              {last.status === "passed"
                                ? "passed"
                                : last.status === "failed"
                                  ? `failed${last.exitCode != null ? ` (${last.exitCode})` : ""}`
                                  : "cancelled"}
                            </span>
                          )}
                        </span>
                        <code
                          className="mt-0.5 block truncate font-mono text-[10px] text-neutral-500"
                          title={command.command}
                        >
                          {command.command}
                        </code>
                      </span>
                      {runningThis && last ? (
                        <button
                          onClick={() => void cancelRun(last.id)}
                          title="Stop check"
                          className="flex shrink-0 items-center gap-1 rounded-lg border border-rose-500/20 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-200 transition-colors hover:bg-rose-500/20 cursor-pointer"
                        >
                          <CircleStop size={12} />
                          Stop
                        </button>
                      ) : (
                        <button
                          onClick={() => void runCommand(command)}
                          disabled={Boolean(activeRun) || startingId === command.id}
                          title={
                            activeRun
                              ? "Another check is running"
                              : `Run ${command.label.toLowerCase()}`
                          }
                          className="flex shrink-0 items-center gap-1 rounded-lg border border-neutral-700 bg-neutral-800 px-2 py-1 text-[11px] text-neutral-200 transition-colors hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                        >
                          {startingId === command.id ? (
                            <LoaderCircle size={12} className="animate-spin" />
                          ) : (
                            <Play size={12} />
                          )}
                          Run
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          {selectedRun && (
            <section className="space-y-2">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11px] font-medium text-neutral-200">
                    {selectedRun.label}{" "}
                    <span className="font-mono text-[10px] font-normal text-neutral-500">
                      {selectedRun.command}
                    </span>
                  </p>
                </div>
                {selectedRun.status === "running" && (
                  <button
                    onClick={() => void cancelRun(selectedRun.id)}
                    className="flex shrink-0 items-center gap-1 rounded-lg border border-rose-500/20 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-200 transition-colors hover:bg-rose-500/20 cursor-pointer"
                  >
                    <CircleStop size={12} />
                    Stop
                  </button>
                )}
                {selectedRun.status === "failed" && (
                  <button
                    onClick={fixErrors}
                    title="Send the failure output to the agent"
                    className="flex shrink-0 items-center gap-1 rounded-lg border border-sky-500/20 bg-sky-500/15 px-2 py-1 text-[11px] text-sky-200 transition-colors hover:bg-sky-500/25 cursor-pointer"
                  >
                    <WandSparkles size={12} />
                    Fix errors
                  </button>
                )}
              </div>
              <div
                className={`flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-2 text-[11px] ${runTone(selectedRun.status)}`}
              >
                {statusIcon(selectedRun.status, 13)}
                <span className="font-medium">{statusLabel(selectedRun)}</span>
                {selectedRun.exitCode != null && (
                  <span className="text-neutral-400">exit {selectedRun.exitCode}</span>
                )}
                {selectedRun.durationMs != null && (
                  <span className="text-neutral-400">
                    {formatDuration(selectedRun.durationMs)}
                  </span>
                )}
                {selectedRun.truncated && (
                  <span className="text-amber-300/90">output truncated</span>
                )}
              </div>
              {selectedRun.error && (
                <div className="rounded-lg border border-rose-500/20 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200">
                  {selectedRun.error}
                </div>
              )}
              <pre
                ref={outputRef}
                className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-neutral-800 bg-neutral-950 p-2.5 font-mono text-[10.5px] leading-relaxed text-neutral-300"
              >
                {selectedRun.output ||
                  (selectedRun.status === "running" ? "Waiting for output…" : "No output.")}
              </pre>
            </section>
          )}

          {runs.length > 0 && (
            <section className="space-y-1">
              <p className="text-[10px] font-medium uppercase tracking-wider text-neutral-500">
                History
              </p>
              {runs.slice(0, 10).map((run) => (
                <button
                  key={run.id}
                  onClick={() => setSelectedRunId(run.id)}
                  className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition-colors cursor-pointer ${
                    run.id === selectedRun?.id
                      ? "border-neutral-700 bg-neutral-800 text-neutral-100"
                      : "border-neutral-800/70 bg-neutral-900/40 text-neutral-400 hover:bg-neutral-800/60"
                  }`}
                >
                  {statusIcon(run.status, 12)}
                  <span className="min-w-0 flex-1 truncate">{run.label}</span>
                  <span className="shrink-0 text-[10px] text-neutral-500">
                    {run.status === "running"
                      ? "running…"
                      : run.durationMs != null
                        ? formatDuration(run.durationMs)
                        : run.status}
                  </span>
                </button>
              ))}
            </section>
          )}
        </div>
      </div>
    </aside>
  );
}
