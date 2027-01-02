import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Circle,
  Cpu,
  FileText,
  GitCompare,
  Hammer,
  HelpCircle,
  ListChecks,
  Loader2,
  MessageSquarePlus,
  Minimize2,
  Pencil,
  Plus,
  Shield,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { api, API_BASE } from "@/lib/api";
import { threadsApi } from "@/lib/threads";
import { resolveStoredCliModel, useHarnessModels } from "@/hooks/useHarnessModels";
import { clip, notify } from "@/lib/notify";
import {
  HARNESS_CAPABILITIES,
  HARNESS_LABELS,
  HARNESS_PROTOCOLS,
  HARNESS_STATIC_MODELS,
  type AgentThread,
  type HarnessEvent,
  type HarnessId,
  type HarnessMessagePart,
} from "@infinite/shared";
import { useProjectStore } from "@/stores/useProjectStore";
import { useSettingsStore } from "@/stores/useSettingsStore";
import ModelPicker from "@/components/ModelPicker";
import SessionPicker, { type PickableSession } from "@/components/SessionPicker";
import VoiceInlineButton from "@/components/VoiceInlineButton";
import {
  ActivityGroup,
  CompactionMarker,
  MessageRow,
  PatchView,
  QuestionPanel,
  SessionDiff,
  formatDuration,
  formatTokens,
  relTime,
  trimToProject,
  type OcQuestion,
  type OcQuestionInfo,
  type OcQuestionOption,
} from "@/components/chat/parts";
import {
  appendDeltaIn,
  buildMentionParts,
  collectSessionDiffs,
  contextUsed,
  extractLastTodos,
  historyStep,
  isSummarizing,
  lastTurnDuration,
  mergeToolResultIn,
  ocErrorMessage,
  turnStart,
  upsertInfoIn,
  upsertPartIn,
  type OcMessageEntry,
  type OcPart,
} from "./opencode-parts";
import {
  buildModelCatalog,
  shouldLoadOpenCodeCatalog,
  type OcModel,
  type ProviderCatalog,
} from "./opencode-models";
import {
  markModelUsed,
  getSelectedModel as getSavedModel,
  getHarnessModel,
  setSelectedModel as persistModel,
  setHarnessModel,
  getCachedCatalog,
  setCachedCatalog,
  getCachedCommands,
  setCachedCommands,
} from "@/lib/modelPrefs";
import { pickSessionToRestore } from "./session-restore";
import type { Project } from "@/types";

// Backend contract: /api/harness/opencode/:scopeId/{start,stop,status} + proxy
// to the opencode HTTP server. ponytail: proxy may 404/409 while the backend
// agent wires it up — every call treats those as "not running", never a hard
// error.

interface OcSession {
  id: string;
  title?: string;
  cost?: number;
  time?: { created?: number; updated?: number };
  model?: { id?: string; providerID?: string; variant?: string };
}

interface OcCommand {
  name: string;
  description?: string;
  source?: string;
  hints?: string[];
}

const MODEL_HINT: OcCommand = {
  name: "model",
  description: "Switch model: /model <provider/model>",
};

const MODES = [
  { id: "plan" as const, icon: ListChecks, label: "Plan" },
  { id: "build" as const, icon: Hammer, label: "Build" },
];

interface OcPermission {
  requestID: string;
  sessionID: string;
  label: string;
  detail: string;
}

type PermissionReply = "once" | "always" | "reject";

function toQuestion(p:
  | { id?: string; sessionID?: string; questions?: unknown }
  | undefined,
): OcQuestion | null {
  if (!p?.id) return null;
  const raw = Array.isArray(p.questions) ? (p.questions as OcQuestionInfo[]) : [];
  return {
    requestID: String(p.id),
    sessionID: String(p.sessionID ?? ""),
    questions: raw.map((q) => ({
      question: String(q?.question ?? ""),
      header: q?.header ? String(q.header) : undefined,
      options: Array.isArray(q?.options)
        ? q.options.map((o: OcQuestionOption) => ({
            label: String(o?.label ?? ""),
            description: o?.description ? String(o.description) : undefined,
          }))
        : [],
      multiple: Boolean(q?.multiple),
      custom: q?.custom === undefined ? true : Boolean(q.custom),
    })),
  };
}

async function ocReq<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...init?.headers },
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
  return res.json() as Promise<T>;
}

function parseSessionModel(raw: unknown): OcSession["model"] | undefined {
  if (typeof raw !== "string" || raw.length === 0) return undefined;
  try {
    const m = JSON.parse(raw) as { id?: string; providerID?: string; variant?: string };
    if (!m || typeof m !== "object") return undefined;
    return { id: m.id, providerID: m.providerID, variant: m.variant };
  } catch {
    return undefined;
  }
}

interface OcTodo {
  content: string;
  status?: string;
  priority?: string;
}

interface DraftFile {
  id: string;
  name: string;
  mime: string;
  dataUrl: string;
}

const MAX_FILES = 4;
const MAX_FILE_BYTES = 4 * 1024 * 1024;

function readFileAsDataUrl(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(fr.error ?? new Error("read failed"));
    fr.readAsDataURL(f);
  });
}

function harnessEntry(ev: HarnessEvent, seq: number): OcMessageEntry | null {
  const id = `harness-${seq}-${Date.now()}`;
  const created = Date.now();
  if (ev.type === "message") {
    return {
      info: { id, role: ev.role, time: { created } },
      parts: ev.parts.map((p, i) =>
        p.kind === "text"
          ? { id: `${id}-p${i}`, type: "text", text: p.text }
          : {
              id: `${id}-p${i}`,
              type: "tool",
              tool: p.name,
              toolUseId: p.id,
              state: {
                status: p.isError ? "error" : "completed",
                input: p.input,
                output:
                  typeof p.output === "string"
                    ? p.output
                    : p.output === undefined
                      ? undefined
                      : JSON.stringify(p.output),
              },
            },
      ),
    };
  }
  if (ev.type === "error") {
    return {
      info: {
        id,
        role: "assistant",
        time: { created },
        error: { name: "Error", data: { message: ev.message } },
      },
      parts: [],
    };
  }
  return null;
}

function applyHarnessEvent(
  prev: OcMessageEntry[],
  ev: HarnessEvent,
  seq: number,
): OcMessageEntry[] {
  if (ev.type !== "message") {
    const entry = harnessEntry(ev, seq);
    return entry ? [...prev, entry] : prev;
  }
  let next = prev;
  const parts: HarnessMessagePart[] = [];
  for (const p of ev.parts) {
    if (p.kind === "tool" && p.name === "tool_result" && p.id) {
      const output =
        typeof p.output === "string"
          ? p.output
          : p.output === undefined
            ? undefined
            : JSON.stringify(p.output);
      const merged = mergeToolResultIn(next, p.id, output, p.isError);
      if (merged) {
        next = merged;
        continue;
      }
    }
    parts.push(p);
  }
  if (parts.length === 0) return next;
  const entry = harnessEntry({ ...ev, parts }, seq);
  return entry ? [...next, entry] : next;
}

