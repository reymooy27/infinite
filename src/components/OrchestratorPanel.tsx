import { resolveStoredCliModel, useHarnessModels } from "@/hooks/useHarnessModels";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  CircleAlert,
  Clock,
  Copy,
  ExternalLink,
  FileDiff,
  GitBranch,
  GitFork,
  GitPullRequest,
  HelpCircle,
  Loader2,
  LoaderCircle,
  MessageSquare,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Shield,
  Square,
  Trash2,
  X,
} from "lucide-react";
import {
  HARNESS_CAPABILITIES,
  HARNESS_IDS,
  HARNESS_LABELS,
  type HarnessEvent,
  type HarnessId,
  type HarnessQuestion,
} from "@infinite/shared";
import {
  MessageRow,
  QuestionPanel,
  type OcQuestion,
} from "@/components/chat/parts";
import type { OcMessageEntry } from "@/apps/opencode-parts";
import { getPref, setPref } from "@/lib/prefs";
import {
  applyHarnessEvent,
  applyOrchestrationStreamEvent,
  canRetryWorkerStatus,
  clipTail,
  countWorkers,
  deriveFeedbackItems,
  derivePendingInteractions,
  isOrchestrationActiveStatus,
  isWorkerActiveStatus,
  openOrchestrationStream,
  orchestratorApi,
  orchestrationStatusLabel,
  parseLimits,
  workerElapsedLabel,
  workerLiveText,
  workerStatusLabel,
  type FeedbackItem,
  type FeedbackTone,
  type OrchestrationDetail,
  type OrchestrationListItem,
  type PendingPermission,
  type PendingQuestion,
  type WorkerDiffResponse,
  type WorkerDto,
} from "@/lib/orchestrator";

const MCP_HARNESSES = HARNESS_IDS.filter(
  (id) => HARNESS_CAPABILITIES[id].mcp,
);

