// @ts-nocheck
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Loader2,
  Play,
  Square,
  Users,
  X,
} from "lucide-react";
import {
  HARNESS_IDS,
  HARNESS_LABELS,
  HARNESS_PROTOCOLS,
  type HarnessId,
} from "@infinite/shared";
import { API_BASE } from "@/lib/api";
import { threadsApi } from "@/lib/threads";
import { getPref, setPref } from "@/lib/prefs";
import {
  applyHarnessEventToRun,
  beginParallelRun,
  consumeSseBuffer,
  createParallelRun,
  defaultSelectedHarnesses,
  extractOpencodeReply,
  finishParallelRun,
  formatRunDuration,
  summarizeParallelRuns,
  toggleHarnessSelection,
  type ParallelRunState,
} from "@/lib/parallelAgents";

const STORAGE_KEY = "parallel-agents-harnesses";
const enc = encodeURIComponent;

interface ParallelAgentsPanelProps {
  projectId: string | null;
  directory?: string;
  onClose?: () => void;
}

async function jsonReq<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    const err = new Error(body.error || `Request failed: ${res.status}`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return (await res.json().catch(() => ({}))) as T;
}

function abortError(): DOMException {
  return new DOMException("Aborted", "AbortError");
}

function isAbort(err: unknown, signal?: AbortSignal): boolean {
  return (
    Boolean(signal?.aborted) ||
    (err instanceof DOMException && err.name === "AbortError")
  );
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

const STATUS_STYLES: Record<string, string> = {
  queued: "border-neutral-700 bg-neutral-800/70 text-neutral-400",
  running: "border-sky-500/30 bg-sky-500/10 text-sky-200",
  done: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200",
  error: "border-rose-500/30 bg-rose-500/10 text-rose-200",
  cancelled: "border-amber-500/30 bg-amber-500/10 text-amber-200",
};

function StatusIcon({ status }: { status: string }) {
  if (status === "running") return <Loader2 size={11} className="animate-spin" />;
  if (status === "done") return <CheckCircle2 size={11} />;
  if (status === "error") return <AlertTriangle size={11} />;
  if (status === "cancelled") return <Ban size={11} />;
  return <span className="h-2 w-2 rounded-full bg-neutral-600" />;
}

function statusLabel(status: string): string {
  if (status === "queued") return "Queued";
  if (status === "running") return "Running";
  if (status === "done") return "Done";
  if (status === "error") return "Error";
  if (status === "cancelled") return "Cancelled";
  return status;
}

export default function ParallelAgentsPanel({
  projectId,
  directory,
  onClose,
}: ParallelAgentsPanelProps) {
  const [selected, setSelected] = useState<HarnessId[]>(() => {
    const saved = getPref<unknown>(STORAGE_KEY, null);
    if (Array.isArray(saved)) {
      const valid = HARNESS_IDS.filter((id) => saved.includes(id));
      if (valid.length > 0) return valid;
    }
    return defaultSelectedHarnesses();
  });
  const [prompt, setPrompt] = useState("");
  const [runs, setRuns] = useState<Record<string, ParallelRunState>>({});
  const [now, setNow] = useState(() => Date.now());
  const controllersRef = useRef<Map<HarnessId, AbortController>>(new Map());
  const runsRef = useRef(runs);
  runsRef.current = runs;

  useEffect(() => {
    setPref(STORAGE_KEY, selected);
  }, [selected]);

  const summary = useMemo(() => summarizeParallelRuns(runs), [runs]);
  const runningAny = summary.running > 0 || summary.queued > 0;

  useEffect(() => {
    if (!runningAny) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [runningAny]);

  useEffect(() => {
    const controllers = controllersRef.current;
    return () => {
      for (const ctrl of controllers.values()) ctrl.abort();
      controllers.clear();
    };
  }, []);

  const setRun = useCallback(
    (
      harnessId: HarnessId,
      update:
        | ParallelRunState
        | ((current: ParallelRunState) => ParallelRunState),
    ) => {
      setRuns((prev) => {
        const current = prev[harnessId] ?? createParallelRun(harnessId);
        const next =
          typeof update === "function" ? update(current) : update;
        if (next === current) return prev;
        return { ...prev, [harnessId]: next };
      });
    },
    [],
  );

  const runOpencode = useCallback(
    async (harnessId: HarnessId, text: string, ctrl: AbortController) => {
      if (!projectId) throw new Error("Project not selected");
      const base = `/api/harness/opencode/${enc(projectId)}`;
      const start = async () => {
        try {
          await jsonReq(`${base}/start`, {
            method: "POST",
            body: "{}",
            signal: ctrl.signal,
          });
        } catch (err) {
          if ((err as { status?: number }).status !== 409) throw err;
        }
      };
      await start();
      const createSession = () =>
        jsonReq<{ id: string }>(`${base}/proxy/session`, {
          method: "POST",
          body: "{}",
          signal: ctrl.signal,
        });
      let session: { id: string };
      try {
        session = await createSession();
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (status !== 409 && status !== 502) throw err;
        await start();
        session = await createSession();
      }
      const sid = session.id;
      setRun(harnessId, (current) =>
        beginParallelRun(current, sid, Date.now()),
      );

      const send = () =>
        jsonReq(`${base}/proxy/session/${enc(sid)}/message`, {
          method: "POST",
          body: JSON.stringify({
            parts: [{ type: "text", text }],
            agent: "build",
          }),
          signal: ctrl.signal,
        });
      try {
        await send();
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (status !== 409 && status !== 502) throw err;
        await start();
        await send();
      }

      const deadline = Date.now() + 10 * 60 * 1000;
      while (true) {
        if (ctrl.signal.aborted) throw abortError();
        if (Date.now() > deadline) {
          throw new Error("Timed out waiting for OpenCode response");
        }
        const entries = await jsonReq<unknown>(
          `${base}/proxy/session/${enc(sid)}/message`,
          { signal: ctrl.signal },
        );
        const reply = extractOpencodeReply(entries);
        if (reply) {
          if (reply.text) {
            setRun(harnessId, (current) => ({
              ...current,
              status: "running",
              output: reply.text,
              startedAt: current.startedAt ?? Date.now(),
            }));
          }
          if (reply.error) throw new Error(reply.error);
          if (reply.completed) {
            setRun(harnessId, (current) =>
              applyHarnessEventToRun(
                current,
                { type: "result", sessionId: sid, isError: false },
                Date.now(),
              ),
            );
            return;
          }
        }
        await wait(800, ctrl.signal);
      }
    },
    [projectId, setRun],
  );

  const runThread = useCallback(
    async (harnessId: HarnessId, text: string, ctrl: AbortController) => {
      if (!projectId) throw new Error("Project not selected");
      const created = await threadsApi.create(projectId, {
        harnessId,
        title: text.slice(0, 60),
      });
      setRun(harnessId, (current) =>
        beginParallelRun(current, created.id, Date.now()),
      );
      const res = await fetch(threadsApi.runUrl(created.id), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: text, mode: "build" }),
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Request failed: ${res.status}`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let done = false;
      while (!done) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        const parsed = consumeSseBuffer(buffer);
        buffer = parsed.rest;
        if (parsed.done) done = true;
        for (const event of parsed.events) {
          if (event.type === "permission" || event.type === "question") {
            void threadsApi.interrupt(created.id).catch(() => {});
            throw new Error(
              event.type === "permission"
                ? `Blocked by permission request (${event.label}). Continue this task in the Agent panel.`
                : "Blocked by an interactive question. Continue this task in the Agent panel.",
            );
          }
          setRun(harnessId, (current) =>
            applyHarnessEventToRun(current, event, Date.now()),
          );
        }
      }
      if (ctrl.signal.aborted) throw abortError();
      setRun(harnessId, (current) => {
        if (current.status === "queued" || current.status === "running") {
          return finishParallelRun(
            current,
            current.output ? {} : { error: "Run ended without a response" },
            Date.now(),
          );
        }
        return current;
      });
    },
    [projectId, setRun],
  );

  const runOne = useCallback(
    async (harnessId: HarnessId, text: string) => {
      if (controllersRef.current.has(harnessId)) return;
      const ctrl = new AbortController();
      controllersRef.current.set(harnessId, ctrl);
      setRun(harnessId, createParallelRun(harnessId));
      try {
        if (HARNESS_PROTOCOLS[harnessId] === "proxy") {
          await runOpencode(harnessId, text, ctrl);
        } else {
          await runThread(harnessId, text, ctrl);
        }
      } catch (err) {
        setRun(harnessId, (current) => {
          if (isAbort(err, ctrl.signal)) {
            return finishParallelRun(current, { cancelled: true }, Date.now());
          }
          return finishParallelRun(
            current,
            { error: err instanceof Error ? err.message : String(err) },
            Date.now(),
          );
        });
      } finally {
        controllersRef.current.delete(harnessId);
      }
    },
    [runOpencode, runThread, setRun],
  );

  const handleRunAll = useCallback(() => {
    const text = prompt.trim();
    if (!text || !projectId || runningAny || selected.length === 0) return;
    setNow(Date.now());
    for (const harnessId of selected) {
      void runOne(harnessId, text);
    }
  }, [prompt, projectId, runningAny, selected, runOne]);

  const cancelRun = useCallback(
    (harnessId: HarnessId) => {
      const ctrl = controllersRef.current.get(harnessId);
      ctrl?.abort();
      const run = runsRef.current[harnessId];
      if (projectId && run?.threadId) {
        if (HARNESS_PROTOCOLS[harnessId] === "proxy") {
          void fetch(
            `${API_BASE}/api/harness/opencode/${enc(projectId)}/proxy/session/${enc(run.threadId)}/abort`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: "{}",
            },
          ).catch(() => {});
        } else {
          void threadsApi.interrupt(run.threadId).catch(() => {});
        }
      }
      setRun(harnessId, (current) =>
        finishParallelRun(current, { cancelled: true }, Date.now()),
      );
    },
    [projectId, setRun],
  );

  const stopAll = useCallback(() => {
    for (const harnessId of [...controllersRef.current.keys()]) {
      cancelRun(harnessId);
    }
  }, [cancelRun]);

  const toggleHarness = (id: HarnessId) => {
    if (runningAny) return;
    setSelected((prev) => toggleHarnessSelection(prev, id));
  };

  if (!directory) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-neutral-500">
        <Users size={30} strokeWidth={1} />
        <p className="text-sm text-neutral-300">Parallel agents need a project folder</p>
        <p className="text-xs text-neutral-500">
          Choose a project directory before running agents.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-neutral-900">
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-neutral-800 px-3 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Users size={14} className="text-neutral-400" />
            <h2 className="text-[13px] font-medium text-neutral-100">
              Parallel agents
            </h2>
            {summary.total > 0 && (
              <span className="text-[10px] text-neutral-500">
                {summary.running + summary.queued > 0
                  ? `${summary.running + summary.queued} running`
                  : `${summary.done}/${summary.total} done${summary.error ? ` · ${summary.error} failed` : ""}`}
              </span>
            )}
          </div>
          <p className="mt-1 text-[11px] text-neutral-500">
            Run one prompt across multiple harnesses and compare their answers side by side.
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            title="Close parallel agents"
            aria-label="Close parallel agents"
            className="shrink-0 cursor-pointer rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white"
          >
            <X size={14} />
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <div className="flex flex-col gap-3">
          <div>
            <div className="mb-1.5 text-[10px] uppercase tracking-wide text-neutral-500">
              Harnesses
            </div>
            <div className="flex flex-wrap gap-1.5">
              {HARNESS_IDS.map((id) => {
                const active = selected.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => toggleHarness(id)}
                    disabled={runningAny}
                    aria-pressed={active}
                    className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] transition-colors ${
                      active
                        ? "border-sky-500/40 bg-sky-500/15 text-sky-100"
                        : "border-neutral-700 bg-neutral-950 text-neutral-400 hover:border-neutral-600 hover:text-neutral-200"
                    } ${runningAny ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${active ? "bg-sky-400" : "bg-neutral-600"}`}
                    />
                    {HARNESS_LABELS[id]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-lg border border-neutral-800 bg-neutral-950/60 p-2.5">
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  handleRunAll();
                }
              }}
              rows={3}
              placeholder="Ask all selected agents the same thing… (Ctrl/Cmd+Enter to run)"
              aria-label="Prompt for parallel agents"
              className="w-full resize-y bg-transparent text-[12px] leading-relaxed text-neutral-100 outline-none placeholder:text-neutral-600"
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] text-neutral-600">
                {selected.length} selected · runs concurrently in the same workspace
              </span>
              <div className="flex items-center gap-1.5">
                {runningAny && (
                  <button
                    type="button"
                    onClick={stopAll}
                    className="flex cursor-pointer items-center gap-1.5 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200 transition-colors hover:bg-rose-500/20"
                  >
                    <Square size={11} />
                    Stop all
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRunAll}
                  disabled={!prompt.trim() || runningAny || selected.length === 0}
                  className="flex cursor-pointer items-center gap-1.5 rounded-md bg-sky-600 px-3 py-1.5 text-[11px] font-medium text-white transition-colors hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {runningAny ? (
                    <Loader2 size={11} className="animate-spin" />
                  ) : (
                    <Play size={11} />
                  )}
                  Run in parallel
                </button>
              </div>
            </div>
          </div>

          <div className="grid gap-2 md:grid-cols-2">
            {selected.map((harnessId) => {
              const run = runs[harnessId] ?? createParallelRun(harnessId);
              const isRunning = run.status === "running" || run.status === "queued";
              const duration = formatRunDuration(run.startedAt, run.endedAt, now);
              return (
                <div
                  key={harnessId}
                  className="flex min-h-[8rem] min-w-0 flex-col overflow-hidden rounded-lg border border-neutral-800 bg-neutral-950/60"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-neutral-800 px-2.5 py-1.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-[12px] font-medium text-neutral-100">
                        {HARNESS_LABELS[harnessId]}
                      </span>
                      <span
                        className={`flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] ${STATUS_STYLES[run.status] ?? STATUS_STYLES.queued}`}
                      >
                        <StatusIcon status={run.status} />
                        {statusLabel(run.status)}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {duration && (
                        <span className="font-mono text-[10px] text-neutral-500">
                          {duration}
                        </span>
                      )}
                      {isRunning && (
                        <button
                          type="button"
                          onClick={() => cancelRun(harnessId)}
                          title={`Cancel ${HARNESS_LABELS[harnessId]}`}
                          aria-label={`Cancel ${HARNESS_LABELS[harnessId]}`}
                          className="cursor-pointer rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-rose-300"
                        >
                          <Square size={10} />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2">
                    {run.error ? (
                      <p className="whitespace-pre-wrap break-words text-[11px] leading-relaxed text-rose-300">
                        {run.error}
                      </p>
                    ) : run.output ? (
                      <p className="whitespace-pre-wrap break-words text-[11px] leading-relaxed text-neutral-300">
                        {run.output}
                      </p>
                    ) : isRunning ? (
                      <p className="text-[11px] text-neutral-500">
                        {run.status === "queued"
                          ? "Queued…"
                          : "Waiting for output…"}
                      </p>
                    ) : (
                      <p className="text-[11px] text-neutral-600">
                        Ready. Run a prompt to see output here.
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