export default function AgentChat({
  fixedProjectId,
  autoStart,
  harness: controlledHarness,
  onSelectHarness,
}: {
  windowId?: string;
  fixedProjectId?: string;
  autoStart?: boolean;
  onClose?: () => void;
  harness?: HarnessId;
  onSelectHarness?: (harness: HarnessId) => void;
}) {
  const [localHarness, setLocalHarness] = useState<HarnessId>("opencode");
  const harness = controlledHarness ?? localHarness;
  const selectHarness = onSelectHarness ?? setLocalHarness;
  const activeProjectId = useProjectStore((s) => s.activeProjectId);
  const activeTask = useProjectStore((s) =>
    s.tasks.find((t) => t.id === s.activeTaskId) ?? null,
  );
  const isProxy = HARNESS_PROTOCOLS[harness] === "proxy";
  const caps = HARNESS_CAPABILITIES[harness];
  const showAttach = caps.attachments;
  const showPlanToggle = caps.planMode;
  const showCompact = caps.compact;

  const [projects, setProjects] = useState<Project[]>([]);
  // Scope: project root or the active task's worktree. Every agent API call is
  // keyed by this id, so a task gets its own sessions, serve, and history.
  const [scopeId, setScopeId] = useState<string | null>(null);
  const fixedScopeId = activeTask?.id ?? fixedProjectId ?? null;
  const projectId = fixedScopeId ?? scopeId;
  const [running, setRunning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [sessions, setSessions] = useState<OcSession[]>([]);
  const [sessionBusy, setSessionBusy] = useState<Record<string, boolean>>({});
  const [compacting, setCompacting] = useState<Record<string, boolean>>({});
  const [attention, setAttention] = useState<Record<string, "question" | "permission">>({});
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<OcMessageEntry[]>([]);
  const [pending, setPending] = useState<OcMessageEntry | null>(null);
  const [sendingFor, setSendingFor] = useState<string | null>(null);
  const [aborting, setAborting] = useState(false);
  const [mode, setMode] = useState<"plan" | "build">("build");
  const [permissionQueue, setPermissionQueue] = useState<OcPermission[]>([]);
  const permission = permissionQueue[0] ?? null;
  const pushPermission = (p: OcPermission) => {
    setPermissionQueue((prev) => {
      const i = prev.findIndex((x) => x.requestID === p.requestID);
      if (i === -1) return [...prev, p];
      return prev.map((x, j) => (j === i ? p : x));
    });
  };
  const closeHarnessEvents = () => {
    harnessEventsRef.current?.close();
    harnessEventsRef.current = null;
  };
  const subscribeThreadEvents = (threadId: string) => {
    closeHarnessEvents();
    const es = new EventSource(threadsApi.eventsUrl(threadId));
    harnessEventsRef.current = es;
    harnessSeqRef.current = 0;
    setHarnessBusy(true);
    es.onmessage = (ev) => {
      const data = ev.data;
      if (data === "[DONE]") {
        es.close();
        if (harnessEventsRef.current === es) harnessEventsRef.current = null;
        if (activeThreadIdRef.current === threadId) setHarnessBusy(false);
        const pid = projectIdRef.current;
        if (pid) {
          void fetchThreads(pid);
          if (activeThreadIdRef.current === threadId) {
            void threadsApi
              .messages(threadId)
              .then((m) => {
                if (activeThreadIdRef.current === threadId) setMessages(m);
              })
              .catch(() => {});
          }
        }
        return;
      }
      let event: HarnessEvent;
      try {
        event = JSON.parse(data) as HarnessEvent;
      } catch {
        return;
      }
      if (activeThreadIdRef.current !== threadId) return;
      if (event.type === "permission") {
        pushPermission({
          requestID: event.requestID,
          sessionID: event.sessionId,
          label: event.label,
          detail: event.detail ?? "",
        });
        return;
      }
      if (event.type === "question") {
        harnessQuestionRef.current = event.question;
        setQuestion(event.question);
        return;
      }
      const seq = harnessSeqRef.current++;
      setMessages((prev) => applyHarnessEvent(prev, event, seq));
    };
    es.onerror = () => {
      es.close();
      if (harnessEventsRef.current === es) harnessEventsRef.current = null;
      if (activeThreadIdRef.current === threadId) setHarnessBusy(false);
    };
  };
  const [question, setQuestion] = useState<OcQuestion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [commands, setCommands] = useState<OcCommand[]>(() => getCachedCommands());
  const [models, setModels] = useState<OcModel[]>([]);
  const [selectedModel, setSelectedModel] = useState<OcModel | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<string | undefined>();
  const activeVariant =
    selectedVariant && selectedModel?.variants?.includes(selectedVariant)
      ? selectedVariant
      : undefined;
  const [showPicker, setShowPicker] = useState(false);
  const [catalogRefresh, setCatalogRefresh] = useState(0);
  const [showSessionPicker, setShowSessionPicker] = useState(false);
  const [sessionQuery, setSessionQuery] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [cmdIdx, setCmdIdx] = useState(0);
  const [voicePreview, setVoicePreview] = useState({ committed: "", tentative: "" });
  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceFinishSignal, setVoiceFinishSignal] = useState(0);
  const pendingVoiceSubmitRef = useRef(false);
  const [files, setFiles] = useState<DraftFile[]>([]);
  const [todos, setTodos] = useState<OcTodo[]>([]);
  const [fileHits, setFileHits] = useState<string[]>([]);
  const [mentions, setMentions] = useState<string[]>([]);
  const [fileIdx, setFileIdx] = useState(0);
  const [mentionDismissed, setMentionDismissed] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [checkpoints, setCheckpoints] = useState<
    Array<{ id: string; commit: string; label: string; createdAt: string }>
  >([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [creatingSession, setCreatingSession] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const [harnessBusy, setHarnessBusy] = useState(false);
  const [threads, setThreads] = useState<AgentThread[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(false);
  const [threadScopeLoaded, setThreadScopeLoaded] = useState<string | null>(null);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  // Harness/model picked in the picker is a composer draft: it does not switch
  // the live harness until the next message is sent (t3code control-plane flow).
  const [draftHarness, setDraftHarness] = useState<HarnessId>(harness);
  const [draftModel, setDraftModel] = useState<OcModel | null>(null);
  const draftPending = draftHarness !== harness;

  const harnessAbortRef = useRef<AbortController | null>(null);
  const harnessEventsRef = useRef<EventSource | null>(null);
  const activeThreadIdRef = useRef<string | null>(null);
  const openingThreadRef = useRef(false);
  const autoSelectedRef = useRef(false);
  const threadListRequestRef = useRef(0);
  const pendingSendRef = useRef<{ text: string } | null>(null);
  const switchingHarnessRef = useRef(false);
  const pendingBaseRef = useRef<Set<string>>(new Set());
  const sendRef = useRef<((text?: string) => void) | null>(null);
  const activeBusyRef = useRef(false);
  const harnessBusyRef = useRef(false);
  const draftModelRef = useRef<OcModel | null>(null);
  draftModelRef.current = draftModel;
  const harnessSeqRef = useRef(0);
  const harnessQuestionRef = useRef<OcQuestion | null>(null);
  const harnessPermissionRef = useRef<OcPermission | null>(null);
  const catalogHarness = showPicker ? draftHarness : harness;
  const cliCatalog = useHarnessModels(projectId, catalogHarness, catalogRefresh);
  const catalogModels = isProxy ? models
    : catalogHarness === harness ? cliCatalog.models : HARNESS_STATIC_MODELS[harness];

  const controllersRef = useRef<Set<AbortController>>(new Set());
  const falseStreakRef = useRef(0);
  const projectIdRef = useRef<string | null>(null);
  projectIdRef.current = projectId;
  const projectsRef = useRef<Project[]>([]);
  projectsRef.current = projects;
  // Read at fire time: the SSE/poll closures capture the first render's state.
  const activeTaskRef = useRef(activeTask);
  activeTaskRef.current = activeTask;
  const notifyOc = (action: string, body: string, tag: string) => {
    const task = activeTaskRef.current;
    const name =
      task?.name ?? projectsRef.current.find((p) => p.id === projectIdRef.current)?.name;
    notify(`${name ?? "Project"} — OpenCode ${action}`, body, tag);
  };
  const activeSessionIdRef = useRef<string | null>(null);
  const sendingForRef = useRef<string | null>(null);
  sendingForRef.current = sendingFor;
  const answeredQuestionsRef = useRef<Set<string>>(new Set());
  const questionRef = useRef<OcQuestion | null>(null);
  questionRef.current = question;
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repairRef = useRef(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const newThreadRef = useRef<() => Promise<void>>(async () => {});
  const fileInputRef = useRef<HTMLInputElement>(null);
  const historyRef = useRef<Record<string, { items: string[]; cursor: number; draft: string }>>({});

  activeSessionIdRef.current = activeSessionId;
  activeThreadIdRef.current = activeThreadId;

  const sending = sendingFor !== null && sendingFor === activeSessionId;

  // Server-truth busy, keyed per session. The old messages-derived busy (last
  // assistant without time.completed) stuck forever on aborted turns, and a
  // global sending flag leaked across session switches.
  const activeBusy = isProxy
    ? sending || pending !== null || (activeSessionId !== null && !!sessionBusy[activeSessionId])
    : harnessBusy;
  activeBusyRef.current = activeBusy;
  harnessBusyRef.current = harnessBusy;
  const threadReady = isProxy ? !!activeSessionId || pending !== null : true;
  const shownMessages = pending ? [...messages, pending] : messages;

  const turnActivity = useMemo(() => {
    const map = new Map<string, OcPart[]>();
    let lastAssistant: OcMessageEntry | null = null;
    let parts: OcPart[] = [];
    const flush = () => {
      if (lastAssistant && parts.length > 0) map.set(lastAssistant.info.id, parts);
      lastAssistant = null;
      parts = [];
    };
    for (const m of shownMessages) {
      if (m.info.role === "user") {
        flush();
        continue;
      }
      lastAssistant = m;
      for (const p of m.parts) {
        if (p.type === "reasoning" || p.type === "tool") parts.push(p);
      }
    }
    flush();
    return map;
  }, [shownMessages]);

  const turnStartMs = useMemo(
    () => (activeBusy ? turnStart(shownMessages) : undefined),
    [activeBusy, shownMessages],
  );
  const lastDuration = useMemo(
    () => (activeBusy ? undefined : lastTurnDuration(shownMessages)),
    [activeBusy, shownMessages],
  );

  const ctxUsage = useMemo(() => {
    const used = contextUsed(messages);
    if (!used) return null;
    const known = models.find(
      (m) => m.providerID === used.providerID && m.modelID === used.modelID,
    );
    const limit = (known ?? selectedModel)?.context;
    const cap = limit && limit > 0 ? limit : undefined;
    return {
      tokens: used.tokens,
      limit: cap,
      pct: cap ? Math.min(100, Math.round((used.tokens / cap) * 100)) : null,
    };
  }, [messages, models, selectedModel]);

  const activeCompacting =
    (activeSessionId !== null && !!compacting[activeSessionId]) || isSummarizing(messages);
  const ctxBarClass =
    ctxUsage?.pct == null
      ? ""
      : ctxUsage.pct >= 85
        ? "bg-rose-400"
        : ctxUsage.pct >= 60
          ? "bg-amber-400"
          : "bg-emerald-400";
  useEffect(() => {
    if (!activeBusy) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeBusy]);

  const track = useCallback((ctrl: AbortController) => {
    controllersRef.current.add(ctrl);
    return ctrl;
  }, []);

  // Surface a backend/down-proxy failure once instead of silently rendering an
  // empty session list. AbortError is expected (cancelled on project switch).
  const reportFetchError = useCallback((err: unknown) => {
    if ((err as { name?: string })?.name === "AbortError") return;
    setError(err instanceof Error ? err.message : "Failed to load from opencode");
  }, []);

  const startServer = useCallback(async () => {
    const pid = projectIdRef.current;
    setStarting(true);
    setError(null);
    try {
      await ocReq(`/api/harness/opencode/${encodeURIComponent(pid ?? "")}/start`, {
        method: "POST",
      });
      if (projectIdRef.current === pid) setRunning(true);
      return true;
    } catch (err) {
      const e = err as Error & { status?: number };
      if (e.status === 409) {
        if (projectIdRef.current === pid) setRunning(true);
        return true;
      }
      if (projectIdRef.current === pid) setError(e.message || "Failed to start");
      return false;
    } finally {
      setStarting(false);
    }
  }, []);

  // A proxied call answers 409 (native) or 502 (host daemon, before its port
  // is reaped) once the idle reaper has stopped the serve, but the UI can still
  // think it is running for a few seconds; start it and retry once so a message
  // after idle-release lands on the first try.
  const withRestart = async <T,>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (err) {
      const status = (err as { status?: number } | null)?.status;
      if ((status === 409 || status === 502) && (await startServer())) return await run();
      throw err;
    }
  };

  const fetchSessions = useCallback(
    async (pid: string): Promise<OcSession[]> => {
      setSessionsLoading(true);
      const ctrl = track(new AbortController());
      try {
        const data = await ocReq<OcSession[]>(
          `/api/harness/opencode/${encodeURIComponent(pid)}/proxy/session`,
          { signal: ctrl.signal },
        );
        if (projectIdRef.current !== pid) return data;
        setSessions(data);
        return data;
      } catch (err) {
        reportFetchError(err);
        return [];
      } finally {
        controllersRef.current.delete(ctrl);
        if (projectIdRef.current === pid) setSessionsLoading(false);
      }
    },
    [track, reportFetchError],
  );

  const fetchHistorySessions = useCallback(
    async (pid: string): Promise<OcSession[]> => {
      setSessionsLoading(true);
      const ctrl = track(new AbortController());
      try {
        const data = await ocReq<{
          sessions: Array<{
            id: string;
            title: string | null;
            created: number | null;
            updated: number | null;
            model: string | null;
          }>;
        }>(`/api/harness/opencode/${encodeURIComponent(pid)}/history/sessions`, { signal: ctrl.signal });
        const mapped: OcSession[] = (data.sessions ?? []).map((s) => ({
          id: s.id,
          title: s.title ?? undefined,
          time: { created: s.created ?? undefined, updated: s.updated ?? undefined },
          model: parseSessionModel(s.model),
        }));
        if (projectIdRef.current !== pid) return mapped;
        setSessions(mapped);
        return mapped;
      } catch (err) {
        reportFetchError(err);
        return [];
      } finally {
        controllersRef.current.delete(ctrl);
        if (projectIdRef.current === pid) setSessionsLoading(false);
      }
    },
    [track, reportFetchError],
  );

  const fetchThreads = useCallback(async (pid: string) => {
    if (projectIdRef.current !== pid) return;
    const request = ++threadListRequestRef.current;
    const current = () => projectIdRef.current === pid && threadListRequestRef.current === request;
    setThreadsLoading(true);
    try {
      const list = await threadsApi.list(pid);
      if (current()) setThreads(list);
    } catch (err) {
      if (current()) reportFetchError(err);
    } finally {
      if (current()) {
        setThreadScopeLoaded(pid);
        setThreadsLoading(false);
      }
    }
  }, [reportFetchError]);

  useEffect(() => {
    setThreads([]);
    setThreadScopeLoaded(null);
    if (projectId) void fetchThreads(projectId);
  }, [projectId, fetchThreads]);

  // /session/status returns { [sessionID]: { type: "busy" | "retry" | ... } };
  // absent or "idle" means the session is not running.
  const fetchStatus = useCallback(
    async (pid: string) => {
      const ctrl = track(new AbortController());
      try {
        const data = await ocReq<Record<string, { type?: string }>>(
          `/api/harness/opencode/${encodeURIComponent(pid)}/proxy/session/status`,
          { signal: ctrl.signal },
        );
        if (projectIdRef.current !== pid) return;
        const busy: Record<string, boolean> = {};
        for (const [sid, st] of Object.entries(data ?? {})) {
          if (st?.type && st.type !== "idle") busy[sid] = true;
        }
        setSessionBusy(busy);
      } catch {
        // ignore — SSE reconciles
      } finally {
        controllersRef.current.delete(ctrl);
      }
    },
    [track, reportFetchError],
  );

  const markBusy = useCallback((sid: string, busy: boolean) => {
    setSessionBusy((prev) => {
      if (!!prev[sid] === busy) return prev;
      const next = { ...prev };
      if (busy) next[sid] = true;
      else delete next[sid];
      return next;
    });
  }, []);

  const markCompacting = useCallback((sid: string, on: boolean) => {
    setCompacting((prev) => {
      if (!!prev[sid] === on) return prev;
      const next = { ...prev };
      if (on) next[sid] = true;
      else delete next[sid];
      return next;
    });
  }, []);

  const setAttentionFor = useCallback(
    (sid: string, kind: "question" | "permission" | null) => {
      if (!sid) return;
      setAttention((prev) => {
        if (kind === null) {
          if (!(sid in prev)) return prev;
          const next = { ...prev };
          delete next[sid];
          return next;
        }
        if (prev[sid] === kind) return prev;
        return { ...prev, [sid]: kind };
      });
    },
    [],
  );

  const noteEcho = useCallback((data: OcMessageEntry[]) => {
    if (
      data.some(
        (m) =>
          m.info.role === "user" &&
          !m.info.id.startsWith("optimistic-") &&
          !pendingBaseRef.current.has(m.info.id),
      )
    )
      setPending(null);
  }, []);

  const fetchMessages = useCallback(
    async (pid: string, sid: string): Promise<OcMessageEntry[]> => {
      const ctrl = track(new AbortController());
      try {
        const data = await ocReq<OcMessageEntry[]>(
          `/api/harness/opencode/${encodeURIComponent(pid)}/proxy/session/${encodeURIComponent(sid)}/message`,
          { signal: ctrl.signal },
        );
        if (projectIdRef.current !== pid || activeSessionIdRef.current !== sid) return data;
        noteEcho(data);
        setMessages(data);
        return data;
      } catch (err) {
        try {
          const threadId = activeSessionIdRef.current === sid ? activeThreadIdRef.current : null;
          const data = threadId
            ? await threadsApi.messages(threadId)
            : await ocReq<OcMessageEntry[]>(
                `/api/harness/opencode/${encodeURIComponent(pid)}/history/sessions/${encodeURIComponent(sid)}`,
              );
          if (projectIdRef.current === pid && activeSessionIdRef.current === sid) {
            noteEcho(data);
            setMessages(data);
          }
          return data;
        } catch {
          reportFetchError(err);
          return [];
        }
      } finally {
        controllersRef.current.delete(ctrl);
      }
    },
    [track, reportFetchError, noteEcho],
  );

  // Project list + default selection (active project from the store).
  useEffect(() => {
    let cancelled = false;
    api
      .get<Project[]>("/api/projects")
      .then((data) => {
        if (cancelled) return;
        setProjects(data);
        const active = useProjectStore.getState().activeProjectId;
        const initial =
          active && data.some((p) => p.id === active) ? active : data[0]?.id ?? null;
        setScopeId((prev) => prev ?? initial);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // A transient /status failure must not flip a live server to "stopped".
  useEffect(() => {
    if (!projectId || !isProxy) return;
    falseStreakRef.current = 0;
    setRunning(false);
    setStarting(false);
    setStatusLoading(true);
    setLoadingHistory(false);
    setSendingFor(null);
    setPending(null);
    setSessionBusy({});
    setAttention({});
    setError(null);
    setNotice(null);
    setTodos([]);
    if (!pendingSendRef.current) {
      setFiles([]);
      setMentions([]);
    }
    setShowDiff(false);
    let stopped = false;
    const poll = async () => {
      const ctrl = track(new AbortController());
      try {
        const st = await ocReq<{ running: boolean; port?: number }>(
          `/api/harness/opencode/${encodeURIComponent(projectId)}/status`,
          { signal: ctrl.signal },
        );
        if (!stopped && typeof st?.running === "boolean") {
          if (st.running) {
            falseStreakRef.current = 0;
            setRunning(true);
          } else if (++falseStreakRef.current >= 3) {
            setRunning(false);
          }
        }
      } catch {
        // keep last known state
      } finally {
        controllersRef.current.delete(ctrl);
        if (!stopped && projectIdRef.current === projectId) setStatusLoading(false);
      }
    };
    void poll();
    const t = setInterval(() => void poll(), 4000);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [projectId, track, isProxy]);

  const sessionDiffs = useMemo(() => collectSessionDiffs(messages), [messages]);

  useEffect(() => {
    if (!showDiff || !activeThreadId || isProxy) {
      setCheckpoints([]);
      return;
    }
    let live = true;
    void threadsApi
      .checkpoints(activeThreadId)
      .then((list) => {
        if (live) setCheckpoints(list);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [showDiff, activeThreadId, isProxy, harnessBusy]);

  const restoreCheckpoint = async (cp: { id: string; label: string }) => {
    if (!activeThreadId) return;
    setError(null);
    try {
      await threadsApi.restoreCheckpoint(activeThreadId, cp.id);
      setNotice(`Workspace dipulihkan ke checkpoint "${cp.label}".`);
      const list = await threadsApi.checkpoints(activeThreadId).catch(() => []);
      setCheckpoints(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to restore checkpoint");
    }
  };

  // Load sessions whenever the server is up.
  useEffect(() => {    if (!projectId || !running || !isProxy) return;
    void fetchSessions(projectId);
    void fetchStatus(projectId);
  }, [projectId, running, fetchSessions, fetchStatus, isProxy]);

  // While stopped, list history straight from opencode's store (no serve).
  useEffect(() => {
    if (!projectId || running || !isProxy) return;
    void fetchHistorySessions(projectId);
  }, [projectId, running, fetchHistorySessions, isProxy]);

  const openModelPicker = () => {
    setCatalogRefresh((value) => value + 1);
    setShowPicker(true);
  };
  const pickerNeedsCatalog = showPicker && HARNESS_PROTOCOLS[draftHarness] === "proxy";
  const needsCatalog = shouldLoadOpenCodeCatalog(isProxy, running, showPicker, draftHarness);

  // The picker can browse OpenCode before the next message switches harnesses.
  useEffect(() => {
    if (!projectId || !needsCatalog) {
      setCommands(getCachedCommands());
      setModels(getCachedCatalog());
      setModelsLoading(false);
      setCatalogError(null);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const proxy = `/api/harness/opencode/${encodeURIComponent(projectId)}/proxy`;
    const fetchCatalog = () => ocReq<ProviderCatalog>(`${proxy}/provider`, { signal });

    setModelsLoading(true);
    setCatalogError(null);
    void (async () => {
      try {
        const catalog = await fetchCatalog().catch(async (err: unknown) => {
          const status = (err as { status?: number } | null)?.status;
          if (signal.aborted || !pickerNeedsCatalog || (status !== 409 && status !== 502)) {
            throw err;
          }
          const started = await startServer();
          if (!started || signal.aborted) throw err;
          return fetchCatalog();
        });
        if (signal.aborted) return;
        const built = buildModelCatalog(catalog);
        setModels(built);
        if (built.length > 0) setCachedCatalog(built);

        void ocReq<OcCommand[]>(`${proxy}/command`, { signal })
          .then((data) => {
            if (signal.aborted) return;
            const list = Array.isArray(data) ? data : [];
            setCommands(list);
            if (list.length > 0)
              setCachedCommands(list.map((c) => ({ name: c.name, description: c.description })));
          })
          .catch(() => {
            if (!signal.aborted) setCommands(getCachedCommands());
          });
      } catch (err) {
        if (signal.aborted) return;
        setCommands(getCachedCommands());
        setModels(getCachedCatalog());
        setCatalogError(err instanceof Error ? err.message : "Failed to load OpenCode models.");
      } finally {
        if (!signal.aborted) setModelsLoading(false);
      }
    })();
    return () => controller.abort();
  }, [projectId, needsCatalog, pickerNeedsCatalog, startServer]);

  useEffect(() => {
    harnessAbortRef.current?.abort();
    harnessAbortRef.current = null;
    setHarnessBusy(false);
    if (openingThreadRef.current) {
      openingThreadRef.current = false;
      setDraftHarness(harness);
      setDraftModel(null);
      return;
    }
    closeHarnessEvents();
    setError(null);
    setNotice(null);
    setPermissionQueue([]);
    setQuestion(null);
    setShowDiff(false);
    const continuing = !!pendingSendRef.current;
    if (isProxy) {
      if (!continuing) {
        activeThreadIdRef.current = null;
        setActiveThreadId(null);
      }
      setTodos([]);
      const draft = draftModelRef.current;
      setSelectedModel(draft && HARNESS_PROTOCOLS[draft.harnessId] === "proxy" ? draft : null);
      setSelectedVariant(undefined);
      if (projectIdRef.current && activeSessionIdRef.current) {
        void fetchMessages(projectIdRef.current, activeSessionIdRef.current);
      }
      setDraftHarness(harness);
      setDraftModel(null);
      return;
    }
    const list = HARNESS_STATIC_MODELS[harness];
    const saved = getHarnessModel(harness);
    const draft = draftModelRef.current;
    setSelectedModel(
      (draft && draft.harnessId === harness ? draft : null) ||
        resolveStoredCliModel(harness, saved?.label, list) ||
        list.find((m) => m.isDefault) ||
        list[0] ||
        null,
    );
    setSelectedVariant(undefined);
    setDraftHarness(harness);
    setDraftModel(null);
    if (!continuing) {
      activeThreadIdRef.current = null;
      setActiveThreadId(null);
      setMessages([]);
    }
    activeSessionIdRef.current = null;
    setActiveSessionId(null);
    setTodos([]);
  }, [harness, isProxy, fetchMessages]);

  useEffect(() => {
    if (!pendingSendRef.current || harness !== draftHarness) return;
    if (selectedModel && selectedModel.harnessId !== harness) return;
    const id = setTimeout(() => {
      const pending = pendingSendRef.current;
      pendingSendRef.current = null;
      if (pending) sendRef.current?.(pending.text);
    }, 0);
    return () => clearTimeout(id);
  }, [harness, draftHarness, selectedModel]);

  // Pre-select the user's last model for this project, falling back to
  // opencode's configured default so the chip is never blank on a new session
  // (POST /session returns model: null until first prompt).
  useEffect(() => {
    if (!isProxy || selectedModel || models.length === 0 || !projectId) return;
    const saved = getSavedModel(projectId);
    const savedModel = saved ? models.find((m) => m.label === saved.label) : undefined;
    const def = savedModel ?? models.find((m) => m.isDefault);
    if (def) setSelectedModel(def);
    if (savedModel && saved?.variant && savedModel.variants?.includes(saved.variant)) {
      setSelectedVariant(saved.variant);
    }
  }, [isProxy, models, selectedModel, projectId]);

  useEffect(() => {
    if (!isProxy || !selectedModel || models.length === 0) return;
    const known = models.find(
      (model) =>
        model.providerID === selectedModel.providerID &&
        model.modelID === selectedModel.modelID,
    );
    if (known && known !== selectedModel) setSelectedModel(known);
  }, [isProxy, models, selectedModel]);

  useEffect(() => {
    if (isProxy || catalogHarness !== harness) return;
    setSelectedModel((current) => {
      if (current?.harnessId !== harness) return current;
      return cliCatalog.models.find((model) => model.modelID === current.modelID) ?? current;
    });
  }, [catalogHarness, cliCatalog.models, harness, isProxy]);

  // Load history whenever the active session changes.
  useEffect(() => {
    if (!projectId || !activeSessionId) return;
    const sid = activeSessionId;
    let live = true;
    setLoadingHistory(true);
    void fetchMessages(projectId, sid).finally(() => {
      if (live && activeSessionIdRef.current === sid) setLoadingHistory(false);
    });
    return () => {
      live = false;
    };
  }, [projectId, running, activeSessionId, fetchMessages]);

  // Rebuild the plan checklist from history (last todowrite tool part) so the
  // view survives reloads/session switches, where no todo.updated SSE fired.
  useEffect(() => {
    const t = extractLastTodos(messages);
    if (t) setTodos(t as OcTodo[]);
  }, [messages]);

  // @-mention picker: fuzzy file search against the opencode workspace,
  // debounced so each keystroke isn't a round-trip.
  const atQuery = /(?:^|\s)@([\w./@+-]*)$/.exec(input)?.[1];
  useEffect(() => {
    if (!projectId || !running || atQuery === undefined || !isProxy) {
      setFileHits([]);
      return;
    }
    const ctrl = track(new AbortController());
    const t = setTimeout(() => {
      ocReq<string[]>(
        `/api/harness/opencode/${encodeURIComponent(projectId)}/proxy/find/file?query=${encodeURIComponent(atQuery)}&type=file&limit=80`,
        { signal: ctrl.signal },
      )
        .then((d) => setFileHits(Array.isArray(d) ? d.slice(0, 30) : []))
        .catch(() => setFileHits([]))
        .finally(() => controllersRef.current.delete(ctrl));
    }, 150);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [atQuery, projectId, running, track, isProxy]);

  // Fixed-project mode (focus mode): the panel follows the active project,
  // no selector, and starts opencode serve by itself.
  const lastFixedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!fixedScopeId || lastFixedRef.current === fixedScopeId) return;
    lastFixedRef.current = fixedScopeId;
    harnessAbortRef.current?.abort();
    harnessAbortRef.current = null;
    closeHarnessEvents();
    activeThreadIdRef.current = null;
    setActiveSessionId(null);
    activeSessionIdRef.current = null;
    setActiveThreadId(null);
    autoSelectedRef.current = false;
    setMessages([]);
    setSessions([]);
    setSessionBusy({});
    setPermissionQueue([]);
    setQuestion(null);
  }, [fixedScopeId]);

  // Cross-panel prompt injection (Problems panel diagnostic context, the Checks
  // panel's "Fix errors" button, editor selection or a content-search match).
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ text?: string; scopeId?: string; send?: boolean }>).detail;
      const text = detail?.text;
      if (!text) return;
      if (detail?.scopeId && detail.scopeId !== fixedScopeId) return;
      setInput(text);
      setDismissed(false);
      requestAnimationFrame(() => {
        const ta = taRef.current;
        if (!ta) return;
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
      });
      if (detail?.send && !activeBusyRef.current && !harnessBusyRef.current) {
        setTimeout(() => sendRef.current?.(text), 0);
      }
    };
    window.addEventListener("infinite-agent-prompt", handler);
    return () => window.removeEventListener("infinite-agent-prompt", handler);
  }, [fixedScopeId]);

  // SSE: apply part events locally (incremental, CLI-like); debounced full
  // refetch only as fallback when an event can't be applied, plus a full
  // reconcile on session.idle. Reconnects with a fixed 3s backoff; closed on
  // unmount / project change.
  useEffect(() => {
    if (!projectId || !running || !isProxy) return;
    let es: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;

    const refetchHistory = () => {
      const sid = activeSessionIdRef.current;
      if (sid && projectId) void fetchMessages(projectId, sid);
    };

    const scheduleRefetch = (delay: number) => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(refetchHistory, delay);
    };

    const connect = () => {
      if (closed) return;
      es = new EventSource(
        `${API_BASE}/api/harness/opencode/${encodeURIComponent(projectId)}/proxy/event`,
      );
      es.onmessage = (ev) => {
        let data: { type?: string; properties?: Record<string, unknown> };
        try {
          data = JSON.parse(ev.data) as typeof data;
        } catch {
          return;
        }
        const type = data.type ?? "";
        const sid = String(data.properties?.sessionID ?? "");
        const isActive = !!sid && sid === activeSessionIdRef.current;
        if (type === "message.part.updated" && isActive) {
          const part = data.properties?.part as (OcPart & { messageID?: string }) | undefined;
          const mid = String(data.properties?.messageID ?? part?.messageID ?? "");
          if (part?.id && mid) {
            setMessages((prev) => upsertPartIn(prev, mid, part as OcPart));
          } else {
            scheduleRefetch(1000);
          }
        } else if (type === "message.part.delta" && isActive) {
          const props = data.properties as {
            messageID?: string;
            partID?: string;
            field?: string;
            delta?: string;
          };
          if (repairRef.current) {
            scheduleRefetch(1000);
          } else if (props.messageID && props.partID && typeof props.delta === "string") {
            const { messageID, partID } = props;
            const field = String(props.field ?? "text");
            const delta = props.delta;
            // ref side-effects must stay idempotent: StrictMode double-invokes updaters
            setMessages((prev) => {
              const next = appendDeltaIn(prev, messageID, partID, field, delta);
              if (next === null) {
                repairRef.current = true;
                scheduleRefetch(500);
                return prev;
              }
              return next;
            });
          } else {
            repairRef.current = true;
            scheduleRefetch(500);
          }
        } else if (type === "message.updated" && isActive) {
          const info = data.properties?.info as OcMessageEntry["info"] | undefined;
          if (info?.id) {
            if (info.role === "user" && !info.id.startsWith("optimistic-")) setPending(null);
            setMessages((prev) => upsertInfoIn(prev, info));
          }
        } else if (type === "session.status") {
          if (sid) {
            const st = data.properties?.status as { type?: string } | undefined;
            markBusy(sid, Boolean(st?.type && st.type !== "idle"));
          }
        } else if (type === "session.compacted") {
          if (sid) markCompacting(sid, false);
          if (isActive) {
            refetchHistory();
            if (projectId) void fetchSessions(projectId);
            setNotice("Konteks di-compact.");
          }
        } else if (type === "session.idle") {
          if (sid) {
            markBusy(sid, false);
            markCompacting(sid, false);
          }
          if (isActive) {
            // Server says the turn ended; a POST /message socket still pending
            // is dead — drop "sending" so the composer unlocks.
            const wasSending = sendingForRef.current === sid;
            setSendingFor((prev) => (prev === sid ? null : prev));
            repairRef.current = false;
            setPending(null);
            refetchHistory();
            if (projectId) void fetchSessions(projectId);
            if (wasSending) notifyOc("selesai", "Turn selesai, siap input lagi", "opencode-done");
            if (projectId) void fetchThreads(projectId);
          }
        } else if (type === "session.error") {
          if (sid) {
            markBusy(sid, false);
            markCompacting(sid, false);
          }
          if (isActive) {
            setSendingFor((prev) => (prev === sid ? null : prev));
            setPending(null);
            const msg = ocErrorMessage(data.properties?.error);
            if (msg) {
              setError(msg);
              notifyOc("error", msg, "opencode-error");
            }
            refetchHistory();
          }
        } else if (type === "todo.updated" && isActive) {
          const t = data.properties?.todos;
          if (Array.isArray(t)) setTodos(t as OcTodo[]);
        } else if (
          type === "permission.asked" ||
          type === "permission.v2.asked" ||
          type === "permission.updated"
        ) {
          const p = data.properties;
          if (p && p.id) {
            const patterns = [p.patterns, p.resources].flatMap((x) =>
              Array.isArray(x) ? x.map(String) : [],
            );
            const label = String(p.permission ?? p.action ?? "permission");
            pushPermission({
              requestID: String(p.id),
              sessionID: String(p.sessionID ?? ""),
              label,
              detail: patterns.join(" "),
            });
            setAttentionFor(String(p.sessionID ?? ""), "permission");
            notifyOc(
              "butuh izin",
              `${label}${patterns.length ? ` — ${clip(patterns.join(" "))}` : ""}`,
              "opencode-permission",
            );
          }
        } else if (type === "permission.replied" || type === "permission.v2.replied") {
          setPermissionQueue([]);
          setAttentionFor(String(data.properties?.sessionID ?? ""), null);
        } else if (type === "question.asked" || type === "question.v2.asked") {
          const q = toQuestion(data.properties as { id?: string; sessionID?: string; questions?: unknown });
          if (q) {
            setQuestion(q);
            setAttentionFor(q.sessionID, "question");
            const first = q.questions.map((x) => x.question).filter(Boolean).join(" | ");
            notifyOc("bertanya", first || "Menunggu jawaban", "opencode-question");
          }
        } else if (
          type === "question.replied" ||
          type === "question.rejected" ||
          type === "question.v2.replied" ||
          type === "question.v2.rejected"
        ) {
          setQuestion(null);
          setAttentionFor(String(data.properties?.sessionID ?? ""), null);
        }
      };
      es.onerror = () => {
        es?.close();
        if (closed) return;
        retryTimer = setTimeout(connect, 3000);
      };
    };

    connect();
    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      es?.close();
    };
  }, [projectId, running, fetchMessages, fetchSessions, markBusy, markCompacting, setAttentionFor, isProxy, fetchThreads]);

  // Hydrate pending questions by polling GET /question. SSE only delivers
  // questions asked while connected, so a reload, session switch, or SSE gap
  // used to leave the panel spinning forever on an already-pending question.
  // ponytail: 5s fixed poll; upgrade path is refetching on es.onopen + session
  // switch instead of a timer if the request ever gets expensive.
  useEffect(() => {
    if (!projectId || !running || !isProxy) return;
    let stopped = false;
    const tick = async () => {
      try {
        const list = await ocReq<
          { id?: string; sessionID?: string; questions?: unknown }[]
        >(`/api/harness/opencode/${encodeURIComponent(projectId)}/proxy/question`);
        if (stopped || !Array.isArray(list) || list.length === 0) return;
        const q = toQuestion(list[0]);
        if (q && !answeredQuestionsRef.current.has(q.requestID)) {
          if (!questionRef.current) {
            const first = q.questions.map((x) => x.question).filter(Boolean).join(" | ");
            notifyOc("bertanya", first || "Menunggu jawaban", "opencode-question");
          }
          setQuestion((prev) => prev ?? q);
          setAttentionFor(q.sessionID, "question");
        }
      } catch {
        // ignore — serve may be mid-restart
      }
    };
    void tick();
    const t = setInterval(() => void tick(), 5000);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [projectId, running, setAttentionFor, isProxy]);

  // Project memory panel appends markdown context into the composer.
  // Automation/plugin prompts start a fresh session when requested.
  useEffect(() => {
    const appendContext = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (typeof detail !== "string" || !detail.trim()) return;
      const context = detail.trim();
      setInput((prev) =>
        prev.trim() ? `${prev.trimEnd()}\n\n${context}` : context,
      );
      setDismissed(false);
      requestAnimationFrame(() => taRef.current?.focus());
    };
    const handleAutomationPrompt = (event: Event) => {
      const detail = (
        event as CustomEvent<{ text?: unknown; newSession?: unknown } | string>
      ).detail;
      const text = typeof detail === "string" ? detail : detail?.text;
      if (typeof text !== "string" || !text.trim()) return;
      const value = text.trim();
      const newSession =
        typeof detail === "object" && detail?.newSession === true;
      if (newSession) void newThreadRef.current();
      setInput((prev) =>
        newSession || !prev.trim() ? value : `${prev.trimEnd()}\n\n${value}`,
      );
      setDismissed(false);
      requestAnimationFrame(() => taRef.current?.focus());
    };
    window.addEventListener("infinite-agent-context", appendContext);
    window.addEventListener("infinite-automation-prompt", handleAutomationPrompt);
    return () => {
      window.removeEventListener("infinite-agent-context", appendContext);
      window.removeEventListener("infinite-automation-prompt", handleAutomationPrompt);
    };
  }, []);

  // Cleanup on unmount: abort in-flight fetches, drop pending debounce.
  useEffect(() => {
    return () => {
      controllersRef.current.forEach((c) => c.abort());
      controllersRef.current.clear();
      closeHarnessEvents();
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  // Server-truth reconcile while busy: a session.idle lost during an SSE gap
  // would otherwise leave the spinner up and the composer locked forever.
  useEffect(() => {
    if (!projectId || !running || !activeBusy || !isProxy) return;
    const t = setInterval(() => void fetchStatus(projectId), 4000);
    return () => clearInterval(t);
  }, [projectId, running, activeBusy, fetchStatus, isProxy]);

  useEffect(() => {
    if (isProxy || !projectId) return;
    if (!harnessBusy && !threads.some((t) => t.status === "running")) return;
    const t = setInterval(() => void fetchThreads(projectId), 3000);
    return () => clearInterval(t);
  }, [isProxy, projectId, harnessBusy, threads, fetchThreads]);

  // Always follow new input/output like the mobile client. The ResizeObserver
  // covers the case where messages resolve while the container has no size yet
  // (window opening/animating) — scroll lands at 0 then, so re-apply on resize.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    stickRef.current = true;
    el.scrollTop = el.scrollHeight;
  }, [messages, sending]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    setScrolledUp(false);
    if (showDiff) {
      el.scrollTop = 0;
    } else {
      stickRef.current = true;
      el.scrollTop = el.scrollHeight;
    }
  }, [showDiff]);

  // Auto-grow composer.
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    if (ta.scrollHeight === 0) return;
    ta.style.height = `${Math.min(ta.scrollHeight, 128)}px`;
  }, [input]);

  const rememberModel = (label: string, variant?: string) => {
    if (projectIdRef.current) persistModel(projectIdRef.current, label, variant);
  };

  const selectSession = (s: OcSession | string, threadId?: string) => {
    autoSelectedRef.current = true;
    const id = typeof s === "string" ? s : s.id;
    const sameSession = activeSessionIdRef.current === id;
    if (!sameSession) setMessages([]);
    const linked = threadId ?? threads.find((t) => t.harnessId === "opencode" && t.providerSessionId === id)?.id ?? null;
    activeThreadIdRef.current = linked;
    setActiveThreadId(linked);
    const sess = typeof s === "string" ? sessions.find((x) => x.id === id) : s;
    repairRef.current = false;
    setActiveSessionId(id);
    activeSessionIdRef.current = id;
    setPending(null);
    stickRef.current = true;
    setTodos([]);
    const sessionModel = sess?.model;
    const nextModel =
      sessionModel?.providerID && sessionModel.id
        ? models.find(
            (model) =>
              model.providerID === sessionModel.providerID &&
              model.modelID === sessionModel.id,
          ) ?? {
            harnessId: "opencode",
            providerID: sessionModel.providerID,
            providerName: sessionModel.providerID,
            modelID: sessionModel.id,
            label: `${sessionModel.providerID}/${sessionModel.id}`,
          }
        : null;
    if (nextModel) {
      setSelectedModel(nextModel);
      setSelectedVariant(
        sessionModel?.variant && nextModel.variants?.includes(sessionModel.variant)
          ? sessionModel.variant
          : undefined,
      );
      rememberModel(nextModel.label, sessionModel?.variant);
    }
    if (projectId) {
      if (sameSession) void fetchMessages(projectId, id);
      void fetchStatus(projectId);
    }
  };

  const pendingOpenSession = useProjectStore((s) => s.pendingOpenSession);
  useEffect(() => {
    if (!pendingOpenSession || pendingOpenSession.projectId !== projectId) return;
    autoSelectedRef.current = true;
    selectSession(pendingOpenSession.sessionId);
    useProjectStore.getState().clearPendingOpenSession();
  }, [pendingOpenSession, projectId]);

  useEffect(() => {
    const sessionId = activeThreadId ?? activeSessionId;
    // activeSession is keyed by owning project (ProjectSwitcher matches on it),
    // even when this panel is scoped to a task worktree.
    const ownerProjectId = activeProjectId ?? projectId;
    useProjectStore.getState().setActiveSession(
      sessionId && ownerProjectId ? { projectId: ownerProjectId, sessionId } : null,
    );
  }, [activeThreadId, activeSessionId, projectId, activeProjectId]);

  const slashQuery = /^\/(\S*)$/.exec(input)?.[1];
  const modelQuery = /^\/model\s+(\S*)$/.exec(input)?.[1];
  const cmdList = useMemo<OcCommand[]>(() => {
    if (dismissed) return [];
    if (modelQuery !== undefined) {
      const q = modelQuery.toLowerCase();
      return models
        .filter((m) => m.label.toLowerCase().includes(q) || (m.name ?? "").toLowerCase().includes(q))
        .slice(0, 40)
        .map((m) => ({
          name: `model ${m.label}`,
          description: [m.isDefault ? "★ default" : null, m.name, m.providerName]
            .filter(Boolean)
            .join(" · "),
        }));
    }
    if (slashQuery === undefined) return [];
    const q = slashQuery.toLowerCase();
    const pool = commands.some((c) => c.name === "model") ? commands : [...commands, MODEL_HINT];
    return pool
      .filter((c) => c.name.toLowerCase().includes(q))
      .sort((a, b) =>
        a.name.toLowerCase().startsWith(q) === b.name.toLowerCase().startsWith(q)
          ? a.name.localeCompare(b.name)
          : a.name.toLowerCase().startsWith(q)
            ? -1
            : 1,
      );
  }, [slashQuery, modelQuery, dismissed, commands, models]);

  const applyCommand = (c: OcCommand) => {
    setInput(`/${c.name} `);
    setCmdIdx(0);
    taRef.current?.focus();
  };

  const mentionList = mentionDismissed || atQuery === undefined ? [] : fileHits;

  const applyMention = (path: string) => {
    setInput((i) => i.replace(/@[\w./@+-]*$/, `@${path} `));
    setMentions((prev) => (prev.includes(path) ? prev : [...prev, path]));
    setFileIdx(0);
    taRef.current?.focus();
  };

  // Local-only draft; the server session is created on first send so empty drafts never hit history.
  const newSession = () => {
    repairRef.current = false;
    closeHarnessEvents();
    activeThreadIdRef.current = null;
    setActiveThreadId(null);
    activeSessionIdRef.current = null;
    setActiveSessionId(null);
    setMessages([]);
    setPending(null);
    setTodos([]);
    setFiles([]);
    setMentions([]);
    setShowDiff(false);
    setError(null);
    setNotice(null);
    setLoadingHistory(false);
    stickRef.current = true;
  };

  const createSession = async (): Promise<string | null> => {
    if (!projectId) return null;
    setCreatingSession(true);
    const threadId = activeThreadIdRef.current;
    const ctrl = track(new AbortController());
    try {
      const s = await withRestart(() =>
        ocReq<OcSession>(`/api/harness/opencode/${encodeURIComponent(projectId)}/proxy/session`, {
          method: "POST",
          body: JSON.stringify(threadId ? { threadId } : {}),
          signal: ctrl.signal,
        }),
      );
      setSessions((prev) => [s, ...prev]);
      if (projectId) void fetchThreads(projectId);
      activeSessionIdRef.current = s.id;
      setActiveSessionId(s.id);
      if (!threadId) setMessages([]);
      setTodos([]);
      stickRef.current = true;
      return s.id;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create session");
      return null;
    } finally {
      controllersRef.current.delete(ctrl);
      setCreatingSession(false);
    }
  };

  const addFiles = async (list: FileList | File[]) => {
    const incoming = Array.from(list);
    const room = MAX_FILES - files.length;
    if (room <= 0) {
      setNotice(`Max ${MAX_FILES} attachments.`);
      return;
    }
    const accepted: DraftFile[] = [];
    for (const f of incoming.slice(0, room)) {
      if (f.size > MAX_FILE_BYTES) {
        setNotice(`${f.name}: skipped, larger than ${MAX_FILE_BYTES >> 20}MB`);
        continue;
      }
      try {
        accepted.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: f.name,
          mime: f.type || "application/octet-stream",
          dataUrl: await readFileAsDataUrl(f),
        });
      } catch {
        setNotice(`${f.name}: could not read file`);
      }
    }
    if (accepted.length > 0) {
      setNotice(null);
      setFiles((prev) => [...prev, ...accepted]);
    }
  };

  const handleSelectHarness = (next: HarnessId) => {
    if (next === harness) {
      if (draftHarness !== harness) setDraftHarness(harness);
      return;
    }
    setDraftHarness(next);
    setDraftModel(null);
  };

  const ensureHarnessThread = async (): Promise<AgentThread | null> => {
    if (!projectId) return null;
    const existingId = activeThreadIdRef.current;
    try {
      if (existingId) {
        const existing = threads.find((t) => t.id === existingId) ?? await threadsApi.get(existingId);
        if (existing.harnessId !== harness) throw new Error("The thread harness changed. Reopen the thread and try again");
        return existing;
      }
      const created = await threadsApi.create(projectId, {
        harnessId: harness,
        modelLabel: selectedModel?.label ?? null,
      });
      setThreads((prev) => [created, ...prev]);
      activeThreadIdRef.current = created.id;
      setActiveThreadId(created.id);
      return created;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create session");
      return null;
    }
  };

  const sendHarness = async (prompt: string) => {
    if (!prompt || !projectId || harnessBusy) return;
    closeHarnessEvents();
    setInput("");
    setError(null);
    setNotice(null);
    const thread = await ensureHarnessThread();
    if (!thread) return;
    const threadId = thread.id;
    harnessSeqRef.current = 0;
    const userId = `harness-user-${Date.now()}`;
    const outgoingFiles = files.map((f) => ({ name: f.name, mime: f.mime, dataUrl: f.dataUrl }));
    if (activeThreadIdRef.current === threadId) {
      setMessages((prev) => [
        ...prev,
        {
          info: { id: userId, role: "user", time: { created: Date.now() } },
          parts: [
            ...outgoingFiles.map((f, i) => ({
              id: `${userId}-f${i}`,
              type: "file",
              mime: f.mime,
              filename: f.name,
              url: f.dataUrl,
            })),
            { id: `${userId}-text`, type: "text", text: prompt },
          ],
        },
      ]);
    }
    setFiles([]);
    setHarnessBusy(true);
    const model =
      selectedModel && selectedModel.modelID !== "default"
        ? selectedModel.modelID
        : undefined;
    const ctrl = new AbortController();
    harnessAbortRef.current = ctrl;
    try {
      const res = await fetch(threadsApi.runUrl(thread.id), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt,
          harnessId: harness,
          ...(model ? { model } : {}),
          mode,
          ...(outgoingFiles.length > 0 ? { attachments: outgoingFiles } : {}),
        }),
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
        let idx: number;
        while ((idx = buffer.indexOf("\n\n")) !== -1) {
          const frame = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          const line = frame.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          const data = line.slice(6);
          if (data === "[DONE]") {
            done = true;
            break;
          }
          let event: HarnessEvent;
          try {
            event = JSON.parse(data) as HarnessEvent;
          } catch {
            continue;
          }
          if (activeThreadIdRef.current !== threadId) continue;
          if (event.type === "question") {
            harnessQuestionRef.current = event.question;
            setQuestion(event.question);
            continue;
          }
          if (event.type === "permission") {
            const p = {
              requestID: event.requestID,
              sessionID: event.sessionId,
              label: event.label,
              detail: event.detail ?? "",
            };
            harnessPermissionRef.current = p;
            pushPermission(p);
            continue;
          }
          const seq = harnessSeqRef.current++;
          setMessages((prev) => applyHarnessEvent(prev, event, seq));
        }
      }
      if (selectedModel) setHarnessModel(harness, selectedModel.label);
    } catch (err) {
      if (
        !(err instanceof DOMException && err.name === "AbortError") &&
        activeThreadIdRef.current === threadId
      ) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (harnessAbortRef.current === ctrl) harnessAbortRef.current = null;
      if (activeThreadIdRef.current === threadId) setHarnessBusy(false);
      void fetchThreads(projectId);
    }
  };

  const openThread = async (thread: AgentThread) => {
    if (!projectId || (thread.taskId ?? thread.projectId) !== projectId) return;
    autoSelectedRef.current = true;
    setShowSessionPicker(false);
    harnessAbortRef.current?.abort();
    harnessAbortRef.current = null;
    closeHarnessEvents();
    setActiveThreadId(thread.id);
    activeThreadIdRef.current = thread.id;
    setDraftHarness(thread.harnessId);
    setDraftModel(null);
    setError(null);
    setNotice(null);
    setTodos([]);
    setShowDiff(false);
    setPermissionQueue([]);
    setQuestion(null);
    setHarnessBusy(false);
    if (thread.harnessId !== harness) openingThreadRef.current = true;
    selectHarness(thread.harnessId);
    if (HARNESS_PROTOCOLS[thread.harnessId] === "proxy" && thread.providerSessionId) {
      selectSession(thread.providerSessionId, thread.id);
      return;
    }
    activeSessionIdRef.current = null;
    setActiveSessionId(null);
    const list = thread.harnessId === catalogHarness ? cliCatalog.models : HARNESS_STATIC_MODELS[thread.harnessId];
    const found = resolveStoredCliModel(thread.harnessId, thread.modelLabel, list);
    setSelectedModel(found ?? list.find((m) => m.isDefault) ?? list[0] ?? null);
    setSelectedVariant(undefined);
    setMessages([]);
    setLoadingHistory(true);
    try {
      const fresh = await threadsApi.get(thread.id).catch(() => thread);
      const loaded = await threadsApi.messages(thread.id);
      if (projectIdRef.current !== projectId || activeThreadIdRef.current !== thread.id) return;
      setMessages(loaded);
      if (fresh.status === "running") subscribeThreadEvents(thread.id);
    } catch (err) {
      if (projectIdRef.current === projectId && activeThreadIdRef.current === thread.id) {
        setError(err instanceof Error ? err.message : "Failed to load session");
      }
    } finally {
      if (activeThreadIdRef.current === thread.id) setLoadingHistory(false);
      stickRef.current = true;
    }
  };

  const pendingOpenThread = useProjectStore((s) => s.pendingOpenThread);
  useEffect(() => {
    if (!pendingOpenThread || !projectId || pendingOpenThread.projectId !== activeProjectId) return;
    const { threadId } = pendingOpenThread;
    const existing = threadScopeLoaded === projectId ? threads.find((t) => t.id === threadId) : undefined;
    let cancelled = false;
    const resolve = existing ? Promise.resolve(existing) : threadsApi.get(threadId);
    void resolve.then((thread) => {
      if (cancelled || projectIdRef.current !== projectId || (thread.taskId ?? thread.projectId) !== projectId) return;
      const store = useProjectStore.getState();
      if (store.pendingOpenThread !== pendingOpenThread) return;
      store.clearPendingOpenThread();
      void openThread(thread);
    }).catch((err) => {
      const store = useProjectStore.getState();
      if (cancelled || projectIdRef.current !== projectId || store.pendingOpenThread !== pendingOpenThread) return;
      store.clearPendingOpenThread();
      reportFetchError(err);
    });
    return () => {
      cancelled = true;
    };
  }, [pendingOpenThread, projectId, activeProjectId, threadScopeLoaded, threads, reportFetchError]);

  useEffect(() => {
    if (!autoStart || !projectId || threadScopeLoaded !== projectId) return;
    if (pendingOpenThread?.projectId === activeProjectId || pendingOpenSession?.projectId === projectId) return;
    if (autoSelectedRef.current || activeThreadIdRef.current || activeSessionIdRef.current) return;
    const latest = pickSessionToRestore(threads, isProxy ? sessions : []);
    if (latest?.thread) void openThread(latest.thread);
    else if (latest?.session) selectSession(latest.session);
  }, [autoStart, projectId, activeProjectId, threadScopeLoaded, pendingOpenThread, pendingOpenSession, threads, isProxy, sessions]);

  const newThread = async () => {
    if (!projectId) return;
    autoSelectedRef.current = true;
    harnessAbortRef.current?.abort();
    harnessAbortRef.current = null;
    closeHarnessEvents();
    if (isProxy) {
      newSession();
      return;
    }
    activeSessionIdRef.current = null;
    activeThreadIdRef.current = null;
    setActiveSessionId(null);
    setActiveThreadId(null);
    setMessages([]);
    setTodos([]);
    setFiles([]);
    setMentions([]);
    setShowDiff(false);
    setError(null);
    setNotice(null);
    setPermissionQueue([]);
    setQuestion(null);
    setHarnessBusy(false);
    setLoadingHistory(false);
    stickRef.current = true;
  };
  newThreadRef.current = newThread;

  const openSessionPicker = () => {
    setShowSessionPicker(true);
    if (projectId && !threadsLoading) void fetchThreads(projectId);
  };

  const deleteThreadRow = async (id: string) => {
    const thread = threads.find((t) => t.id === id);
    if (thread && HARNESS_PROTOCOLS[thread.harnessId] === "proxy" && thread.providerSessionId && projectId) {
      try {
        await ocReq(
          `/api/harness/opencode/${encodeURIComponent(projectId)}/proxy/session/${encodeURIComponent(thread.providerSessionId)}`,
          { method: "DELETE" },
        );
      } catch {
        // session may already be gone; drop the row anyway
      }
      setSessions((prev) => prev.filter((s) => s.id !== thread.providerSessionId));
    }
    try {
      await threadsApi.remove(id);
    } catch {
      // ignore
    }
    setThreads((prev) => prev.filter((t) => t.id !== id));
    if (activeThreadId === id) {
      harnessAbortRef.current?.abort();
      harnessAbortRef.current = null;
      closeHarnessEvents();
      activeThreadIdRef.current = null;
      setActiveThreadId(null);
      setHarnessBusy(false);
      setMessages([]);
    }
  };

  const commitRename = async (thread: AgentThread, raw: string) => {
    setRenamingId(null);
    const title = raw.replace(/\s+/g, " ").trim();
    if (!title || title === thread.title) return;
    try {
      const res = await threadsApi.rename(thread.id, title);
      const nextTitle = res.title ?? title;
      setThreads((prev) => prev.map((t) => (t.id === thread.id ? { ...t, title: nextTitle } : t)));
      if (thread.providerSessionId && HARNESS_PROTOCOLS[thread.harnessId] === "proxy") {
        setSessions((prev) =>
          prev.map((s) => (s.id === thread.providerSessionId ? { ...s, title: nextTitle } : s)),
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rename session");
    }
  };

  const send = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if ((!text && files.length === 0) || !projectId) return;
    if (switchingHarnessRef.current || pendingSendRef.current) return;
    if (draftHarness !== harness) {
      if (activeBusy || activeCompacting || sendingFor || creatingSession || loadingHistory) return;
      const threadId = activeThreadIdRef.current;
      const openCodeSessionId = activeSessionIdRef.current;
      switchingHarnessRef.current = true;
      try {
        if (threadId || openCodeSessionId) {
          const switched = await threadsApi.switchHarness(projectId, {
            harnessId: draftHarness,
            ...(threadId ? { threadId } : {}),
            ...(openCodeSessionId ? { openCodeSessionId } : {}),
          });
          if (projectIdRef.current !== projectId || activeThreadIdRef.current !== threadId ||
              activeSessionIdRef.current !== openCodeSessionId) return;
          setThreads((prev) => [switched, ...prev.filter((item) => item.id !== switched.id)]);
          activeThreadIdRef.current = switched.id;
          setActiveThreadId(switched.id);
          activeSessionIdRef.current = switched.providerSessionId;
          setActiveSessionId(switched.providerSessionId);
          if (switched.providerSessionId === null && openCodeSessionId) {
            setSessions((prev) => prev.filter((session) => session.id !== openCodeSessionId));
          }
        }
        pendingSendRef.current = { text };
        selectHarness(draftHarness);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not switch harnesses");
      } finally {
        switchingHarnessRef.current = false;
      }
      return;
    }
    if (isProxy) {
      if (!running && starting) return;
      if (!running && !(await startServer())) return;
    }
    const mc = /^\/model(?:\s+(\S*))?$/.exec(text);
    if (mc) {
      setInput("");
      const rawArg = (mc[1] ?? "").trim();
      const [modelArg = "", variantArg] = rawArg.split("#", 2);
      const arg = modelArg.toLowerCase();
      if (!arg) {
        openModelPicker();
        return;
      }
      const exact = catalogModels.find((m) => m.label.toLowerCase() === arg);
      const hits = exact ? [exact] : catalogModels.filter((m) => m.label.toLowerCase().includes(arg));
      if (hits.length === 0) setNotice(`No model matches "${modelArg}"`);
      else if (exact || hits.length === 1) {
        const match = hits[0];
        setSelectedModel(match);
        markModelUsed(match.label);
        if (variantArg !== undefined) {
          const variant = match.variants?.find(
            (item) => item.toLowerCase() === variantArg.toLowerCase(),
          );
          if (variant) {
            setSelectedVariant(variant);
            rememberModel(match.label, variant);
            setNotice(`Model → ${match.label} · ${variant}`);
          } else {
            setSelectedVariant(undefined);
            rememberModel(match.label);
            setNotice(`Unknown variant "${variantArg}" for ${match.label}`);
          }
        } else {
          setSelectedVariant(undefined);
          rememberModel(match.label);
          setNotice(`Model → ${match.label}`);
        }
      } else {
        setNotice(`${hits.length} matches: ${hits.slice(0, 8).map((m) => m.label).join(", ")}`);
      }
      return;
    }
    if (!isProxy) {
      await sendHarness(text);
      return;
    }
    const root = (activeTask?.directory ?? projects.find((p) => p.id === projectId)?.directory ?? "").replace(/\/+$/, "");
    const mentionParts = buildMentionParts(text, mentions, root);
    const optimisticId = `optimistic-${Date.now()}`;
    const optimistic: OcMessageEntry = {
      info: { id: optimisticId, role: "user", time: { created: Date.now() } },
      parts: [
        ...files.map((f, i) => ({
          id: `${optimisticId}-f${i}`,
          type: "file",
          mime: f.mime,
          filename: f.name,
          url: f.dataUrl,
        })),
        ...mentionParts.map((m, i) => ({ ...m, id: `${optimisticId}-m${i}` })),
        ...(text ? [{ id: `${optimisticId}-p`, type: "text", text }] : []),
      ],
    };
    // Paint the user's turn right away; booting the serve / creating the
    // session happens behind it instead of blocking the thread on a spinner.
    pendingBaseRef.current = new Set(
      messages.filter((m) => m.info.role === "user").map((m) => m.info.id),
    );
    setPending(optimistic);
    setInput("");
    setError(null);
    setNotice(null);
    stickRef.current = true;

    if (!running && !(await startServer())) {
      setPending(null);
      return;
    }
    let sid = activeSessionIdRef.current;
    if (!sid) {
      sid = await createSession();
      if (!sid) {
        setPending(null);
        return;
      }
    }
    if (sendingFor === sid) {
      setPending(null);
      return;
    }
    const slash = /^\/([A-Za-z0-9][\w.:-]*)(?:\s+([\s\S]*))?$/.exec(text);
    const cmd = slash ? commands.find((c) => c.name === slash[1]) : undefined;
    if (text) {
      const rec = (historyRef.current[sid] ??= { items: [], cursor: 0, draft: "" });
      if (rec.items[rec.items.length - 1] !== text) rec.items.push(text);
      rec.cursor = rec.items.length;
      rec.draft = "";
    }
    setSendingFor(sid);
    markBusy(sid, true);
    const ctrl = track(new AbortController());
    const sameSession = () =>
      projectIdRef.current === projectId && activeSessionIdRef.current === sid;
    const deliver = async () => {
      if (cmd) {
        await ocReq(
          `/api/harness/opencode/${encodeURIComponent(projectId)}/proxy/session/${encodeURIComponent(sid)}/command`,
          {
            method: "POST",
            body: JSON.stringify({
              command: cmd.name,
              arguments: slash?.[2]?.trim() ?? "",
              ...(selectedModel ? { model: selectedModel.label } : {}),
              ...(activeVariant ? { variant: activeVariant } : {}),
            }),
            signal: ctrl.signal,
          },
        );
        if (sameSession()) setPending(null);
        setFiles([]);
        return;
      }
      const res = await ocReq<OcMessageEntry>(
        `/api/harness/opencode/${encodeURIComponent(projectId)}/proxy/session/${encodeURIComponent(sid)}/message`,
        {
          method: "POST",
          body: JSON.stringify({
            parts: [
              ...files.map((f) => ({ type: "file", mime: f.mime, filename: f.name, url: f.dataUrl })),
              ...mentionParts,
              ...(text ? [{ type: "text", text }] : []),
            ],
            agent: mode,
            ...(selectedModel
              ? { model: { providerID: selectedModel.providerID, modelID: selectedModel.modelID } }
              : {}),
            ...(activeVariant ? { variant: activeVariant } : {}),
          }),
          signal: ctrl.signal,
        },
      );
      if (sameSession()) {
        setMessages((prev) => [...prev.filter((m) => m.info.id !== res.info.id), res]);
        setPending(null);
      }
      setFiles([]);
      setMentions([]);
    };
    try {
      await withRestart(deliver);
    } catch (err) {
      if (sameSession()) setPending(null);
      markBusy(sid, false);
      setError(err instanceof Error ? err.message : "Failed to send");
    } finally {
      controllersRef.current.delete(ctrl);
      setSendingFor((prev) => (prev === sid ? null : prev));
      if (sameSession()) void fetchMessages(projectId, sid);
    }
  };
  sendRef.current = send;

  const compact = async () => {
    if (activeCompacting) return;
    if (!isProxy) {
      if (harness !== "claude" || !activeThreadId) return;
      setHarnessBusy(true);
      const threadId = activeThreadId;
      try {
        const res = await threadsApi.compact(threadId);
        if (Array.isArray(res.messages)) setMessages(res.messages);
        setNotice("Konteks di-compact.");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to compact");
      } finally {
        setHarnessBusy(false);
      }
      return;
    }
    if (!projectId || !activeSessionId || !selectedModel) return;
    const sid = activeSessionId;
    markCompacting(sid, true);
    const ctrl = track(new AbortController());
    try {
      await withRestart(() =>
        ocReq(
          `/api/harness/opencode/${encodeURIComponent(projectId)}/proxy/session/${encodeURIComponent(sid)}/summarize`,
          {
            method: "POST",
            body: JSON.stringify({
              providerID: selectedModel.providerID,
              modelID: selectedModel.modelID,
            }),
            signal: ctrl.signal,
          },
        ),
      );
    } catch (err) {
      markCompacting(sid, false);
      setError(err instanceof Error ? err.message : "Failed to compact");
    } finally {
      controllersRef.current.delete(ctrl);
    }
  };

  const stop = async () => {
    if (!isProxy) {
      harnessAbortRef.current?.abort();
      return;
    }
    if (!projectId || !activeSessionId) return;
    setAborting(true);
    const ctrl = track(new AbortController());
    try {
      await ocReq(
        `/api/harness/opencode/${encodeURIComponent(projectId)}/proxy/session/${encodeURIComponent(activeSessionId)}/abort`,
        { method: "POST", signal: ctrl.signal },
      );
    } catch {
      // ignore — session.idle will reconcile
    } finally {
      controllersRef.current.delete(ctrl);
      setAborting(false);
    }
  };

  const replyPermission = async (reply: PermissionReply) => {
    if (!projectId || !permission) return;
    const req = permission;
    setPermissionQueue((prev) => prev.filter((x) => x.requestID !== req.requestID));
    setAttentionFor(req.sessionID, null);
    if (!isProxy) {
      harnessPermissionRef.current = null;
      const threadId = activeThreadId;
      if (!threadId) {
        setNotice(reply === "reject" ? "Izin ditolak." : "Tidak ada sesi aktif.");
        return;
      }
      try {
        await threadsApi.replyPermission(threadId, req.requestID, reply);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to reply");
      }
      return;
    }
    const ctrl = track(new AbortController());
    try {
      await ocReq(
        `/api/harness/opencode/${encodeURIComponent(projectId)}/proxy/permission/${encodeURIComponent(req.requestID)}/reply`,
        { method: "POST", body: JSON.stringify({ reply }), signal: ctrl.signal },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reply");
    } finally {
      controllersRef.current.delete(ctrl);
    }
    if (activeSessionId) void fetchMessages(projectId, activeSessionId);
  };

  const replyQuestion = async (answers: string[][]) => {
    if (!projectId || !question) return;
    const req = question;
    answeredQuestionsRef.current.add(req.requestID);
    setQuestion(null);
    setAttentionFor(req.sessionID, null);
    if (!isProxy) {
      harnessQuestionRef.current = null;
      const threadId = activeThreadId;
      if (!threadId) {
        setNotice("Tidak ada sesi aktif.");
        return;
      }
      try {
        await threadsApi.replyQuestion(threadId, req.requestID, answers);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to answer");
      }
      return;
    }
    const ctrl = track(new AbortController());
    try {
      await ocReq(
        `/api/harness/opencode/${encodeURIComponent(projectId)}/proxy/question/${encodeURIComponent(req.requestID)}/reply`,
        { method: "POST", body: JSON.stringify({ answers }), signal: ctrl.signal },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to answer");
    } finally {
      controllersRef.current.delete(ctrl);
    }
    if (activeSessionId) void fetchMessages(projectId, activeSessionId);
  };

  const [scrolledUp, setScrolledUp] = useState(false);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    setScrolledUp(!stickRef.current);
  };

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickRef.current = true;
    setScrolledUp(false);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionList.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setFileIdx((i) => (i + 1) % mentionList.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setFileIdx((i) => (i - 1 + mentionList.length) % mentionList.length);
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        applyMention(mentionList[Math.min(fileIdx, mentionList.length - 1)]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMentionDismissed(true);
        return;
      }
    }
    if (cmdList.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setCmdIdx((i) => (i + 1) % cmdList.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setCmdIdx((i) => (i - 1 + cmdList.length) % cmdList.length);
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        applyCommand(cmdList[Math.min(cmdIdx, cmdList.length - 1)]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setDismissed(true);
        return;
      }
    }
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const el = e.currentTarget;
      const multiline =
        e.key === "ArrowUp"
          ? el.value.slice(0, el.selectionStart).includes("\n")
          : el.value.slice(el.selectionEnd).includes("\n");
      if (multiline || !activeSessionId) return;
      const rec = (historyRef.current[activeSessionId] ??= { items: [], cursor: 0, draft: "" });
      if (rec.cursor === rec.items.length) rec.draft = input;
      const step = historyStep(rec.items, rec.cursor, e.key === "ArrowUp" ? -1 : 1, rec.draft);
      if (!step) return;
      rec.cursor = step.cursor;
      e.preventDefault();
      setInput(step.value);
      requestAnimationFrame(() => {
        const ta = taRef.current;
        if (ta) ta.setSelectionRange(ta.value.length, ta.value.length);
      });
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  const handleVoiceSend = useCallback((text: string) => {
    if (pendingVoiceSubmitRef.current) {
      pendingVoiceSubmitRef.current = false;
      const combined = input.trim() ? `${input.trimEnd()} ${text}` : text;
      void sendRef.current?.(combined);
      return;
    }
    setInput((prev) => (prev ? `${prev.trimEnd()} ${text}` : text));
    setDismissed(false);
    taRef.current?.focus();
  }, [input]);

  useEffect(() => {
    if (!voiceActive) pendingVoiceSubmitRef.current = false;
  }, [voiceActive]);

  const threadBusy = (t: AgentThread) =>
    t.status === "running" ||
    (HARNESS_PROTOCOLS[t.harnessId] === "proxy" && t.providerSessionId
      ? !!sessionBusy[t.providerSessionId]
      : false);
  const threadActive = (t: AgentThread) =>
    t.id === activeThreadId ||
    (HARNESS_PROTOCOLS[t.harnessId] === "proxy" && !!t.providerSessionId && t.providerSessionId === activeSessionId);

  const filteredThreads = useMemo(() => {
    const q = sessionQuery.trim().toLowerCase();
    const sorted = [...threads].sort((a, b) => {
      const aActive =
        a.id === activeThreadId ||
        (HARNESS_PROTOCOLS[a.harnessId] === "proxy" &&
          !!a.providerSessionId &&
          a.providerSessionId === activeSessionId);
      const bActive =
        b.id === activeThreadId ||
        (HARNESS_PROTOCOLS[b.harnessId] === "proxy" &&
          !!b.providerSessionId &&
          b.providerSessionId === activeSessionId);
      if (aActive !== bActive) return aActive ? -1 : 1;
      const aBusy =
        a.status === "running" ||
        (HARNESS_PROTOCOLS[a.harnessId] === "proxy" &&
          !!a.providerSessionId &&
          !!sessionBusy[a.providerSessionId]);
      const bBusy =
        b.status === "running" ||
        (HARNESS_PROTOCOLS[b.harnessId] === "proxy" &&
          !!b.providerSessionId &&
          !!sessionBusy[b.providerSessionId]);
      if (aBusy !== bBusy) return aBusy ? -1 : 1;
      return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    });
    return q ? sorted.filter((t) => t.title.toLowerCase().includes(q)) : sorted;
  }, [threads, sessionQuery, activeThreadId, activeSessionId, sessionBusy]);

  const renderThreadRow = (t: AgentThread) => (
    <div
      key={t.id}
      className={`group flex items-center transition-colors ${
        threadActive(t) ? "bg-neutral-800/80" : "hover:bg-neutral-800/60"
      }`}
    >
      {renamingId === t.id ? (
        <div className="flex min-w-0 flex-1 items-center gap-1.5 px-3 py-1.5">
          <input
            autoFocus
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            maxLength={120}
            placeholder="Session name"
            className="min-w-0 flex-1 rounded border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-xs text-neutral-100 outline-none placeholder:text-neutral-600"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.currentTarget.blur();
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.value = t.title || "";
                e.currentTarget.blur();
              }
            }}
            onBlur={(e) => void commitRename(t, e.currentTarget.value)}
          />
        </div>
      ) : (
        <>
          <button
            onClick={() => void openThread(t)}
            className="block min-w-0 flex-1 px-3 py-1.5 text-left cursor-pointer"
          >
            <div className="flex items-center gap-1.5">
              {HARNESS_PROTOCOLS[t.harnessId] === "proxy" && t.providerSessionId && attention[t.providerSessionId] === "question" ? (
                <HelpCircle size={11} aria-label="Menunggu jawaban" className="shrink-0 text-amber-400" />
              ) : HARNESS_PROTOCOLS[t.harnessId] === "proxy" && t.providerSessionId && attention[t.providerSessionId] === "permission" ? (
                <Shield size={11} aria-label="Menunggu izin" className="shrink-0 text-amber-400" />
              ) : threadBusy(t) ? (
                <Loader2 size={11} aria-label="Running" className="shrink-0 animate-spin text-indigo-300" />
              ) : null}
              <span className="truncate text-xs text-neutral-100">{t.title || "Untitled"}</span>
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-neutral-500">
              <span className="rounded bg-neutral-800 px-1 py-px uppercase tracking-wide text-neutral-400">
                {HARNESS_LABELS[t.harnessId]}
              </span>
              <span>{relTime(Date.parse(t.updatedAt))}</span>
            </div>
          </button>
          <button
            onClick={() => {
              setRenamingId(t.id);
              setRenameDraft(t.title || "");
            }}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-neutral-500 opacity-0 transition-opacity hover:bg-neutral-700 hover:text-neutral-200 group-hover:opacity-100 [@media(pointer:coarse)]:opacity-100 cursor-pointer"
            title="Rename session"
          >
            <Pencil size={12} />
          </button>
          <button
            onClick={() => void deleteThreadRow(t.id)}
            className="mr-2 flex h-6 w-6 shrink-0 items-center justify-center rounded text-neutral-500 opacity-0 transition-opacity hover:bg-neutral-700 hover:text-rose-300 group-hover:opacity-100 [@media(pointer:coarse)]:opacity-100 cursor-pointer"
            title="Delete session"
          >
            <Trash2 size={12} />
          </button>
        </>
      )}
    </div>
  );

  const activeThread = activeThreadId ? threads.find((t) => t.id === activeThreadId) ?? null : null;
  const mobileThreadTitle =
    activeThread?.title || sessions.find((s) => s.id === activeSessionId)?.title || "New session";
  const mobileThreadBusy = activeThread
    ? threadBusy(activeThread)
    : Boolean(activeSessionId && sessionBusy[activeSessionId]);

  return (
    <div
      className="flex h-full w-full flex-col bg-neutral-950 text-neutral-100 select-text"
      onContextMenu={(e) => e.stopPropagation()}
    >
      {(threads.length > 0 || running || !isProxy) && (
        <div className="flex shrink-0 items-center gap-1.5 border-b border-neutral-800 px-2 py-1 sm:hidden">
          <button
            onClick={openSessionPicker}
            className="flex min-w-0 flex-1 items-center gap-1.5 truncate rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1 text-left text-xs text-neutral-100 cursor-pointer"
          >
            {mobileThreadBusy && (
              <Loader2 size={11} className="shrink-0 animate-spin text-indigo-300" />
            )}
            <span className="truncate">{mobileThreadTitle}</span>
          </button>
          <button
            onClick={() => setShowDiff((v) => !v)}
            disabled={!(activeSessionId || activeThreadId)}
            className={`flex h-7 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[10px] transition-colors disabled:opacity-40 cursor-pointer ${
              showDiff
                ? "border-neutral-700 bg-neutral-800 text-white"
                : "border-neutral-800 bg-neutral-900 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-200"
            }`}
            title="View files edited in this session"
          >
            <GitCompare size={12} />
            Changes
            {showDiff === false && sessionDiffs.length > 0 && (
              <span className="rounded bg-neutral-700 px-1 font-mono text-[9px] text-neutral-200">
                {sessionDiffs.length}
              </span>
            )}
          </button>
          <button
            onClick={() => void newThread()}
            disabled={isProxy && creatingSession}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-neutral-800 bg-neutral-900 text-neutral-200 hover:bg-neutral-800 disabled:opacity-40 cursor-pointer"
            title="New session"
          >
            {creatingSession ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Plus size={14} />
            )}
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {/* Session list */}
        <div className="hidden w-56 shrink-0 flex-col border-r border-neutral-800 sm:flex">
          <div className="flex items-center gap-2 border-b border-neutral-800 px-2 py-1">
            <span className="flex-1 text-[11px] font-medium uppercase tracking-wider text-neutral-500">
              Sessions
            </span>
            <button
            onClick={() => void newThread()}
              disabled={isProxy && creatingSession}
              className="rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-white disabled:opacity-40 cursor-pointer"
              title="New session"
            >
              {creatingSession ? (
                <Loader2 size={14} className="animate-spin text-neutral-300" />
              ) : (
                <Plus size={14} />
              )}
            </button>
          </div>
          <div className="border-b border-neutral-800 px-2 py-1">
            <input
              value={sessionQuery}
              onChange={(e) => setSessionQuery(e.target.value)}
              placeholder="Search history…"
              className="w-full rounded-md border border-neutral-800 bg-neutral-950/70 px-2 py-1 text-xs text-neutral-100 outline-none placeholder:text-neutral-600"
            />
          </div>
          <div className="flex-1 overflow-y-auto py-1">
            {threadsLoading && threads.length === 0 ? (
              <div className="flex items-center gap-2 px-3 py-2.5 text-xs text-neutral-500">
                <Loader2 size={12} className="shrink-0 animate-spin" />
                Loading sessions…
              </div>
            ) : filteredThreads.length === 0 ? (
              <div className="px-3 py-2.5 text-xs text-neutral-500">
                No session history.
              </div>
            ) : (
              filteredThreads.map((t) => renderThreadRow(t))
            )}
          </div>
        </div>

        {/* Thread + composer */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="hidden shrink-0 items-center justify-end border-b border-neutral-800 px-2 py-1 sm:flex">
            <button
              onClick={() => setShowDiff((v) => !v)}
              disabled={!(activeSessionId || activeThreadId)}
              className={`flex items-center gap-1 rounded-md border px-1.5 py-1 text-[10px] transition-colors disabled:opacity-40 cursor-pointer ${
                showDiff
                  ? "border-neutral-700 bg-neutral-800 text-white"
                  : "border-neutral-800 bg-neutral-900 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-200"
              }`}
              title="View files edited in this session"
            >
              <GitCompare size={12} />
              Changes
              {showDiff === false && sessionDiffs.length > 0 && (
                <span className="rounded bg-neutral-700 px-1 font-mono text-[9px] text-neutral-200">
                  {sessionDiffs.length}
                </span>
              )}
            </button>
          </div>
          <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            className="min-h-0 flex-1 select-text touch-auto space-y-3 overflow-y-auto overflow-x-hidden px-3 py-2.5"
          >
            {statusLoading && !running && !pending ? (
              <div className="flex h-full items-center justify-center gap-2 text-sm text-neutral-500">
                <Loader2 size={14} className="animate-spin" /> Checking server…
              </div>
            ) : !threadReady ? (
              <div className="flex h-full items-center justify-center text-sm text-neutral-500">
                {running
                  ? "New session — type a message below to start."
                  : "New session — type a message below to start it."}
              </div>
            ) : showDiff ? (
              <div className="space-y-4">
                {!isProxy && activeThreadId && checkpoints.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] text-neutral-500">
                      {checkpoints.length} checkpoint(s)
                    </div>
                    {checkpoints.map((cp) => (
                      <div
                        key={cp.id}
                        className="flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-900/60 px-2 py-1.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-neutral-200">{cp.label}</div>
                          <div className="font-mono text-[10px] text-neutral-500">
                            {relTime(Date.parse(cp.createdAt))} · {cp.commit.slice(0, 8)}
                          </div>
                        </div>
                        <button
                          onClick={() => void restoreCheckpoint(cp)}
                          disabled={harnessBusy}
                          className="shrink-0 rounded border border-neutral-700 px-1.5 py-0.5 text-[10px] text-neutral-300 hover:bg-neutral-800 hover:text-white disabled:opacity-40 cursor-pointer"
                        >
                          Restore
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <SessionDiff
                  diffs={sessionDiffs}
                  root={activeTask?.directory ?? projects.find((p) => p.id === projectId)?.directory}
                />
              </div>
            ) : loadingHistory && shownMessages.length === 0 ? (
              <div className="flex h-full items-center justify-center gap-2 text-sm text-neutral-500">
                <Loader2 size={14} className="animate-spin" /> Loading conversation…
              </div>
            ) : shownMessages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2.5 text-neutral-600">
                <MessageSquarePlus size={30} strokeWidth={1.5} />
                <p className="text-sm">New session — type a message below to start.</p>
              </div>
            ) : (
              <>
                {shownMessages.map((m) => {
                  const isAssistant = m.info.role !== "user";
                  const activityParts = turnActivity.get(m.info.id);
                  const hasContent = m.parts.some(
                    (p) =>
                      (p.type === "text" && p.text) ||
                      p.type === "file" ||
                      p.type === "compaction",
                  );
                  if (isAssistant && !activityParts && !hasContent && !m.info.error) {
                    return null;
                  }
                  return (
                    <MessageRow
                      key={m.info.id}
                      entry={m}
                      activityParts={activityParts}
                      hideActivity={isAssistant && !activityParts}
                    />
                  );
                })}
                {activeBusy ? (
                  <div className="flex items-center gap-2 text-xs text-neutral-500">
                    <Loader2 size={12} className="animate-spin" />{" "}
                    {aborting ? "stopping…" : sending ? "thinking…" : "working…"}
                    {turnStartMs != null && (
                      <span className="font-mono text-neutral-600">
                        {formatDuration(Math.max(0, now - turnStartMs))}
                      </span>
                    )}
                  </div>
                ) : lastDuration != null ? (
                  <div className="text-[11px] text-neutral-600">
                    done in {formatDuration(lastDuration)}
                  </div>
                ) : null}
              </>
            )}
          </div>

          {scrolledUp && (
            <button
              onClick={scrollToBottom}
              title="Scroll to bottom"
              className="absolute bottom-2 right-4 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-neutral-700 bg-neutral-800/90 text-neutral-300 shadow-lg transition-colors hover:bg-neutral-700 hover:text-white cursor-pointer"
            >
              <ArrowDown size={14} />
            </button>
          )}
          </div>

          {todos.length > 0 && (
            <details open className="shrink-0 border-t border-neutral-800 bg-neutral-900/95">
              <summary className="flex cursor-pointer select-none items-center gap-2 px-3 py-1.5 text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                <ListChecks size={13} className="shrink-0 text-sky-300" />
                Plan
                <span className="ml-auto font-mono text-[10px] normal-case tracking-normal text-neutral-500">
                  {todos.filter((t) => t.status === "completed").length}/{todos.length}
                </span>
              </summary>
              <ul className="max-h-44 space-y-1 overflow-y-auto px-3 pb-2">
                {todos.map((t, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs">
                    {t.status === "completed" ? (
                      <CheckCircle2 size={12} className="mt-0.5 shrink-0 text-emerald-300" />
                    ) : t.status === "in_progress" ? (
                      <Loader2 size={12} className="mt-0.5 shrink-0 animate-spin text-sky-300" />
                    ) : (
                      <Circle size={12} className="mt-0.5 shrink-0 text-neutral-600" />
                    )}
                    <span
                      className={
                        t.status === "completed" ? "text-neutral-500 line-through" : "text-neutral-200"
                      }
                    >
                      {t.content}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {caps.permissions && permission && (
            <div className="flex flex-wrap items-center gap-3 border-t border-neutral-800 bg-neutral-900/80 px-3 py-2">
              <span className="min-w-0 text-xs text-neutral-400">
                <span className="font-medium text-amber-300">Permission:</span>{" "}
                {permission.label}
                {permission.detail && (
                  <span className="ml-1 font-mono text-neutral-500">
                    {permission.detail}
                  </span>
                )}
              </span>
              <div className="ml-auto flex gap-1.5">
                <button
                  onClick={() => void replyPermission("once")}
                  className="inline-flex items-center justify-center rounded-lg bg-neutral-100 px-2.5 py-1.5 text-[11px] font-medium text-neutral-950 hover:bg-white cursor-pointer"
                >
                  Once
                </button>
                <button
                  onClick={() => void replyPermission("always")}
                  className="inline-flex items-center justify-center rounded-lg border border-neutral-800 bg-neutral-950/70 px-2.5 py-1.5 text-[11px] text-neutral-200 hover:bg-neutral-800 cursor-pointer"
                >
                  Always
                </button>
                <button
                  onClick={() => void replyPermission("reject")}
                  className="inline-flex items-center justify-center rounded-lg border border-neutral-800 bg-neutral-950/70 px-2.5 py-1.5 text-[11px] text-rose-300 hover:bg-neutral-800 cursor-pointer"
                >
                  Reject
                </button>
              </div>
            </div>
          )}

          {caps.questions && question && !permission && (
            <QuestionPanel
              key={question.requestID}
              question={question}
              onAnswer={(answers) => void replyQuestion(answers)}
            />
          )}

          <div className="shrink-0 bg-neutral-950/95 px-3 pb-3 pt-2">
            {notice && !error && (
              <div className="px-1 pb-1.5 text-xs text-neutral-500">{notice}</div>
            )}
            {error && (
              <div className="px-1 pb-1.5 text-xs text-rose-300">{error}</div>
            )}
            {files.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {files.map((f) => (
                  <span
                    key={f.id}
                    className="flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-900 py-1 pl-1 pr-1.5 text-[10px] text-neutral-300"
                  >
                    {f.mime.startsWith("image/") ? (
                      <img src={f.dataUrl} alt={f.name} className="h-6 w-6 rounded object-cover" />
                    ) : (
                      <FileText size={14} className="h-6 w-6 p-1 text-neutral-500" />
                    )}
                    <span className="max-w-32 truncate">{f.name}</span>
                    <button
                      onClick={() => setFiles((prev) => prev.filter((x) => x.id !== f.id))}
                      className="text-neutral-500 hover:text-rose-300 cursor-pointer"
                      title="Remove"
                    >
                      <X size={11} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            {showCompact && (isProxy ? activeSessionId && running : !!activeThreadId) && (
              <div className="mb-1.5 flex items-center justify-end px-0.5">
                <button
                  type="button"
                  onClick={() => void compact()}
                  disabled={activeBusy || activeCompacting || (isProxy && !selectedModel)}
                  title={
                    !isProxy
                      ? "Compact this conversation to free up context"
                      : ctxUsage?.pct != null && ctxUsage.limit
                        ? `Context ${ctxUsage.pct}% used (${formatTokens(ctxUsage.tokens)} / ${formatTokens(ctxUsage.limit)}) — click to compact`
                        : ctxUsage
                          ? `Context ${formatTokens(ctxUsage.tokens)} tokens — click to compact`
                          : "Compact context to free up space"
                  }
                  className="flex items-center gap-2 rounded-lg px-2 py-1 text-[10px] text-neutral-500 transition-colors hover:bg-neutral-800/60 hover:text-neutral-300 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
                >
                  {activeCompacting ? (
                    <>
                      <Loader2 size={11} className="shrink-0 animate-spin text-indigo-300" />
                      <span className="text-indigo-300">Compacting…</span>
                    </>
                  ) : (
                    <>
                      <Minimize2 size={11} className="shrink-0" />
                      {ctxUsage?.pct != null && (
                        <span className="flex h-1.5 w-14 items-center overflow-hidden rounded-full bg-neutral-800">
                          <span className={ctxBarClass} style={{ width: `${ctxUsage.pct}%` }} />
                        </span>
                      )}
                      <span className="font-mono">
                        {ctxUsage
                          ? ctxUsage.pct != null
                            ? `${ctxUsage.pct}%`
                            : `${formatTokens(ctxUsage.tokens)} tok`
                          : ""}
                      </span>
                      <span>Compact</span>
                    </>
                  )}
                </button>
              </div>
            )}
            <div className="relative">
              {cmdList.length > 0 && (
                <div className="absolute bottom-full left-0 z-10 mb-2 max-h-60 w-96 max-w-full overflow-y-auto rounded-xl border border-neutral-800 bg-neutral-950 shadow-2xl">
                  {cmdList.map((c, i) => (
                    <button
                      key={c.name}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applyCommand(c);
                      }}
                      className={`flex w-full items-baseline gap-2 px-2.5 py-1.5 text-left cursor-pointer ${
                        i === Math.min(cmdIdx, cmdList.length - 1)
                          ? "bg-neutral-800"
                          : "hover:bg-neutral-800/60"
                      }`}
                    >
                      <span className="shrink-0 font-mono text-sm text-neutral-100">
                        /{c.name}
                      </span>
                      {c.description && (
                        <span className="truncate text-xs text-neutral-500">
                          {c.description}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
              {mentionList.length > 0 && (
                <div className="absolute bottom-full left-0 z-10 mb-2 max-h-60 w-96 max-w-full overflow-y-auto rounded-xl border border-neutral-800 bg-neutral-950 shadow-2xl">
                  {mentionList.map((path, i) => (
                    <button
                      key={path}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applyMention(path);
                      }}
                      className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-left cursor-pointer ${
                        i === Math.min(fileIdx, mentionList.length - 1)
                          ? "bg-neutral-800"
                          : "hover:bg-neutral-800/60"
                      }`}
                    >
                      <FileText size={12} className="shrink-0 text-neutral-500" />
                      <span className="truncate font-mono text-xs text-neutral-100">{path}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="flex items-end gap-1.5 rounded-2xl border border-neutral-800 bg-neutral-900 p-1.5 shadow-lg transition-colors focus-within:border-neutral-700">
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={!showAttach || files.length >= MAX_FILES}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-200 disabled:opacity-40 cursor-pointer"
                  title={showAttach ? "Attach files" : `${HARNESS_LABELS[harness]} tidak mendukung lampiran`}
                >
                  <Plus size={17} />
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) void addFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
                <button
                  onClick={openModelPicker}
                  className="flex h-9 shrink-0 items-center gap-1 rounded-xl px-2 font-mono text-[11px] text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-200 cursor-pointer"
                  title={
                    draftPending
                      ? `Next message → ${HARNESS_LABELS[draftHarness]}${draftModel ? ` · ${draftModel.label}` : ""}`
                      : selectedModel
                        ? `Model: ${selectedModel.label}`
                        : "Select model"
                  }
                >
                  {modelsLoading ? (
                    <Loader2 size={13} className="shrink-0 animate-spin" />
                  ) : (
                    <Cpu size={13} className="shrink-0" />
                  )}
                  <span className="hidden max-w-28 truncate sm:inline">
                    {draftPending
                      ? `${HARNESS_LABELS[draftHarness]} →`
                      : selectedModel
                        ? selectedModel.name || selectedModel.label
                        : modelsLoading
                          ? "loading..."
                          : "model"}
                  </span>
                </button>
                {voicePreview.committed || voicePreview.tentative ? (
                  <div className="flex min-h-9 min-w-0 flex-1 items-start px-1.5 py-2 text-sm leading-normal">
                    <div className="max-h-32 w-full overflow-y-auto whitespace-pre-wrap break-words text-neutral-100">
                      {input.trim() ? <span>{input.trimEnd()} </span> : null}
                      {voicePreview.committed ? <span>{voicePreview.committed}</span> : null}
                      {voicePreview.committed && voicePreview.tentative ? " " : null}
                      {voicePreview.tentative ? (
                        <span className="italic text-neutral-500">{voicePreview.tentative}</span>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <textarea
                    ref={taRef}
                    rows={1}
                    value={input}
                    onChange={(e) => {
                      setInput(e.target.value);
                      setDismissed(false);
                      setMentionDismissed(false);
                      setCmdIdx(0);
                    }}
                    onKeyDown={handleKeyDown}
                    onPaste={(e) => {
                      if (showAttach && e.clipboardData.files.length > 0) {
                        e.preventDefault();
                        void addFiles(e.clipboardData.files);
                      }
                    }}
                    placeholder="Ask anything"
                    disabled={activeBusy}
                    className="min-h-9 flex-1 resize-none bg-transparent px-1.5 py-2 text-sm text-neutral-100 outline-none placeholder:text-xs placeholder:font-normal placeholder:text-neutral-600 disabled:opacity-50"
                  />
                )}
                {showPlanToggle && (
                  <button
                    type="button"
                    onClick={() => setMode(mode === "plan" ? "build" : "plan")}
                    aria-label={`${mode} mode`}
                    title={
                      mode === "plan"
                        ? "Plan mode — read-only (click for build)"
                        : "Build mode (click for plan)"
                    }
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                      mode === "plan"
                        ? "bg-sky-500/15 text-sky-300 hover:bg-sky-500/25"
                        : "bg-neutral-800 text-white hover:bg-neutral-700"
                    }`}
                  >
                    {MODES.map(
                      (m) =>
                        m.id === mode && <m.icon key={m.id} size={15} />,
                    )}
                  </button>
                )}
                <VoiceInlineButton
                  onText={handleVoiceSend}
                  onPreview={setVoicePreview}
                  onActiveChange={setVoiceActive}
                  finishSignal={voiceFinishSignal}
                  shortcutEvent="infinite-voice-toggle-agent"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-sky-300 cursor-pointer"
                  iconSize={15}
                />
                {activeBusy ? (
                  <button
                    onClick={() => void stop()}
                    disabled={aborting}
                    aria-busy={aborting}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 disabled:cursor-wait disabled:opacity-60 cursor-pointer"
                    title={aborting ? "Stopping…" : "Stop generating"}
                  >
                    {aborting ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Square size={14} />
                    )}
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      if (voiceActive) {
                        pendingVoiceSubmitRef.current = true;
                        setVoiceFinishSignal((n) => n + 1);
                        return;
                      }
                      void send();
                    }}
                    disabled={!voiceActive && !input.trim() && files.length === 0}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-neutral-950 hover:bg-white disabled:opacity-40 cursor-pointer"
                    title={voiceActive ? "Stop and send" : "Send"}
                  >
                    <ArrowUp size={17} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {showSessionPicker && (
        <SessionPicker
          sessions={filteredThreads.map(
            (t): PickableSession => ({
              id: t.id,
              title: t.title || "Untitled",
              busy: threadBusy(t),
              updated: Date.parse(t.updatedAt),
            }),
          )}
          loading={threadsLoading && threads.length === 0}
          selectedId={
            activeThreadId ??
            threads.find(
              (t) => HARNESS_PROTOCOLS[t.harnessId] === "proxy" && t.providerSessionId === activeSessionId,
            )?.id ??
            null
          }
          onSelect={(id) => {
            setShowSessionPicker(false);
            const t = threads.find((x) => x.id === id);
            if (t) void openThread(t);
          }}
          onNew={() => {
            setShowSessionPicker(false);
            void newThread();
          }}
          onDelete={(id) => void deleteThreadRow(id)}
          onRename={(id, title) => {
            const thread = threads.find((t) => t.id === id);
            if (thread) return commitRename(thread, title);
          }}
          onClose={() => setShowSessionPicker(false)}
        />
      )}

      {showPicker && (
        <ModelPicker
          models={pickerNeedsCatalog ? models : cliCatalog.models}
          loading={pickerNeedsCatalog ? modelsLoading : cliCatalog.loading}
          error={pickerNeedsCatalog ? catalogError : cliCatalog.error}
          selected={draftPending ? draftModel : selectedModel}
          selectedVariant={draftPending ? undefined : activeVariant}
          harness={draftHarness}
          onSelectHarness={handleSelectHarness}
          onSelectVariant={(variant) => {
            setSelectedVariant(variant);
            if (selectedModel) rememberModel(selectedModel.label, variant);
            setNotice(variant ? `Variant → ${variant}` : "Variant → default");
          }}
          onSelect={(m) => {
            markModelUsed(m.label);
            if (m.harnessId !== harness) {
              setDraftModel(m);
              setDraftHarness(m.harnessId);
              setNotice(`Next message: ${HARNESS_LABELS[m.harnessId]} · ${m.label}`);
              return;
            }
            setDraftHarness(harness);
            setDraftModel(null);
            setSelectedModel(m);
            setSelectedVariant(undefined);
            rememberModel(m.label);
            setNotice(`Model → ${m.label}`);
          }}
          onClose={() => setShowPicker(false)}
        />
      )}

    </div>
  );
}