interface OrchestratorPanelProps {
  open: boolean;
  projectId: string | null;
  onOpenTask: (taskId: string) => void;
  onClose: () => void;
  embedded?: boolean;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function formatWhen(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function orchestrationStatusClass(status: string): string {
  switch (status) {
    case "running":
      return "border-sky-500/30 bg-sky-500/10 text-sky-300";
    case "waiting":
      return "border-amber-500/30 bg-amber-500/10 text-amber-300";
    case "done":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
    case "error":
      return "border-rose-500/30 bg-rose-500/10 text-rose-300";
    case "cancelled":
      return "border-neutral-700 bg-neutral-800/70 text-neutral-400";
    default:
      return "border-neutral-700 bg-neutral-800 text-neutral-300";
  }
}

function workerStatusClass(status: string): string {
  switch (status) {
    case "running":
      return "border-sky-500/30 bg-sky-500/10 text-sky-300";
    case "waiting":
      return "border-amber-500/30 bg-amber-500/10 text-amber-300";
    case "done":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
    case "error":
      return "border-rose-500/30 bg-rose-500/10 text-rose-300";
    case "cancelled":
      return "border-neutral-700 bg-neutral-800/70 text-neutral-400";
    default:
      return "border-neutral-700 bg-neutral-800 text-neutral-300";
  }
}

function feedbackToneClass(tone: FeedbackTone): string {
  switch (tone) {
    case "success":
      return "border-emerald-500/25 bg-emerald-500/[0.06]";
    case "warning":
      return "border-amber-500/25 bg-amber-500/[0.06]";
    case "error":
      return "border-rose-500/25 bg-rose-500/[0.06]";
    case "question":
      return "border-sky-500/25 bg-sky-500/[0.06]";
    case "user":
      return "border-[#EC5B2B]/25 bg-[#EC5B2B]/[0.06]";
    default:
      return "border-neutral-800 bg-neutral-900/70";
  }
}

function statusDotClass(status: string): string {
  switch (status) {
    case "running":
      return "bg-sky-400 animate-pulse";
    case "waiting":
      return "bg-amber-400";
    case "done":
      return "bg-emerald-400";
    case "error":
      return "bg-rose-400";
    case "queued":
      return "bg-neutral-400";
    default:
      return "bg-neutral-600";
  }
}

function SmallButton({
  onClick,
  disabled,
  title,
  children,
  tone = "neutral",
}: {
  onClick: () => void;
  disabled?: boolean;
  title?: string;
  children: React.ReactNode;
  tone?: "neutral" | "primary" | "danger" | "warning";
}) {
  const toneClass =
    tone === "primary"
      ? "border-neutral-200 bg-neutral-100 text-neutral-950 hover:bg-white"
      : tone === "danger"
        ? "border-rose-500/30 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20"
        : tone === "warning"
          ? "border-amber-500/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
          : "border-neutral-700 bg-neutral-900 text-neutral-300 hover:bg-neutral-800 hover:text-white";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${toneClass}`}
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Worker card
// ---------------------------------------------------------------------------

interface WorkerCardProps {
  orchestrationId: string;
  projectId: string;
  worker: WorkerDto;
  now: number;
  entries: OcMessageEntry[];
  pendingPermissions: PendingPermission[];
  pendingQuestions: PendingQuestion[];
  onOpenTask: (taskId: string) => void;
}

function WorkerCard({
  orchestrationId,
  projectId,
  worker,
  now,
  entries,
  pendingPermissions,
  pendingQuestions,
  onOpenTask,
}: WorkerCardProps) {
  const [messageOpen, setMessageOpen] = useState(false);
  const [messageDraft, setMessageDraft] = useState("");
  const [messageBusy, setMessageBusy] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [outputOpen, setOutputOpen] = useState(false);
  const [outputLoading, setOutputLoading] = useState(false);
  const [outputText, setOutputText] = useState("");
  const [outputError, setOutputError] = useState<string | null>(null);

  const [diffOpen, setDiffOpen] = useState(false);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diff, setDiff] = useState<WorkerDiffResponse | null>(null);
  const [diffError, setDiffError] = useState<string | null>(null);

  const [prOpen, setPrOpen] = useState(false);
  const [prTitle, setPrTitle] = useState(worker.task?.name ?? worker.name);
  const [prBase, setPrBase] = useState("");
  const [prBody, setPrBody] = useState("");
  const [prDraft, setPrDraft] = useState(false);
  const [prBusy, setPrBusy] = useState(false);
  const [prError, setPrError] = useState<string | null>(null);
  const [prUrl, setPrUrl] = useState<string | null>(null);

  const liveText = workerLiveText(entries);
  const elapsed = workerElapsedLabel(worker, now);
  const active = isWorkerActiveStatus(worker.status);
  const harnessLabel =
    HARNESS_LABELS[worker.harnessId as HarnessId] ?? worker.harnessId;

  const runAction = async (key: string, fn: () => Promise<void>) => {
    if (busyKey) return;
    setBusyKey(key);
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyKey(null);
    }
  };

  const sendMessage = async () => {
    const text = messageDraft.trim();
    if (!text || messageBusy) return;
    setMessageBusy(true);
    setActionError(null);
    try {
      await orchestratorApi.messageWorker(orchestrationId, worker.id, text);
      setMessageDraft("");
      setMessageOpen(false);
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setMessageBusy(false);
    }
  };

  const loadOutput = async () => {
    setOutputLoading(true);
    setOutputError(null);
    try {
      const res = await orchestratorApi.workerOutput(
        orchestrationId,
        worker.id,
        50_000,
      );
      setOutputText(res.text || "No output yet.");
    } catch (err) {
      setOutputError(errorMessage(err));
    } finally {
      setOutputLoading(false);
    }
  };

  const toggleOutput = () => {
    if (outputOpen) {
      setOutputOpen(false);
      return;
    }
    setOutputOpen(true);
    void loadOutput();
  };

  const loadDiff = async () => {
    setDiffLoading(true);
    setDiffError(null);
    try {
      setDiff(await orchestratorApi.workerDiff(orchestrationId, worker.id));
    } catch (err) {
      setDiffError(errorMessage(err));
    } finally {
      setDiffLoading(false);
    }
  };

  const toggleDiff = () => {
    if (diffOpen) {
      setDiffOpen(false);
      return;
    }
    setDiffOpen(true);
    void loadDiff();
  };

  const submitPr = async () => {
    if (!worker.task || prBusy) return;
    if (!prTitle.trim()) {
      setPrError("PR title is required");
      return;
    }
    setPrBusy(true);
    setPrError(null);
    try {
      const res = await orchestratorApi.createPr(projectId, worker.task.id, {
        title: prTitle.trim(),
        body: prBody,
        baseBranch: prBase.trim() || undefined,
        draft: prDraft,
      });
      setPrUrl(res.url);
      setPrOpen(false);
    } catch (err) {
      setPrError(errorMessage(err));
    } finally {
      setPrBusy(false);
    }
  };

  return (
    <div
      id={`orchestrator-worker-${worker.id}`}
      className="space-y-2 rounded-xl border border-neutral-800 bg-neutral-900/60 p-2.5"
    >
      <div className="flex items-start gap-2">
        <span
          className={`mt-1 h-2 w-2 shrink-0 rounded-full ${statusDotClass(worker.status)}`}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-xs font-medium text-neutral-100">
              {worker.name}
            </span>
            <span
              className={`rounded border px-1 py-0.5 text-[9px] uppercase tracking-wide ${workerStatusClass(worker.status)}`}
            >
              {workerStatusLabel(worker.status)}
            </span>
            <span className="rounded border border-neutral-800 bg-neutral-950 px-1 py-0.5 text-[9px] text-neutral-400">
              {worker.role}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-neutral-500">
            <span>
              {harnessLabel}
              {worker.modelLabel ? ` · ${worker.modelLabel}` : ""}
            </span>
            {worker.task && (
              <span className="inline-flex items-center gap-1 font-mono text-neutral-400">
                <GitBranch size={10} />
                {worker.task.branch}
              </span>
            )}
            {elapsed && (
              <span className="inline-flex items-center gap-1 font-mono text-neutral-500">
                <Clock size={10} />
                {elapsed}
              </span>
            )}
          </div>
        </div>
      </div>

      <p
        className="line-clamp-2 whitespace-pre-wrap break-words text-[11px] leading-relaxed text-neutral-500"
        title={worker.prompt}
      >
        {worker.prompt}
      </p>

      {actionError && (
        <div className="rounded-md border border-rose-500/25 bg-rose-500/10 px-2 py-1 text-[10px] text-rose-200">
          {actionError}
        </div>
      )}

      {pendingPermissions.map((p) => {
        const key = `perm:${p.requestId}`;
        return (
          <div
            key={p.requestId}
            className="space-y-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-100">
              <Shield size={11} />
              Permission · {p.label}
            </div>
            {p.detail && (
              <pre className="max-h-24 overflow-auto whitespace-pre-wrap break-words rounded border border-amber-500/20 bg-neutral-950/60 px-2 py-1 font-mono text-[10px] text-amber-100/80">
                {p.detail}
              </pre>
            )}
            <div className="flex flex-wrap gap-1">
              <SmallButton
                onClick={() =>
                  void runAction(key, async () => {
                    await orchestratorApi.replyPermission(
                      orchestrationId,
                      worker.id,
                      p.requestId,
                      "once",
                    );
                  })
                }
                disabled={busyKey !== null}
                tone="primary"
              >
                Allow once
              </SmallButton>
              <SmallButton
                onClick={() =>
                  void runAction(key, async () => {
                    await orchestratorApi.replyPermission(
                      orchestrationId,
                      worker.id,
                      p.requestId,
                      "always",
                    );
                  })
                }
                disabled={busyKey !== null}
              >
                Always
              </SmallButton>
              <SmallButton
                onClick={() =>
                  void runAction(key, async () => {
                    await orchestratorApi.replyPermission(
                      orchestrationId,
                      worker.id,
                      p.requestId,
                      "reject",
                    );
                  })
                }
                disabled={busyKey !== null}
                tone="danger"
              >
                Reject
              </SmallButton>
            </div>
          </div>
        );
      })}

      {pendingQuestions.map((p) => {
        const key = `question:${p.requestId}`;
        const question: OcQuestion = {
          requestID: p.requestId,
          sessionID: worker.threadId ?? worker.id,
          questions: p.questions,
        };
        return (
          <div
            key={p.requestId}
            className={busyKey === key ? "pointer-events-none opacity-60" : ""}
          >
            <div className="overflow-hidden rounded-lg border border-sky-500/25">
              <div className="flex items-center gap-1.5 border-b border-sky-500/20 bg-sky-500/10 px-2 py-1 text-[10px] font-medium text-sky-200">
                <HelpCircle size={11} />
                Worker question
              </div>
              <QuestionPanel
                key={`${p.requestId}:${p.questions.length}`}
                question={question}
                onAnswer={(answers) => {
                  void runAction(key, async () => {
                    await orchestratorApi.replyQuestion(
                      orchestrationId,
                      worker.id,
                      p.requestId,
                      answers,
                    );
                  });
                }}
              />
            </div>
          </div>
        );
      })}

      {worker.resultSummary && (
        <div className="space-y-1 rounded-lg border border-neutral-800 bg-neutral-950/60 p-2">
          <div className="text-[9px] font-medium uppercase tracking-wider text-neutral-500">
            Result
          </div>
          <div className="max-h-36 select-text overflow-y-auto whitespace-pre-wrap break-words text-[11px] leading-relaxed text-neutral-200">
            {worker.resultSummary}
          </div>
        </div>
      )}

      {worker.lastError && (
        <div className="space-y-1 rounded-lg border border-rose-500/25 bg-rose-500/10 p-2">
          <div className="text-[9px] font-medium uppercase tracking-wider text-rose-300">
            Error
          </div>
          <div className="max-h-28 select-text overflow-y-auto whitespace-pre-wrap break-words text-[11px] leading-relaxed text-rose-100">
            {worker.lastError}
          </div>
        </div>
      )}

      {!outputOpen && liveText && (
        <div className="space-y-1">
          <div className="text-[9px] font-medium uppercase tracking-wider text-neutral-600">
            Live output
          </div>
          <pre className="max-h-28 select-text overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-neutral-800 bg-neutral-950/80 px-2 py-1.5 font-mono text-[10px] leading-relaxed text-neutral-300">
            {clipTail(liveText, 700)}
          </pre>
        </div>
      )}

      {outputOpen && (
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[9px] font-medium uppercase tracking-wider text-neutral-600">
              Worker output
            </span>
            <button
              type="button"
              onClick={() => void loadOutput()}
              disabled={outputLoading}
              className="cursor-pointer text-[10px] text-neutral-500 hover:text-white disabled:opacity-40"
            >
              Refresh
            </button>
          </div>
          <div className="max-h-64 overflow-auto rounded-lg border border-neutral-800 bg-neutral-950/80 px-2 py-1.5">
            {outputLoading ? (
              <div className="flex items-center gap-1.5 text-[10px] text-neutral-500">
                <Loader2 size={11} className="animate-spin" /> Loading output…
              </div>
            ) : outputError ? (
              <div className="text-[10px] text-rose-300">{outputError}</div>
            ) : (
              <pre className="select-text whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed text-neutral-300">
                {outputText || "No output yet."}
              </pre>
            )}
          </div>
        </div>
      )}

      {diffOpen && (
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[9px] font-medium uppercase tracking-wider text-neutral-600">
              Working tree diff
            </span>
            <button
              type="button"
              onClick={() => void loadDiff()}
              disabled={diffLoading}
              className="cursor-pointer text-[10px] text-neutral-500 hover:text-white disabled:opacity-40"
            >
              Refresh
            </button>
          </div>
          <div className="max-h-52 overflow-auto rounded-lg border border-neutral-800 bg-neutral-950/80 px-2 py-1.5">
            {diffLoading ? (
              <div className="flex items-center gap-1.5 text-[10px] text-neutral-500">
                <Loader2 size={11} className="animate-spin" /> Loading diff…
              </div>
            ) : diffError ? (
              <div className="text-[10px] text-rose-300">{diffError}</div>
            ) : diff ? (
              <div className="space-y-1.5 font-mono text-[10px] text-neutral-300">
                <div className="break-all text-neutral-600">{diff.directory}</div>
                <div className="whitespace-pre-wrap break-words">
                  {diff.status || "(clean working tree)"}
                </div>
                {diff.diffStat && (
                  <div className="whitespace-pre-wrap break-words border-t border-neutral-800 pt-1 text-neutral-400">
                    {diff.diffStat}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {messageOpen && (
        <div className="space-y-1.5 rounded-lg border border-neutral-800 bg-neutral-950/60 p-2">
          <textarea
            value={messageDraft}
            onChange={(e) => setMessageDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void sendMessage();
              }
            }}
            rows={2}
            autoFocus
            placeholder="Message this worker…"
            className="w-full resize-y rounded-md border border-neutral-800 bg-neutral-950 px-2 py-1.5 text-[11px] text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-700"
          />
          <div className="flex items-center justify-end gap-1.5">
            <SmallButton
              onClick={() => {
                setMessageOpen(false);
                setMessageDraft("");
              }}
              disabled={messageBusy}
            >
              Cancel
            </SmallButton>
            <SmallButton
              onClick={() => void sendMessage()}
              disabled={messageBusy || !messageDraft.trim()}
              tone="primary"
            >
              {messageBusy ? (
                <Loader2 size={10} className="animate-spin" />
              ) : (
                <Send size={10} />
              )}
              Send
            </SmallButton>
          </div>
        </div>
      )}

      {prOpen && worker.task && (
        <div className="space-y-1.5 rounded-lg border border-neutral-800 bg-neutral-950/60 p-2">
          <div className="text-[10px] font-medium text-neutral-300">
            Create pull request
          </div>
          <div className="flex flex-wrap gap-1.5">
            <input
              value={prTitle}
              onChange={(e) => setPrTitle(e.target.value)}
              placeholder="PR title"
              aria-label="PR title"
              disabled={prBusy}
              className="min-w-0 flex-1 rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-[11px] text-neutral-100 outline-none focus:border-sky-600"
            />
            <input
              value={prBase}
              onChange={(e) => setPrBase(e.target.value)}
              placeholder="Base branch"
              aria-label="Base branch"
              disabled={prBusy}
              className="w-28 rounded border border-neutral-700 bg-neutral-950 px-2 py-1 font-mono text-[10px] text-neutral-100 outline-none focus:border-sky-600"
            />
          </div>
          <textarea
            value={prBody}
            onChange={(e) => setPrBody(e.target.value)}
            placeholder="Description (optional)"
            aria-label="PR description"
            rows={3}
            disabled={prBusy}
            className="w-full resize-y rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-[11px] text-neutral-100 outline-none focus:border-sky-600"
          />
          {prError && <div className="text-[10px] text-rose-300">{prError}</div>}
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1 text-[10px] text-neutral-400">
              <input
                type="checkbox"
                checked={prDraft}
                onChange={(e) => setPrDraft(e.target.checked)}
                disabled={prBusy}
                className="accent-sky-500"
              />
              Draft
            </label>
            <span className="text-[9px] text-neutral-600">
              Pushes {worker.task.branch} to origin first.
            </span>
            <div className="ml-auto flex items-center gap-1">
              <SmallButton
                onClick={() => {
                  setPrOpen(false);
                  setPrError(null);
                }}
                disabled={prBusy}
              >
                Cancel
              </SmallButton>
              <SmallButton
                onClick={() => void submitPr()}
                disabled={prBusy || !prTitle.trim()}
                tone="primary"
              >
                {prBusy ? (
                  <Loader2 size={10} className="animate-spin" />
                ) : (
                  <GitPullRequest size={10} />
                )}
                Create PR
              </SmallButton>
            </div>
          </div>
        </div>
      )}

      {prUrl && (
        <a
          href={prUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-[10px] text-sky-300 hover:text-sky-200"
        >
          <GitPullRequest size={10} /> View pull request
          <ExternalLink size={9} />
        </a>
      )}

      <div className="flex flex-wrap items-center gap-1 border-t border-neutral-800/80 pt-1.5">
        <SmallButton
          onClick={() => setMessageOpen((v) => !v)}
          disabled={busyKey !== null}
        >
          <MessageSquare size={10} /> Message
        </SmallButton>
        {active && (
          <SmallButton
            onClick={() =>
              void runAction("stop", async () => {
                await orchestratorApi.stopWorker(
                  orchestrationId,
                  worker.id,
                  "stopped by user",
                );
              })
            }
            disabled={busyKey !== null}
            tone="danger"
          >
            {busyKey === "stop" ? (
              <Loader2 size={10} className="animate-spin" />
            ) : (
              <Square size={9} />
            )}
            Stop
          </SmallButton>
        )}
        {canRetryWorkerStatus(worker.status) && (
          <SmallButton
            onClick={() =>
              void runAction("retry", async () => {
                await orchestratorApi.retryWorker(
                  orchestrationId,
                  worker.id,
                );
              })
            }
            disabled={busyKey !== null}
          >
            {busyKey === "retry" ? (
              <Loader2 size={10} className="animate-spin" />
            ) : (
              <RotateCcw size={10} />
            )}
            Retry
          </SmallButton>
        )}
        <SmallButton onClick={toggleOutput}>
          <FileDiff size={10} /> {outputOpen ? "Hide output" : "Output"}
        </SmallButton>
        <SmallButton onClick={toggleDiff}>
          <FileDiff size={10} /> {diffOpen ? "Hide diff" : "Diff"}
        </SmallButton>
        {worker.task && (
          <SmallButton onClick={() => onOpenTask(worker.task!.id)}>
            <ExternalLink size={10} /> Open task
          </SmallButton>
        )}
        {worker.task && (
          <SmallButton
            onClick={() => {
              setPrOpen((v) => !v);
              setPrError(null);
            }}
          >
            <GitPullRequest size={10} /> PR
          </SmallButton>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

export default function OrchestratorPanel({
  open,
  projectId,
  onOpenTask,
  onClose,
  embedded = false,
}: OrchestratorPanelProps) {
  const [items, setItems] = useState<OrchestrationListItem[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<OrchestrationDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [streamStatus, setStreamStatus] = useState<
    "connecting" | "open" | "closed" | null
  >(null);

  // Start form
  const [goal, setGoal] = useState("");
  const [title, setTitle] = useState("");
  const [harnessId, setHarnessId] = useState<HarnessId>(() => {
    const saved = getPref<string>("orchestrator:harness", "claude");
    return (MCP_HARNESSES as readonly string[]).includes(saved)
      ? (saved as HarnessId)
      : (MCP_HARNESSES[0] ?? "claude");
  });
  const [modelId, setModelId] = useState("default");
  const [maxConcurrency, setMaxConcurrency] = useState(() => {
    const saved = getPref<{ maxConcurrency?: number }>("orchestrator:limits", {});
    return String(saved.maxConcurrency ?? 2);
  });
  const [maxWorkers, setMaxWorkers] = useState(() => {
    const saved = getPref<{ maxWorkers?: number }>("orchestrator:limits", {});
    return String(saved.maxWorkers ?? 8);
  });
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Lead chat
  const [leadEntries, setLeadEntries] = useState<OcMessageEntry[]>([]);
  const [leadLoading, setLeadLoading] = useState(false);
  const [leadDraft, setLeadDraft] = useState("");
  const [leadSending, setLeadSending] = useState(false);
  const [leadPermission, setLeadPermission] = useState<{
    requestID: string;
    label: string;
    detail?: string;
  } | null>(null);
  const [leadQuestion, setLeadQuestion] = useState<HarnessQuestion | null>(null);
  const [leadAnswerBusy, setLeadAnswerBusy] = useState(false);
  const [chatTab, setChatTab] = useState<"chat" | "inbox">("chat");
  const [workerEntries, setWorkerEntries] = useState<
    Record<string, OcMessageEntry[]>
  >({});
  const [headerBusy, setHeaderBusy] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const leadSeqRef = useRef(0);
  const leadHistoryLoadedRef = useRef(false);
  const leadBufferRef = useRef<HarnessEvent[]>([]);
  const leadHistoryTokenRef = useRef(0);
  const workerSeqRef = useRef<Record<string, number>>({});
  const hasSnapshotRef = useRef(false);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const chatAtBottomRef = useRef(true);

  const selectedKey = useMemo(
    () =>
      projectId
        ? `orchestrator:selected:${projectId}`
        : "orchestrator:selected",
    [projectId],
  );

  const { models, loading: modelListLoading } = useHarnessModels(projectId, harnessId);

  useEffect(() => {
    const saved = getPref<string>(`orchestrator:model:${harnessId}`, "");
    setModelId(resolveStoredCliModel(harnessId, saved)?.modelID ?? "default");
  }, [harnessId]);

  const loadList = useCallback(
    async (silent = false): Promise<OrchestrationListItem[] | null> => {
      if (!projectId) return null;
      if (!silent) setListLoading(true);
      try {
        const list = await orchestratorApi.list(projectId);
        setItems(list);
        return list;
      } catch (err) {
        setError(errorMessage(err));
        return null;
      } finally {
        if (!silent) setListLoading(false);
      }
    },
    [projectId],
  );

  // Initial list + restore last selected orchestration.
  useEffect(() => {
    if (!projectId) {
      setItems([]);
      setSelectedId(null);
      setDetail(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const list = await loadList();
      if (cancelled) return;
      const saved = getPref<string>(selectedKey, "");
      if (saved && list?.some((item) => item.id === saved)) {
        setSelectedId(saved);
      } else if (saved) {
        setPref(selectedKey, "");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, selectedKey, loadList]);

  // Load detail for selected orchestration.
  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    setError(null);
    orchestratorApi
      .get(selectedId)
      .then((data) => {
        if (cancelled) return;
        setDetail(data);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(errorMessage(err));
        setDetail(null);
        setSelectedId(null);
        setPref(selectedKey, "");
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, selectedKey]);

  // Reset per-orchestration ephemeral state on switch.
  useEffect(() => {
    setLeadEntries([]);
    setLeadPermission(null);
    setLeadQuestion(null);
    setLeadDraft("");
    setLeadLoading(false);
    setChatTab("chat");
    setWorkerEntries({});
    leadHistoryLoadedRef.current = false;
    leadBufferRef.current = [];
    leadHistoryTokenRef.current += 1;
    workerSeqRef.current = {};
    hasSnapshotRef.current = false;
  }, [selectedId]);

  const loadLeadHistory = useCallback(async (threadId: string | null) => {
    const token = ++leadHistoryTokenRef.current;
    leadHistoryLoadedRef.current = false;
    leadBufferRef.current = [];
    if (!threadId) {
      setLeadEntries([]);
      setLeadLoading(false);
      leadHistoryLoadedRef.current = true;
      return;
    }
    setLeadLoading(true);
    let base: OcMessageEntry[] = [];
    let failed: string | null = null;
    try {
      base = await orchestratorApi.leadMessages(threadId);
    } catch (err) {
      failed = errorMessage(err);
    }
    if (leadHistoryTokenRef.current !== token) return;
    const buffered = leadBufferRef.current;
    leadBufferRef.current = [];
    let seq = base.length;
    let entries = base;
    for (const event of buffered) {
      entries = applyHarnessEvent(entries, event, seq++);
    }
    setLeadEntries(entries);
    leadSeqRef.current = seq;
    leadHistoryLoadedRef.current = true;
    setLeadLoading(false);
    if (failed) setError(failed);
  }, []);

  const loadLeadHistoryRef = useRef(loadLeadHistory);
  loadLeadHistoryRef.current = loadLeadHistory;

  useEffect(() => {
    void loadLeadHistory(detail?.leadThreadId ?? null);
  }, [detail?.leadThreadId, selectedId, loadLeadHistory]);

  // SSE stream for selected orchestration.
  useEffect(() => {
    if (!selectedId) {
      setStreamStatus(null);
      return;
    }
    const close = openOrchestrationStream(
      orchestratorApi.eventsUrl(selectedId),
      {
        onEvent: (event) => {
          if (event.type === "snapshot") {
            const snapshot = event.data;
            hasSnapshotRef.current = true;
            setDetail(snapshot);
            if (snapshot.leadThreadId && leadHistoryLoadedRef.current) {
              void loadLeadHistoryRef.current(snapshot.leadThreadId);
            }
            return;
          }
          setDetail((prev) =>
            applyOrchestrationStreamEvent(prev, event),
          );
          if (event.type === "lead-output") {
            const harnessEvent = event.data.event;
            if (harnessEvent.type === "permission") {
              setLeadPermission({
                requestID: harnessEvent.requestID,
                label: harnessEvent.label,
                ...(harnessEvent.detail
                  ? { detail: harnessEvent.detail }
                  : {}),
              });
              return;
            }
            if (harnessEvent.type === "question") {
              setLeadQuestion(harnessEvent.question);
              return;
            }
            if (
              harnessEvent.type === "result" ||
              harnessEvent.type === "error"
            ) {
              setLeadPermission(null);
              setLeadQuestion(null);
            }
            if (!leadHistoryLoadedRef.current) {
              leadBufferRef.current.push(harnessEvent);
              return;
            }
            const seq = leadSeqRef.current++;
            setLeadEntries((prev) =>
              applyHarnessEvent(prev, harnessEvent, seq),
            );
          } else if (event.type === "worker-output") {
            const { workerId, event: harnessEvent } = event.data;
            if (
              harnessEvent.type === "permission" ||
              harnessEvent.type === "question"
            ) {
              return;
            }
            const seq = workerSeqRef.current[workerId] ?? 0;
            workerSeqRef.current[workerId] = seq + 1;
            setWorkerEntries((prev) => ({
              ...prev,
              [workerId]: applyHarnessEvent(
                prev[workerId] ?? [],
                harnessEvent,
                seq,
              ),
            }));
          }
        },
        onStatus: (status) => setStreamStatus(status),
        onError: (message) => {
          // Keep the last snapshot visible; reconnect retries automatically.
          if (!hasSnapshotRef.current) setError(message);
        },
      },
    );
    return () => close();
  }, [selectedId]);

  // The orchestration stream forwards lead events live; this thread stream
  // replays pending lead permissions/questions when the panel reconnects.
  const leadThreadId = detail?.leadThreadId ?? null;
  const leadThreadRunning = detail?.leadThread?.status === "running";
  useEffect(() => {
    if (!leadThreadId || !leadThreadRunning) return;
    const es = new EventSource(orchestratorApi.leadEventsUrl(leadThreadId));
    es.onmessage = (msg) => {
      if (msg.data === "[DONE]") {
        es.close();
        return;
      }
      let harnessEvent: HarnessEvent;
      try {
        harnessEvent = JSON.parse(msg.data) as HarnessEvent;
      } catch {
        return;
      }
      if (harnessEvent.type === "permission") {
        setLeadPermission({
          requestID: harnessEvent.requestID,
          label: harnessEvent.label,
          ...(harnessEvent.detail ? { detail: harnessEvent.detail } : {}),
        });
      } else if (harnessEvent.type === "question") {
        setLeadQuestion(harnessEvent.question);
      } else if (
        harnessEvent.type === "result" ||
        harnessEvent.type === "error"
      ) {
        setLeadPermission(null);
        setLeadQuestion(null);
      }
    };
    es.onerror = () => {
      es.close();
    };
    return () => es.close();
  }, [leadThreadId, leadThreadRunning]);

  // Elapsed time ticker while a detail is open.
  useEffect(() => {
    if (!detail) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [detail?.id]);

  // Auto-scroll lead chat when new entries arrive and user is at the bottom.
  useEffect(() => {
    if (chatTab !== "chat") return;
    const el = chatScrollRef.current;
    if (el && chatAtBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [leadEntries, leadLoading, chatTab]);

  const pending = useMemo(
    () => derivePendingInteractions(detail?.events ?? []),
    [detail?.events],
  );
  const feedbackItems = useMemo(
    () => deriveFeedbackItems(detail?.events ?? []),
    [detail?.events],
  );
  const counts = useMemo(
    () => countWorkers(detail?.workers ?? []),
    [detail?.workers],
  );

  const chooseHarness = (next: HarnessId) => {
    setHarnessId(next);
    setPref("orchestrator:harness", next);
  };

  const chooseModel = (next: string) => {
    setModelId(next);
    setPref(`orchestrator:model:${harnessId}`, next);
  };

  const handleCreate = async () => {
    if (!projectId || creating) return;
    const goalText = goal.trim();
    if (!goalText) {
      setFormError("Goal is required");
      return;
    }
    setCreating(true);
    setFormError(null);
    setError(null);
    const limits = parseLimits({ maxConcurrency, maxWorkers });
    try {
      const created = await orchestratorApi.create(projectId, {
        goal: goalText,
        title: title.trim() || undefined,
        harnessId,
        modelLabel: modelId && modelId !== "default" ? modelId : null,
        maxConcurrency: limits.maxConcurrency,
        maxWorkers: limits.maxWorkers,
      });
      setPref("orchestrator:limits", limits);
      setGoal("");
      setTitle("");
      let startError: string | null = null;
      try {
        const started = await orchestratorApi.start(created.id);
        setDetail(started);
      } catch (err) {
        startError = errorMessage(err);
      }
      setSelectedId(created.id);
      setPref(selectedKey, created.id);
      if (startError) setError(`Started orchestration was saved, but start failed: ${startError}`);
      await loadList(true);
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  const handleHeaderAction = async (
    key: string,
    fn: () => Promise<OrchestrationDetail | null>,
  ) => {
    if (!selectedId || headerBusy) return;
    setHeaderBusy(key);
    setError(null);
    setNotice(null);
    try {
      const result = await fn();
      if (result) setDetail(result);
      await loadList(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setHeaderBusy(null);
    }
  };

  const refreshAll = async () => {
    if (!selectedId) {
      await loadList();
      return;
    }
    setHeaderBusy("refresh");
    setError(null);
    try {
      const fresh = await orchestratorApi.get(selectedId);
      setDetail(fresh);
      if (fresh.leadThreadId) void loadLeadHistory(fresh.leadThreadId);
      await loadList(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setHeaderBusy(null);
    }
  };

  const sendLead = async () => {
    if (!selectedId || !leadDraft.trim() || leadSending) return;
    const prompt = leadDraft.trim();
    setLeadSending(true);
    setError(null);
    setNotice(null);
    const optimisticId = `orchestrator-user-${Date.now()}`;
    const optimistic: OcMessageEntry = {
      info: {
        id: optimisticId,
        role: "user",
        time: { created: Date.now() },
      },
      parts: [{ id: `${optimisticId}-text`, type: "text", text: prompt }],
    };
    setLeadDraft("");
    chatAtBottomRef.current = true;
    setLeadEntries((prev) => [...prev, optimistic]);
    try {
      await orchestratorApi.message(selectedId, prompt);
    } catch (err) {
      setLeadEntries((prev) =>
        prev.filter((entry) => entry.info.id !== optimisticId),
      );
      setLeadDraft(prompt);
      setError(errorMessage(err));
    } finally {
      setLeadSending(false);
    }
  };

  const replyLeadPermission = async (reply: "once" | "always" | "reject") => {
    if (!detail?.leadThreadId || !leadPermission || leadAnswerBusy) return;
    setLeadAnswerBusy(true);
    setError(null);
    try {
      await orchestratorApi.replyLeadPermission(
        detail.leadThreadId,
        leadPermission.requestID,
        reply,
      );
      setLeadPermission(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLeadAnswerBusy(false);
    }
  };

  const replyLeadQuestion = async (answers: string[][]) => {
    if (!detail?.leadThreadId || !leadQuestion || leadAnswerBusy) return;
    setLeadAnswerBusy(true);
    setError(null);
    try {
      await orchestratorApi.replyLeadQuestion(
        detail.leadThreadId,
        leadQuestion.requestID,
        answers,
      );
      setLeadQuestion(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLeadAnswerBusy(false);
    }
  };

  const copySummaries = async () => {
    if (!detail) return;
    const lines: string[] = [
      `# ${detail.title}`,
      "",
      `Goal: ${detail.goal}`,
      "",
    ];
    if (detail.finalSummary) {
      lines.push("## Final summary", "", detail.finalSummary, "");
    }
    for (const worker of detail.workers) {
      lines.push(
        `## ${worker.name} (${workerStatusLabel(worker.status)})`,
        "",
      );
      if (worker.role) lines.push(`Role: ${worker.role}`);
      if (worker.task?.branch) lines.push(`Branch: ${worker.task.branch}`);
      if (worker.resultSummary) lines.push("", worker.resultSummary);
      if (worker.lastError) lines.push("", `Error: ${worker.lastError}`);
      lines.push("");
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setNotice("Copied summaries to clipboard");
      setTimeout(() => setNotice(null), 2500);
    } catch {
      setError("Clipboard is unavailable in this browser context");
    }
  };

