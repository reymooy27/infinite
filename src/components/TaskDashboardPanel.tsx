import { useCallback, useEffect, useState } from "react";
import {
  ArrowUp,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileDiff,
  GitBranch,
  GitPullRequest,
  ListChecks,
  LoaderCircle,
  MinusCircle,
  RefreshCw,
  X,
  XCircle,
} from "lucide-react";
import { api } from "@/lib/api";
import {
  checkBucketClass,
  checkBucketLabel,
  describeGitSummary,
  prStateLabel,
  summarizeTaskChecks,
  type CheckBucket,
  type CreatePrResponse,
  type TaskCheck,
  type TaskDashboardResponse,
  type TaskDashboardRow,
} from "@/lib/task-dashboard";

interface TaskDashboardPanelProps {
  open: boolean;
  projectId: string | null;
  activeTaskId: string | null;
  onSelectTask: (taskId: string) => void;
  onClose: () => void;
  embedded?: boolean;
}

function CheckIcon({ bucket }: { bucket: CheckBucket }) {
  if (bucket === "pass") return <CheckCircle2 size={11} className="shrink-0 text-emerald-400" />;
  if (bucket === "fail") return <XCircle size={11} className="shrink-0 text-rose-400" />;
  if (bucket === "pending") return <Clock size={11} className="shrink-0 text-amber-400" />;
  return <MinusCircle size={11} className="shrink-0 text-neutral-500" />;
}

function CheckRow({ check }: { check: TaskCheck }) {
  const label = checkBucketLabel(check.bucket);
  const content = (
    <>
      <CheckIcon bucket={check.bucket} />
      <span className="min-w-0 flex-1 truncate text-[10px] text-neutral-300">
        {check.name}
        {check.workflow ? (
          <span className="ml-1 text-neutral-600">· {check.workflow}</span>
        ) : null}
      </span>
      <span
        className={`shrink-0 rounded border px-1 py-0.5 text-[9px] ${checkBucketClass(check.bucket)}`}
      >
        {label}
      </span>
      {check.url && <ExternalLink size={10} className="shrink-0 text-neutral-600" />}
    </>
  );
  if (check.url) {
    return (
      <a
        href={check.url}
        target="_blank"
        rel="noopener noreferrer"
        title={`${check.name}: ${label}`}
        className="flex items-center gap-1.5 rounded px-1.5 py-1 hover:bg-neutral-800/60"
      >
        {content}
      </a>
    );
  }
  return (
    <div
      title={`${check.name}: ${label}`}
      className="flex items-center gap-1.5 rounded px-1.5 py-1"
    >
      {content}
    </div>
  );
}

function formatRelativeTime(iso: string): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export default function TaskDashboardPanel({
  open,
  projectId,
  activeTaskId,
  onSelectTask,
  onClose,
  embedded = false,
}: TaskDashboardPanelProps) {
  const [data, setData] = useState<TaskDashboardResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [formTaskId, setFormTaskId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [baseBranch, setBaseBranch] = useState("");
  const [body, setBody] = useState("");
  const [draft, setDraft] = useState(false);
  const [prBusyId, setPrBusyId] = useState<string | null>(null);
  const [prError, setPrError] = useState("");

  const load = useCallback(
    async (silent = false) => {
      if (!projectId) {
        setData(null);
        return;
      }
      if (!silent) setLoading(true);
      try {
        const res = await api.get<TaskDashboardResponse>(
          `/api/projects/${encodeURIComponent(projectId)}/task-dashboard`,
        );
        setData(res);
        if (!silent) setError("");
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : "Failed to load task dashboard");
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [projectId],
  );

  useEffect(() => {
    if (!open || !projectId) return;
    setFormTaskId(null);
    setPrError("");
    void load();
  }, [open, projectId, load]);

  useEffect(() => {
    if (!open || !projectId) return;
    const timer = setInterval(() => {
      void load(true);
    }, 12_000);
    return () => clearInterval(timer);
  }, [open, projectId, load]);

  const openForm = (row: TaskDashboardRow) => {
    setFormTaskId(row.task.id);
    setTitle(row.task.name);
    setBaseBranch(row.task.baseBranch || "main");
    setBody("");
    setDraft(false);
    setPrError("");
  };

  const submitPr = async (row: TaskDashboardRow) => {
    if (!projectId || prBusyId) return;
    if (!title.trim()) {
      setPrError("PR title is required");
      return;
    }
    setPrBusyId(row.task.id);
    setPrError("");
    try {
      await api.post<CreatePrResponse>(
        `/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(row.task.id)}/pr`,
        {
          title: title.trim(),
          body,
          baseBranch: baseBranch.trim(),
          draft,
        },
      );
      setFormTaskId(null);
      await load(true);
    } catch (err) {
      setPrError(err instanceof Error ? err.message : "Failed to create pull request");
    } finally {
      setPrBusyId(null);
    }
  };

  const tasks = data?.tasks ?? [];

  return (
    <aside
      aria-hidden={!open}
      style={{ display: open ? undefined : "none" }}
      className={
        embedded
          ? "flex h-full w-full flex-col border-l border-neutral-800 bg-neutral-950 shadow-2xl"
          : "absolute inset-y-0 right-0 z-40 flex w-full max-w-[56rem] flex-col border-l border-neutral-800 bg-neutral-950/95 shadow-2xl backdrop-blur-md"
      }
    >
      <div className="flex items-center gap-2 border-b border-neutral-800 px-3 py-2.5">
        <ListChecks size={14} className="shrink-0 text-neutral-300" />
        <p className="min-w-0 flex-1 truncate text-[13px] font-medium text-neutral-100">
          Task dashboard
        </p>
        {tasks.length > 0 && (
          <span className="shrink-0 rounded bg-neutral-800 px-1.5 py-0.5 text-[10px] text-neutral-400">
            {tasks.length} task{tasks.length === 1 ? "" : "s"}
          </span>
        )}
        <button
          type="button"
          onClick={() => void load()}
          disabled={!projectId || loading}
          title="Refresh task dashboard"
          aria-label="Refresh task dashboard"
          className="cursor-pointer rounded p-1 text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-white disabled:opacity-40"
        >
          <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
        </button>
        <button
          type="button"
          onClick={onClose}
          title="Close"
          aria-label="Close task dashboard"
          className="cursor-pointer rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white"
        >
          <X size={12} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {error && !data && (
          <div className="mx-2 my-2 rounded-lg border border-red-500/20 bg-red-500/10 px-2.5 py-2 text-[11px] text-red-200">
            {error}
          </div>
        )}
        {error && data && (
          <div className="mx-2 mt-2 rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
            Refresh failed: {error}
          </div>
        )}

        {loading && !data && !error && (
          <div className="flex items-center justify-center py-8 text-neutral-500">
            <LoaderCircle size={14} className="mr-2 animate-spin" />
            <span className="text-xs">Loading tasks…</span>
          </div>
        )}

        {data && tasks.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-neutral-500">
            <ListChecks size={24} strokeWidth={1.2} />
            <p className="text-xs text-neutral-400">No tasks yet</p>
            <p className="max-w-xs text-[11px] leading-snug">
              Create a task from the task switcher in the top bar to get an isolated
              worktree, branch, and port.
            </p>
          </div>
        )}

        {tasks.length > 0 && (
          <div className="space-y-2 p-2">
            {tasks.map((row) => {
              const { task, git, pr } = row;
              const active = task.id === activeTaskId;
              const formOpen = formTaskId === task.id;
              const busy = prBusyId === task.id;
              const checks = pr.pullRequest?.checks ?? [];
              const checkSummary = summarizeTaskChecks(checks);
              return (
                <div
                  key={task.id}
                  className={`overflow-hidden rounded-lg border bg-neutral-900/40 ${
                    active ? "border-indigo-700/70" : "border-neutral-800"
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5 border-b border-neutral-800/70 bg-neutral-900/70 px-2 py-1.5">
                    <ListChecks size={12} className="shrink-0 text-indigo-300" />
                    <span className="min-w-0 truncate text-[12px] font-medium text-neutral-100">
                      {task.name}
                    </span>
                    {active && (
                      <span className="shrink-0 rounded bg-indigo-500/20 px-1.5 py-0.5 text-[9px] text-indigo-300">
                        Active
                      </span>
                    )}
                    <span className="min-w-0 truncate font-mono text-[10px] text-neutral-500">
                      {task.branch}
                    </span>
                    {task.port ? (
                      <span className="shrink-0 rounded bg-neutral-800 px-1.5 py-0.5 font-mono text-[9px] text-neutral-400">
                        :{task.port}
                      </span>
                    ) : null}
                    <span className="ml-auto flex shrink-0 items-center gap-1">
                      {!active && (
                        <button
                          type="button"
                          onClick={() => onSelectTask(task.id)}
                          title={`Switch workspace to ${task.name}`}
                          className="cursor-pointer rounded border border-neutral-700 px-1.5 py-0.5 text-[10px] text-neutral-300 transition-colors hover:bg-neutral-800 hover:text-white"
                        >
                          Use task
                        </button>
                      )}
                    </span>
                  </div>

                  <div className="space-y-1.5 px-2 py-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      <GitBranch size={11} className="shrink-0 text-neutral-500" />
                      <span className="font-mono text-neutral-400">
                        {git.branch ?? task.branch}
                      </span>
                      {git.ahead > 0 && (
                        <span className="flex items-center gap-0.5 rounded bg-sky-500/10 px-1 py-0.5 text-[9px] text-sky-300">
                          <ArrowUp size={9} />
                          {git.ahead}
                        </span>
                      )}
                      {git.behind > 0 && (
                        <span className="rounded bg-neutral-800 px-1 py-0.5 text-[9px] text-neutral-400">
                          ↓{git.behind}
                        </span>
                      )}
                      <span
                        className={`flex items-center gap-1 ${git.error ? "text-rose-300" : "text-neutral-500"}`}
                      >
                        <FileDiff size={10} />
                        {describeGitSummary(git)}
                      </span>
                    </div>

                    <div className="rounded-md border border-neutral-800/70 bg-neutral-950/40 px-1.5 py-1.5">
                      {!pr.available ? (
                        <p className="text-[10px] text-neutral-500">
                          Pull requests unavailable: {pr.reason ?? "unknown error"}
                        </p>
                      ) : pr.pullRequest ? (
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <GitPullRequest size={11} className="shrink-0 text-sky-300" />
                            <a
                              href={pr.pullRequest.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={pr.pullRequest.title}
                              className="min-w-0 truncate text-[11px] text-sky-300 hover:text-sky-200 hover:underline"
                            >
                              #{pr.pullRequest.number} {pr.pullRequest.title}
                            </a>
                            <span className="shrink-0 rounded border border-neutral-700 px-1 py-0.5 text-[9px] text-neutral-400">
                              {prStateLabel(pr.pullRequest)}
                            </span>
                            {pr.pullRequest.reviewDecision && (
                              <span className="shrink-0 rounded bg-neutral-800 px-1 py-0.5 text-[9px] text-neutral-400">
                                {pr.pullRequest.reviewDecision}
                              </span>
                            )}
                            {pr.pullRequest.mergeable && (
                              <span className="shrink-0 rounded bg-neutral-800 px-1 py-0.5 text-[9px] text-neutral-400">
                                {pr.pullRequest.mergeable}
                              </span>
                            )}
                            <span className="shrink-0 text-[9px] text-emerald-400">
                              +{pr.pullRequest.additions}
                            </span>
                            <span className="shrink-0 text-[9px] text-rose-400">
                              -{pr.pullRequest.deletions}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[9px]">
                            <span className="text-neutral-500">CI checks</span>
                            {checkSummary.total > 0 ? (
                              <>
                                <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1 py-0.5 text-emerald-300">
                                  {checkSummary.pass} passed
                                </span>
                                {checkSummary.fail > 0 && (
                                  <span className="rounded border border-rose-500/30 bg-rose-500/10 px-1 py-0.5 text-rose-300">
                                    {checkSummary.fail} failed
                                  </span>
                                )}
                                {checkSummary.pending > 0 && (
                                  <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1 py-0.5 text-amber-300">
                                    {checkSummary.pending} pending
                                  </span>
                                )}
                              </>
                            ) : (
                              <span className="text-neutral-600">none reported</span>
                            )}
                            {pr.pullRequest.updatedAt && (
                              <span className="ml-auto text-neutral-600">
                                updated {formatRelativeTime(pr.pullRequest.updatedAt)}
                              </span>
                            )}
                          </div>
                          {checks.length > 0 && (
                            <div className="space-y-0.5">
                              {checks.map((check, index) => (
                                <CheckRow
                                  key={`${check.name}:${index}`}
                                  check={check}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      ) : formOpen ? (
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap gap-1.5">
                            <input
                              value={title}
                              onChange={(e) => setTitle(e.target.value)}
                              placeholder="PR title"
                              aria-label="PR title"
                              disabled={busy}
                              className="min-w-0 flex-1 rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-[11px] text-neutral-100 outline-none focus:border-sky-600"
                            />
                            <input
                              value={baseBranch}
                              onChange={(e) => setBaseBranch(e.target.value)}
                              placeholder="Base branch"
                              aria-label="Base branch"
                              disabled={busy}
                              className="w-28 rounded border border-neutral-700 bg-neutral-950 px-2 py-1 font-mono text-[10px] text-neutral-100 outline-none focus:border-sky-600"
                            />
                          </div>
                          <textarea
                            value={body}
                            onChange={(e) => setBody(e.target.value)}
                            placeholder="Description (optional)"
                            aria-label="PR description"
                            rows={3}
                            disabled={busy}
                            className="w-full resize-y rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-[11px] text-neutral-100 outline-none focus:border-sky-600"
                          />
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="flex items-center gap-1 text-[10px] text-neutral-400">
                              <input
                                type="checkbox"
                                checked={draft}
                                onChange={(e) => setDraft(e.target.checked)}
                                disabled={busy}
                                className="accent-sky-500"
                              />
                              Draft
                            </label>
                            <span className="text-[9px] text-neutral-600">
                              Pushes {task.branch} to origin before creating.
                            </span>
                            <div className="ml-auto flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setFormTaskId(null);
                                  setPrError("");
                                }}
                                disabled={busy}
                                className="cursor-pointer rounded border border-neutral-700 px-1.5 py-0.5 text-[10px] text-neutral-300 hover:bg-neutral-800 disabled:opacity-40"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => void submitPr(row)}
                                disabled={busy || !title.trim()}
                                className="flex cursor-pointer items-center gap-1 rounded bg-sky-600 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                {busy ? (
                                  <LoaderCircle size={10} className="animate-spin" />
                                ) : (
                                  <GitPullRequest size={10} />
                                )}
                                Create PR
                              </button>
                            </div>
                          </div>
                          {prError && (
                            <p className="rounded border border-rose-500/20 bg-rose-500/10 px-2 py-1 text-[10px] text-rose-200">
                              {prError}
                            </p>
                          )}
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] text-neutral-500">
                            No pull request for this branch.
                          </span>
                          <button
                            type="button"
                            onClick={() => openForm(row)}
                            className="ml-auto flex cursor-pointer items-center gap-1 rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[10px] text-sky-300 transition-colors hover:bg-sky-500/20"
                          >
                            <GitPullRequest size={10} />
                            Create PR
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