  const deleteOrchestration = async (item: OrchestrationListItem) => {
    if (!projectId) return;
    if (
      !window.confirm(
        `Delete orchestration "${item.title}"? Running workers will be cancelled.`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      await orchestratorApi.remove(item.id);
      if (selectedId === item.id) {
        setSelectedId(null);
        setDetail(null);
        setPref(selectedKey, "");
      }
      await loadList(true);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const openOrchestration = (id: string) => {
    setDetail(null);
    setSelectedId(id);
    setPref(selectedKey, id);
    setError(null);
  };

  const backToList = () => {
    setSelectedId(null);
    setDetail(null);
    setError(null);
    void loadList(true);
  };

  const leadActive = detail ? isOrchestrationActiveStatus(detail.status) : false;
  const canMessageLead = Boolean(
    detail?.leadThreadId && leadActive && !leadSending,
  );

  const panelClass = embedded
    ? "flex h-full w-full flex-col border-l border-neutral-800 bg-neutral-950 shadow-2xl"
    : "absolute inset-y-0 right-0 z-40 flex w-full max-w-[64rem] flex-col border-l border-neutral-800 bg-neutral-950/95 shadow-2xl backdrop-blur-md";

  return (
    <aside
      aria-hidden={!open}
      style={{ display: open ? undefined : "none" }}
      className={panelClass}
    >
      {/* Header */}
      <div className="flex shrink-0 items-center gap-2 border-b border-neutral-800 px-3 py-2.5">
        {detail && (
          <button
            type="button"
            onClick={backToList}
            title="Back to orchestrations"
            aria-label="Back to orchestrations"
            className="cursor-pointer rounded p-1 text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-white"
          >
            <ArrowLeft size={13} />
          </button>
        )}
        <GitFork size={14} className="shrink-0 text-neutral-300" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-neutral-100">
            {detail ? detail.title : "Orchestrator"}
          </p>
          {detail && (
            <p
              className="truncate text-[10px] text-neutral-500"
              title={detail.goal}
            >
              {detail.harnessId}
              {detail.modelLabel ? ` · ${detail.modelLabel}` : ""} · {detail.goal}
            </p>
          )}
        </div>

        {detail && (
          <>
            <span
              className={`hidden shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] sm:inline-flex ${orchestrationStatusClass(detail.status)}`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${statusDotClass(detail.status)}`}
              />
              {orchestrationStatusLabel(detail.status)}
            </span>
            {streamStatus === "closed" && (
              <span
                title="Live stream reconnecting"
                className="shrink-0 text-[9px] text-amber-400"
              >
                reconnecting…
              </span>
            )}
            <button
              type="button"
              onClick={() => void refreshAll()}
              disabled={headerBusy !== null}
              title="Refresh"
              aria-label="Refresh orchestration"
              className="cursor-pointer rounded p-1 text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-white disabled:opacity-40"
            >
              <RefreshCw
                size={12}
                className={headerBusy === "refresh" ? "animate-spin" : ""}
              />
            </button>
          </>
        )}
        {!detail && (
          <button
            type="button"
            onClick={() => void loadList()}
            disabled={listLoading}
            title="Refresh orchestrations"
            aria-label="Refresh orchestrations"
            className="cursor-pointer rounded p-1 text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-white disabled:opacity-40"
          >
            <RefreshCw size={12} className={listLoading ? "animate-spin" : ""} />
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          title="Close"
          aria-label="Close orchestrator"
          className="cursor-pointer rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white"
        >
          <X size={12} />
        </button>
      </div>

      {(error || notice) && (
        <div className="shrink-0 px-2 pt-2">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-500/25 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-200">
              <CircleAlert size={12} className="mt-0.5 shrink-0" />
              <span className="min-w-0 flex-1 break-words">{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="cursor-pointer text-rose-300 hover:text-white"
                aria-label="Dismiss error"
              >
                <X size={11} />
              </button>
            </div>
          )}
          {notice && (
            <div className="mt-1 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-2 text-[11px] text-emerald-200">
              {notice}
            </div>
          )}
        </div>
      )}

      {/* Detail loading */}
      {selectedId && detailLoading && !detail && (
        <div className="flex flex-1 items-center justify-center gap-2 text-xs text-neutral-500">
          <LoaderCircle size={14} className="animate-spin" /> Loading orchestration…
        </div>
      )}

      {/* Detail view */}
      {detail && (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Detail toolbar */}
          <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-neutral-800 px-3 py-2">
            <div className="flex flex-wrap items-center gap-1 text-[10px]">
              <span className="rounded border border-neutral-800 bg-neutral-900 px-1.5 py-0.5 text-neutral-300">
                {counts.done}/{counts.total} done
              </span>
              {counts.running > 0 && (
                <span className="rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-sky-300">
                  {counts.running} running
                </span>
              )}
              {counts.queued > 0 && (
                <span className="rounded border border-neutral-700 bg-neutral-800 px-1.5 py-0.5 text-neutral-300">
                  {counts.queued} queued
                </span>
              )}
              {counts.waiting > 0 && (
                <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-amber-300">
                  {counts.waiting} waiting
                </span>
              )}
              {counts.error > 0 && (
                <span className="rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-rose-300">
                  {counts.error} failed
                </span>
              )}
              <span className="rounded border border-neutral-800 px-1.5 py-0.5 text-neutral-500">
                max {detail.maxConcurrency} parallel · {detail.maxWorkers} total
              </span>
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-1">
              {detail.status === "idle" && (
                <SmallButton
                  onClick={() =>
                    void handleHeaderAction("start", () =>
                      orchestratorApi.start(detail.id),
                    )
                  }
                  disabled={headerBusy !== null}
                  tone="primary"
                >
                  {headerBusy === "start" ? (
                    <Loader2 size={10} className="animate-spin" />
                  ) : (
                    <Play size={10} />
                  )}
                  Start
                </SmallButton>
              )}
              {leadActive && (
                <SmallButton
                  onClick={() =>
                    void handleHeaderAction("pause", () =>
                      orchestratorApi.pause(detail.id),
                    )
                  }
                  disabled={headerBusy !== null}
                  tone="warning"
                >
                  {headerBusy === "pause" ? (
                    <Loader2 size={10} className="animate-spin" />
                  ) : (
                    <Pause size={10} />
                  )}
                  Pause
                </SmallButton>
              )}
              {leadActive && detail.status === "waiting" && (
                <SmallButton
                  onClick={() =>
                    void handleHeaderAction("resume", () =>
                      orchestratorApi.resume(detail.id),
                    )
                  }
                  disabled={headerBusy !== null}
                  tone="primary"
                >
                  {headerBusy === "resume" ? (
                    <Loader2 size={10} className="animate-spin" />
                  ) : (
                    <Play size={10} />
                  )}
                  Resume
                </SmallButton>
              )}
              {leadActive && (
                <SmallButton
                  onClick={() => {
                    if (
                      !window.confirm(
                        "Cancel this orchestration and stop all active workers?",
                      )
                    ) {
                      return;
                    }
                    void handleHeaderAction("cancel", () =>
                      orchestratorApi.cancel(detail.id),
                    );
                  }}
                  disabled={headerBusy !== null}
                  tone="danger"
                >
                  {headerBusy === "cancel" ? (
                    <Loader2 size={10} className="animate-spin" />
                  ) : (
                    <Square size={9} />
                  )}
                  Cancel
                </SmallButton>
              )}
              <SmallButton
                onClick={() => void copySummaries()}
                title="Copy final and worker summaries"
              >
                <Copy size={10} /> Copy summaries
              </SmallButton>
            </div>
          </div>

          {(detail.finalSummary || detail.lastError) && (
            <div className="shrink-0 space-y-1.5 border-b border-neutral-800 px-3 py-2">
              {detail.finalSummary && (
                <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] p-2">
                  <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-emerald-300">
                    Final summary
                  </div>
                  <div className="max-h-48 select-text overflow-y-auto whitespace-pre-wrap break-words text-[11px] leading-relaxed text-neutral-200">
                    {detail.finalSummary}
                  </div>
                </div>
              )}
              {detail.lastError && (
                <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 p-2 text-[11px] text-rose-200">
                  {detail.lastError}
                </div>
              )}
            </div>
          )}

          {/* Two-pane: lead chat / workers */}
          <div className="flex min-h-0 flex-1 flex-col md:flex-row">
            {/* Left: lead chat + feedback */}
            <div className="flex min-h-0 flex-1 flex-col border-b border-neutral-800 md:border-b-0 md:border-r">
              <div className="flex shrink-0 items-center gap-1 border-b border-neutral-800 px-2 py-1">
                <button
                  type="button"
                  onClick={() => setChatTab("chat")}
                  className={`cursor-pointer rounded px-2 py-1 text-[11px] transition-colors ${
                    chatTab === "chat"
                      ? "bg-neutral-800 text-white"
                      : "text-neutral-400 hover:bg-neutral-900 hover:text-neutral-200"
                  }`}
                >
                  Lead chat
                </button>
                <button
                  type="button"
                  onClick={() => setChatTab("inbox")}
                  className={`cursor-pointer rounded px-2 py-1 text-[11px] transition-colors ${
                    chatTab === "inbox"
                      ? "bg-neutral-800 text-white"
                      : "text-neutral-400 hover:bg-neutral-900 hover:text-neutral-200"
                  }`}
                >
                  Feedback
                  {feedbackItems.length > 0 && (
                    <span className="ml-1 rounded bg-neutral-700 px-1 text-[9px] text-neutral-200">
                      {feedbackItems.length}
                    </span>
                  )}
                </button>
                <div className="ml-auto flex items-center gap-1 text-[10px] text-neutral-500">
                  {detail.leadThread && (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${statusDotClass(
                        detail.leadThread.status === "running"
                          ? "running"
                          : detail.leadThread.status === "error"
                            ? "error"
                            : "done",
                      )}`}
                      title={`Lead thread: ${detail.leadThread.status}`}
                    />
                  )}
                  <span>Lead</span>
                </div>
              </div>

              {chatTab === "chat" ? (
                <>
                  <div
                    ref={chatScrollRef}
                    onScroll={() => {
                      const el = chatScrollRef.current;
                      if (!el) return;
                      chatAtBottomRef.current =
                        el.scrollHeight - el.scrollTop - el.clientHeight < 80;
                    }}
                    className="min-h-0 flex-1 touch-auto select-text space-y-3 overflow-y-auto overflow-x-hidden px-3 py-2.5"
                  >
                    {leadLoading && leadEntries.length === 0 ? (
                      <div className="flex h-full items-center justify-center gap-2 text-xs text-neutral-500">
                        <Loader2 size={12} className="animate-spin" /> Loading lead conversation…
                      </div>
                    ) : leadEntries.length === 0 ? (
                      <div className="flex h-full items-center justify-center px-4 text-center text-xs text-neutral-600">
                        {detail.leadThreadId
                          ? "No lead messages yet."
                          : "Start the orchestration to create the lead session."}
                      </div>
                    ) : (
                      leadEntries.map((entry) => (
                        <MessageRow key={entry.info.id} entry={entry} />
                      ))
                    )}
                    {detail.leadThread?.status === "running" && (
                      <div className="flex items-center gap-2 text-[11px] text-neutral-500">
                        <Loader2 size={11} className="animate-spin" />
                        Lead working…
                      </div>
                    )}
                  </div>

                  {leadPermission && (
                    <div className="shrink-0 space-y-1.5 border-t border-neutral-800 bg-amber-500/[0.06] px-3 py-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-100">
                        <Shield size={12} /> Lead permission · {leadPermission.label}
                      </div>
                      {leadPermission.detail && (
                        <pre className="max-h-24 overflow-auto whitespace-pre-wrap break-words rounded border border-amber-500/20 bg-neutral-950/60 px-2 py-1 font-mono text-[10px] text-amber-100/80">
                          {leadPermission.detail}
                        </pre>
                      )}
                      <div className="flex flex-wrap gap-1">
                        <SmallButton
                          onClick={() => void replyLeadPermission("once")}
                          disabled={leadAnswerBusy}
                          tone="primary"
                        >
                          Allow once
                        </SmallButton>
                        <SmallButton
                          onClick={() => void replyLeadPermission("always")}
                          disabled={leadAnswerBusy}
                        >
                          Always
                        </SmallButton>
                        <SmallButton
                          onClick={() => void replyLeadPermission("reject")}
                          disabled={leadAnswerBusy}
                          tone="danger"
                        >
                          Reject
                        </SmallButton>
                      </div>
                    </div>
                  )}

                  {leadQuestion && (
                    <div className="shrink-0 overflow-hidden border-t border-neutral-800">
                      <QuestionPanel
                        key={leadQuestion.requestID}
                        question={{
                          requestID: leadQuestion.requestID,
                          sessionID: leadQuestion.sessionID,
                          questions: leadQuestion.questions,
                        }}
                        onAnswer={(answers) => void replyLeadQuestion(answers)}
                      />
                    </div>
                  )}

                  <div className="shrink-0 border-t border-neutral-800 p-2">
                    <div className="flex items-end gap-1.5">
                      <textarea
                        value={leadDraft}
                        onChange={(e) => setLeadDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            void sendLead();
                          }
                        }}
                        rows={2}
                        disabled={!canMessageLead}
                        placeholder={
                          leadActive
                            ? detail.leadThreadId
                              ? "Message the lead… (Enter to send, Shift+Enter newline)"
                              : "Start the orchestration first"
                            : `Orchestration is ${detail.status}`
                        }
                        className="min-h-[42px] flex-1 resize-y rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-1.5 text-xs text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-700 disabled:opacity-50"
                      />
                      <button
                        type="button"
                        onClick={() => void sendLead()}
                        disabled={!canMessageLead || !leadDraft.trim()}
                        title="Send to lead"
                        aria-label="Send message to lead"
                        className="inline-flex h-[34px] w-[34px] shrink-0 cursor-pointer items-center justify-center rounded-lg bg-neutral-100 text-neutral-950 transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {leadSending ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Send size={13} />
                        )}
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
                  {feedbackItems.length === 0 ? (
                    <div className="flex h-full items-center justify-center px-4 text-center text-xs text-neutral-600">
                      Feedback and lifecycle events from workers will appear here.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {[...feedbackItems].reverse().map((item: FeedbackItem) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            if (!item.workerId) return;
                            document
                              .getElementById(
                                `orchestrator-worker-${item.workerId}`,
                              )
                              ?.scrollIntoView({
                                behavior: "smooth",
                                block: "nearest",
                              });
                          }}
                          className={`block w-full rounded-lg border px-2.5 py-2 text-left transition-colors ${item.workerId ? "cursor-pointer hover:border-neutral-600" : "cursor-default"} ${feedbackToneClass(item.tone)}`}
                        >
                          <div className="flex items-start gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] font-medium text-neutral-100">
                                  {item.title}
                                </span>
                                <span className="text-[9px] text-neutral-600">
                                  {formatClock(item.at)}
                                </span>
                              </div>
                              {item.body && (
                                <div className="mt-1 select-text whitespace-pre-wrap break-words text-[11px] leading-relaxed text-neutral-300">
                                  {item.body}
                                </div>
                              )}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Right: worker cards */}
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 items-center justify-between border-b border-neutral-800 px-3 py-1.5">
                <span className="text-[11px] font-medium text-neutral-300">
                  Workers
                </span>
                <span className="text-[10px] text-neutral-500">
                  {counts.total} total
                </span>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-2">
                {detail.workers.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-neutral-600">
                    <GitFork size={22} strokeWidth={1.3} />
                    <p className="text-xs">
                      The lead has not spawned any workers yet.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {detail.workers.map((worker) => (
                      <WorkerCard
                        key={worker.id}
                        orchestrationId={detail.id}
                        projectId={projectId ?? detail.projectId}
                        worker={worker}
                        now={now}
                        entries={workerEntries[worker.id] ?? []}
                        pendingPermissions={pending.permissions.filter(
                          (p) => p.workerId === worker.id,
                        )}
                        pendingQuestions={pending.questions.filter(
                          (p) => p.workerId === worker.id,
                        )}
                        onOpenTask={onOpenTask}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Landing: create form + orchestration list */}
      {!detail && !(selectedId && detailLoading) && (
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          <div className="mx-auto flex max-w-2xl flex-col gap-4">
            {/* Start form */}
            <section className="space-y-2 rounded-xl border border-neutral-800 bg-neutral-900/50 p-3">
              <div className="flex items-center gap-2">
                <Plus size={13} className="text-neutral-400" />
                <h2 className="text-xs font-medium text-neutral-100">
                  New orchestration
                </h2>
                {MCP_HARNESSES.length === 0 && (
                  <span className="ml-auto rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[9px] text-amber-300">
                    No MCP-capable harness
                  </span>
                )}
              </div>

              <textarea
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="Goal — what should the lead orchestrate?"
                rows={3}
                disabled={creating}
                className="w-full resize-y rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-2 text-xs text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-700 disabled:opacity-50"
              />

              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Title (optional, defaults to goal excerpt)"
                disabled={creating}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-1.5 text-xs text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-700 disabled:opacity-50"
              />

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="block text-[10px] uppercase tracking-wider text-neutral-500">
                    Lead harness
                  </span>
                  <select
                    value={harnessId}
                    onChange={(e) => chooseHarness(e.target.value as HarnessId)}
                    disabled={creating || MCP_HARNESSES.length === 0}
                    className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2 py-1.5 text-xs text-neutral-100 outline-none focus:border-neutral-700 disabled:opacity-50"
                  >
                    {MCP_HARNESSES.map((id) => (
                      <option key={id} value={id}>
                        {HARNESS_LABELS[id]}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="block text-[10px] uppercase tracking-wider text-neutral-500">
                    {modelListLoading ? "Loading lead models…" : "Lead model"}
                  </span>
                  <select
                    value={modelId}
                    onChange={(e) => chooseModel(e.target.value)}
                    disabled={creating || models.length === 0}
                    className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2 py-1.5 text-xs text-neutral-100 outline-none focus:border-neutral-700 disabled:opacity-50"
                  >
                    {!models.some((model) => model.modelID === modelId) && (
                      <option value={modelId}>{modelId}</option>
                    )}
                    {models.map((model) => (
                      <option key={model.modelID} value={model.modelID}>
                        {model.name || model.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[10px] uppercase tracking-wider text-neutral-500">
                    Max parallel workers
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={4}
                    value={maxConcurrency}
                    onChange={(e) => setMaxConcurrency(e.target.value)}
                    disabled={creating}
                    className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2 py-1.5 text-xs text-neutral-100 outline-none focus:border-neutral-700 disabled:opacity-50"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] uppercase tracking-wider text-neutral-500">
                    Max total workers
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={32}
                    value={maxWorkers}
                    onChange={(e) => setMaxWorkers(e.target.value)}
                    disabled={creating}
                    className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2 py-1.5 text-xs text-neutral-100 outline-none focus:border-neutral-700 disabled:opacity-50"
                  />
                </label>
              </div>

              {formError && (
                <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-200">
                  {formError}
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] leading-relaxed text-neutral-500">
                  The lead uses the orchestration tools to spawn workers in task
                  worktrees and report back.
                </p>
                <button
                  type="button"
                  onClick={() => void handleCreate()}
                  disabled={creating || !projectId || MCP_HARNESSES.length === 0}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-neutral-100 px-3 py-1.5 text-xs font-medium text-neutral-950 transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {creating ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Play size={11} />
                  )}
                  Start orchestration
                </button>
              </div>
            </section>

            {/* List */}
            <section className="space-y-2">
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-medium text-neutral-100">
                  Orchestrations
                </h2>
                {items.length > 0 && (
                  <span className="rounded bg-neutral-800 px-1.5 py-0.5 text-[10px] text-neutral-400">
                    {items.length}
                  </span>
                )}
                {listLoading && (
                  <LoaderCircle
                    size={12}
                    className="animate-spin text-neutral-500"
                  />
                )}
              </div>

              {items.length === 0 ? (
                listLoading ? (
                  <div className="flex items-center justify-center py-6 text-xs text-neutral-500">
                    <LoaderCircle size={14} className="mr-2 animate-spin" />
                    Loading orchestrations…
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-neutral-800 px-4 py-8 text-center text-neutral-600">
                    <GitFork size={24} strokeWidth={1.3} />
                    <p className="text-xs">
                      No orchestrations yet. Set a goal above to get started.
                    </p>
                  </div>
                )
              ) : (
                <div className="space-y-1.5">
                  {items.map((item) => {
                    const total = item.workerCount ?? 0;
                    const countsMap = item.workerCounts ?? {};
                    const running = countsMap.running ?? 0;
                    const waiting = countsMap.waiting ?? 0;
                    const done = countsMap.done ?? 0;
                    return (
                      <div
                        key={item.id}
                        className="flex items-start gap-2 rounded-xl border border-neutral-800 bg-neutral-900/50 px-2.5 py-2 transition-colors hover:border-neutral-700 hover:bg-neutral-900"
                      >
                        <button
                          type="button"
                          onClick={() => openOrchestration(item.id)}
                          className="min-w-0 flex-1 cursor-pointer text-left"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-xs font-medium text-neutral-100">
                              {item.title}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded border px-1 py-0.5 text-[9px] ${orchestrationStatusClass(item.status)}`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${statusDotClass(item.status)}`}
                              />
                              {orchestrationStatusLabel(item.status)}
                            </span>
                          </div>
                          <p
                            className="mt-0.5 line-clamp-2 text-[11px] text-neutral-500"
                            title={item.goal}
                          >
                            {item.goal}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-neutral-500">
                            <span>
                              {item.harnessId}
                              {item.modelLabel ? ` · ${item.modelLabel}` : ""}
                            </span>
                            <span>
                              {total} worker{total === 1 ? "" : "s"}
                              {total > 0
                                ? ` · ${done} done${running ? ` · ${running} running` : ""}${waiting ? ` · ${waiting} waiting` : ""}`
                                : ""}
                            </span>
                            <span>{formatWhen(item.updatedAt)}</span>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteOrchestration(item)}
                          title="Delete orchestration"
                          aria-label={`Delete ${item.title}`}
                          className="shrink-0 cursor-pointer rounded p-1 text-neutral-600 transition-colors hover:bg-rose-500/10 hover:text-rose-300"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </aside>
  );
}
