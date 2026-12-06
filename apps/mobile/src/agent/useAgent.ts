import { useCallback, useEffect, useRef, useState } from "react";
import EventSource from "react-native-sse";
import { opencodeApi } from "@/api/endpoints";
import {
  appendDeltaIn,
  buildModelCatalog,
  extractLastTodos,
  ocErrorMessage,
  ocErrorText,
  toQuestion,
  upsertInfoIn,
  upsertPartIn,
  type OcCommand,
  type OcFilePart,
  type OcMessageEntry,
  type OcModel,
  type OcPart,
  type OcPermission,
  type OcQuestion,
  type OcSession,
  type OcTodo,
  type PermissionReply,
} from "./opencode";
import { notify, shouldNotify } from "./notify";
import {
  getSelectedModel as getSavedModel,
  setSelectedModel as persistModel,
} from "./modelPrefs";
import { useAppStore } from "@/stores/useAppStore";

interface AgentEvent {
  type?: string;
  properties?: Record<string, unknown>;
}

function projectLabel(projectId: string | null): string {
  if (!projectId) return "OpenCode";
  return useAppStore.getState().projects.find((p) => p.id === projectId)?.name || "OpenCode";
}

function sessionLabel(sessions: OcSession[], sid: string): string {
  return sessions.find((s) => s.id === sid)?.title || "Sesi";
}

export function useAgent(projectId: string | null) {
  const [running, setRunning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
  const [sessions, setSessions] = useState<OcSession[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionBusy, setSessionBusy] = useState<Record<string, boolean>>({});
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<OcMessageEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [sendingFor, setSendingFor] = useState<string | null>(null);
  const [aborting, setAborting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [todos, setTodos] = useState<OcTodo[]>([]);
  const [permission, setPermission] = useState<OcPermission | null>(null);
  const [question, setQuestion] = useState<OcQuestion | null>(null);
  const [models, setModels] = useState<OcModel[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [selectedModel, setSelectedModel] = useState<OcModel | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<string | undefined>();
  const [commands, setCommands] = useState<OcCommand[]>([]);
  const [mode, setMode] = useState<"plan" | "build">("build");

  const projectRef = useRef(projectId);
  projectRef.current = projectId;
  const activeRef = useRef<string | null>(null);
  activeRef.current = activeSessionId;
  const sessionsRef = useRef<OcSession[]>([]);
  sessionsRef.current = sessions;
  const modelsRef = useRef<OcModel[]>([]);
  modelsRef.current = models;
  const selectedModelRef = useRef<OcModel | null>(null);
  selectedModelRef.current = selectedModel;
  const sendingForRef = useRef<string | null>(null);
  sendingForRef.current = sendingFor;
  const repairRef = useRef(false);
  const answeredRef = useRef<Set<string>>(new Set());
  const awaitingRef = useRef<Set<string>>(new Set());
  const permissionRef = useRef<OcPermission | null>(null);
  permissionRef.current = permission;
  const questionRef = useRef<OcQuestion | null>(null);
  questionRef.current = question;
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const markBusy = useCallback((sid: string, busy: boolean) => {
    setSessionBusy((prev) => {
      if (!!prev[sid] === busy) return prev;
      const next = { ...prev };
      if (busy) next[sid] = true;
      else delete next[sid];
      return next;
    });
  }, []);

  const fetchSessions = useCallback(async (pid: string) => {
    setSessionsLoading(true);
    try {
      const data = await opencodeApi.sessions(pid);
      if (projectRef.current !== pid) return;
      setSessions(Array.isArray(data) ? data : []);
    } catch (e) {
      if (projectRef.current === pid) setError(ocErrorText(e));
    } finally {
      if (projectRef.current === pid) setSessionsLoading(false);
    }
  }, []);

  const fetchStatus = useCallback(async (pid: string) => {
    try {
      const data = await opencodeApi.sessionStatus(pid);
      if (projectRef.current !== pid) return;
      const busy: Record<string, boolean> = {};
      for (const [sid, st] of Object.entries(data ?? {})) {
        if (st?.type && st.type !== "idle") busy[sid] = true;
      }
      setSessionBusy(busy);
    } catch {
      // reconciler only
    }
  }, []);

  const fetchMessages = useCallback(async (pid: string, sid: string) => {
    try {
      const data = await opencodeApi.messages(pid, sid);
      if (projectRef.current !== pid || activeRef.current !== sid) return;
      setMessages(Array.isArray(data) ? data : []);
    } catch (e) {
      if (projectRef.current === pid && activeRef.current === sid) {
        setError(ocErrorText(e));
      }
    }
  }, []);

  const findFiles = useCallback(
    (query: string): Promise<string[]> =>
      projectId ? opencodeApi.findFiles(projectId, query) : Promise.resolve([]),
    [projectId],
  );

  const startServer = useCallback(async () => {
    const pid = projectRef.current;
    if (!pid) return false;
    setStarting(true);
    setError(null);
    try {
      const res = await opencodeApi.start(pid);
      if (projectRef.current === pid) setRunning(Boolean(res.running));
      return Boolean(res.running);
    } catch (e) {
      if (projectRef.current === pid) setError(ocErrorText(e));
      return false;
    } finally {
      setStarting(false);
    }
  }, []);

  // Manual retry for a stuck/errored agent (e.g. a transient "Network request
  // failed"): re-check status, then refetch sessions/history or restart serve.
  const refresh = useCallback(async () => {
    const pid = projectRef.current;
    if (!pid) return;
    setError(null);
    try {
      const st = await opencodeApi.status(pid);
      if (projectRef.current !== pid) return;
      const isRunning = Boolean(st?.running);
      setRunning(isRunning);
      if (isRunning) {
        await fetchSessions(pid);
        void fetchStatus(pid);
        const sid = activeRef.current;
        if (sid) void fetchMessages(pid, sid);
      } else {
        await startServer();
      }
    } catch (e) {
      if (projectRef.current === pid) setError(ocErrorText(e));
    }
  }, [fetchSessions, fetchStatus, fetchMessages, startServer]);

  const selectSession = useCallback((id: string) => {
    repairRef.current = false;
    activeRef.current = id;
    setActiveSessionId(id);
    setMessages([]);
    setTodos([]);
    const sessionModel = sessionsRef.current.find((s) => s.id === id)?.model;
    if (sessionModel?.providerID && sessionModel.id) {
      const match = modelsRef.current.find(
        (m) =>
          m.providerID === sessionModel.providerID &&
          m.modelID === sessionModel.id,
      );
      if (match) setSelectedModel(match);
      setSelectedVariant(sessionModel.variant);
      const pid = projectRef.current;
      if (pid) void persistModel(pid, match?.label ?? `${sessionModel.providerID}/${sessionModel.id}`, sessionModel.variant);
    }
  }, []);

  const createSession = useCallback(async (): Promise<OcSession | null> => {
    const pid = projectRef.current;
    if (!pid) return null;
    try {
      const session = await opencodeApi.createSession(pid);
      if (projectRef.current !== pid) return null;
      setSessions((prev) => [session, ...prev.filter((s) => s.id !== session.id)]);
      selectSession(session.id);
      return session;
    } catch (e) {
      setError(ocErrorText(e));
      return null;
    }
  }, [selectSession]);

  const deleteSession = useCallback(async (id: string) => {
    const pid = projectRef.current;
    if (!pid) return;
    try {
      await opencodeApi.deleteSession(pid, id);
      const rest = sessionsRef.current.filter((s) => s.id !== id);
      setSessions(rest);
      if (activeRef.current === id) {
        const next = rest[0]?.id ?? null;
        activeRef.current = next;
        setActiveSessionId(next);
        setMessages([]);
      }
    } catch (e) {
      setError(ocErrorText(e));
    }
  }, []);

  const chooseModel = useCallback((m: OcModel) => {
    setSelectedModel(m);
    setSelectedVariant(undefined);
    const pid = projectRef.current;
    if (pid) void persistModel(pid, m.label);
  }, []);

  const chooseVariant = useCallback((variant?: string) => {
    setSelectedVariant(variant);
    const pid = projectRef.current;
    const label = selectedModelRef.current?.label;
    if (pid && label) void persistModel(pid, label, variant);
  }, []);

  const send = useCallback(
    async (raw: string, mentionParts: OcFilePart[] = []) => {
      const pid = projectRef.current;
      const text = raw.trim();
      if (!pid || (!text && mentionParts.length === 0)) return;
      if (!running) {
        const ok = await startServer();
        if (!ok) return;
      }
      let sid = activeRef.current;
      if (!sid) {
        const created = await createSession();
        if (!created) return;
        sid = created.id;
      }
      if (!sid || sendingForRef.current === sid) return;

      const variant =
        selectedVariant && selectedModel?.variants?.includes(selectedVariant)
          ? selectedVariant
          : undefined;
      const slash = text
        ? /^\/([A-Za-z0-9][\w.:-]*)(?:\s+([\s\S]*))?$/.exec(text)
        : null;
      const cmd = slash ? commands.find((c) => c.name === slash[1]) : undefined;

      const optimisticId = `optimistic-${Date.now()}`;
      const optimistic: OcMessageEntry = {
        info: { id: optimisticId, role: "user", time: { created: Date.now() } },
        parts: [
          ...mentionParts.map((m, i) => ({ ...m, id: `${optimisticId}-m${i}` })),
          ...(text ? [{ id: `${optimisticId}-p`, type: "text", text }] : []),
        ],
      };
      setMessages((prev) => [...prev, optimistic]);
      sendingForRef.current = sid;
      setSendingFor(sid);
      setError(null);
      markBusy(sid, true);
      awaitingRef.current.add(sid);

      const sameSession = () =>
        projectRef.current === pid && activeRef.current === sid;
      try {
        if (cmd) {
          await opencodeApi.sendCommand(pid, sid, {
            command: cmd.name,
            arguments: slash?.[2]?.trim() ?? "",
            ...(selectedModel ? { model: selectedModel.label } : {}),
            ...(variant ? { variant } : {}),
          });
        } else {
          const res = await opencodeApi.sendMessage(pid, sid, {
            parts: [
              ...mentionParts,
              ...(text ? [{ type: "text", text }] : []),
            ],
            agent: mode,
            ...(selectedModel
              ? {
                  model: {
                    providerID: selectedModel.providerID,
                    modelID: selectedModel.modelID,
                  },
                }
              : {}),
            ...(variant ? { variant } : {}),
          });
          if (sameSession()) {
            setMessages((prev) => [
              ...prev.filter(
                (m) => m.info.id !== optimisticId && m.info.id !== res.info.id,
              ),
              res,
            ]);
          }
        }
      } catch (e) {
        if (sameSession()) {
          setMessages((prev) => prev.filter((m) => m.info.id !== optimisticId));
          setError(ocErrorText(e));
        }
        markBusy(sid, false);
      } finally {
        if (sendingForRef.current === sid) sendingForRef.current = null;
        setSendingFor((prev) => (prev === sid ? null : prev));
        if (sameSession()) void fetchMessages(pid, sid);
      }
    },
    [
      running,
      startServer,
      createSession,
      markBusy,
      fetchMessages,
      commands,
      selectedModel,
      selectedVariant,
      mode,
    ],
  );

  const stop = useCallback(async () => {
    const pid = projectRef.current;
    const sid = activeRef.current;
    if (!pid || !sid) return;
    setAborting(true);
    try {
      await opencodeApi.abort(pid, sid);
    } catch {
      // session.idle reconciles
    } finally {
      setAborting(false);
    }
  }, []);

  const replyPermission = useCallback(async (reply: PermissionReply) => {
    const pid = projectRef.current;
    const req = permissionRef.current;
    if (!pid || !req) return;
    setPermission(null);
    try {
      await opencodeApi.replyPermission(pid, req.requestID, reply);
    } catch (e) {
      setError(ocErrorText(e));
    }
    const sid = activeRef.current;
    if (sid) void fetchMessages(pid, sid);
  }, [fetchMessages]);

  const replyQuestion = useCallback(async (answers: string[][]) => {
    const pid = projectRef.current;
    const req = questionRef.current;
    if (!pid || !req) return;
    answeredRef.current.add(req.requestID);
    setQuestion(null);
    try {
      await opencodeApi.replyQuestion(pid, req.requestID, answers);
    } catch (e) {
      setError(ocErrorText(e));
    }
    const sid = activeRef.current;
    if (sid) void fetchMessages(pid, sid);
  }, [fetchMessages]);

  // Project switch: reset everything and make sure opencode serve is up.
  useEffect(() => {
    setRunning(false);
    setStarting(false);
    setStatusLoading(false);
    setSessionBusy({});
    setActiveSessionId(null);
    setMessages([]);
    sendingForRef.current = null;
    setSendingFor(null);
    setError(null);
    setTodos([]);
    setPermission(null);
    setQuestion(null);
    setSelectedModel(null);
    setSelectedVariant(undefined);
    repairRef.current = false;
    answeredRef.current.clear();
    awaitingRef.current.clear();

    if (!projectId) return;
    let cancelled = false;
    setStatusLoading(true);
    void (async () => {
      try {
        const st = await opencodeApi.status(projectId);
        if (cancelled) return;
        if (st?.running) {
          setRunning(true);
        } else {
          setStarting(true);
          const res = await opencodeApi.start(projectId);
          if (!cancelled) setRunning(Boolean(res.running));
        }
      } catch (e) {
        if (!cancelled) setError(ocErrorText(e));
      } finally {
        if (!cancelled) {
          setStatusLoading(false);
          setStarting(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  // Keep the selected session valid as the list changes.
  useEffect(() => {
    if (!running) return;
    setActiveSessionId((prev) =>
      prev && sessions.some((s) => s.id === prev) ? prev : sessions[0]?.id ?? null,
    );
  }, [running, sessions]);

  // Initial load + reload whenever the selected session changes.
  useEffect(() => {
    if (!projectId || !running) return;
    void fetchSessions(projectId);
    void fetchStatus(projectId);
  }, [projectId, running, fetchSessions, fetchStatus]);

  useEffect(() => {
    if (!projectId || !running || !activeSessionId) return;
    let live = true;
    setLoadingHistory(true);
    void fetchMessages(projectId, activeSessionId).finally(() => {
      if (live) setLoadingHistory(false);
    });
    return () => {
      live = false;
    };
  }, [projectId, running, activeSessionId, fetchMessages]);

  // Rebuild plan progress from history (SSE todo.updated may have been missed).
  useEffect(() => {
    const t = extractLastTodos(messages);
    if (t) setTodos(t);
  }, [messages]);

  // Model catalog + slash commands for the running server.
  useEffect(() => {
    if (!projectId || !running) {
      setModels([]);
      setCommands([]);
      setModelsLoading(false);
      return;
    }
    let live = true;
    setModelsLoading(true);
    opencodeApi
      .providers(projectId)
      .then((catalog) => {
        if (live) setModels(buildModelCatalog(catalog));
      })
      .catch(() => {
        if (live) setModels([]);
      })
      .finally(() => {
        if (live) setModelsLoading(false);
      });
    opencodeApi
      .commands(projectId)
      .then((c) => {
        if (live) setCommands(Array.isArray(c) ? c : []);
      })
      .catch(() => {
        if (live) setCommands([]);
      });
    return () => {
      live = false;
    };
  }, [projectId, running]);

  useEffect(() => {
    if (selectedModel || models.length === 0 || !projectId) return;
    let live = true;
    void getSavedModel(projectId).then((saved) => {
      if (!live) return;
      const savedModel = saved ? models.find((m) => m.label === saved.label) : undefined;
      const def = savedModel ?? models.find((m) => m.isDefault) ?? models[0];
      setSelectedModel(def ?? null);
      if (savedModel && saved?.variant && savedModel.variants?.includes(saved.variant)) {
        setSelectedVariant(saved.variant);
      }
    });
    return () => {
      live = false;
    };
  }, [models, selectedModel, projectId]);

  // SSE: fold events into local state, reconcile on idle, reconnect on drop.
  useEffect(() => {
    if (!projectId || !running) return;
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let closed = false;

    const refetch = () => {
      const sid = activeRef.current;
      if (sid) void fetchMessages(projectId, sid);
    };
    const scheduleRefetch = (delay: number) => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(refetch, delay);
    };

    const handle = (raw: string | null) => {
      if (!raw) return;
      let data: AgentEvent;
      try {
        data = JSON.parse(raw) as AgentEvent;
      } catch {
        return;
      }
      const type = data.type ?? "";
      const props = data.properties ?? {};
      const sid = String(props.sessionID ?? "");
      const isActive = !!sid && sid === activeRef.current;

      if (type === "message.part.updated" && isActive) {
        const part = props.part as OcPart | undefined;
        const mid = String(props.messageID ?? part?.messageID ?? "");
        if (part?.id && mid) {
          setMessages((prev) => upsertPartIn(prev, mid, part));
        } else {
          scheduleRefetch(1000);
        }
      } else if (type === "message.part.delta" && isActive) {
        const messageID = String(props.messageID ?? "");
        const partID = String(props.partID ?? "");
        const delta = typeof props.delta === "string" ? props.delta : "";
        const field = String(props.field ?? "text");
        if (repairRef.current) {
          scheduleRefetch(1000);
        } else if (messageID && partID && delta) {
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
        const info = props.info as OcMessageEntry["info"] | undefined;
        if (info?.id) setMessages((prev) => upsertInfoIn(prev, info));
      } else if (type === "session.status") {
        if (sid) {
          const st = props.status as { type?: string } | undefined;
          markBusy(sid, Boolean(st?.type && st.type !== "idle"));
        }
      } else if (type === "session.idle") {
        const wasAwaiting = !!sid && awaitingRef.current.delete(sid);
        if (sid) markBusy(sid, false);
        if (wasAwaiting && shouldNotify()) {
          void notify(
            projectLabel(projectId),
            `${sessionLabel(sessionsRef.current, sid)} — selesai`,
            { projectId: projectId ?? undefined, sessionId: sid },
          );
        }
        if (isActive) {
          if (sendingForRef.current === sid) sendingForRef.current = null;
          setSendingFor((prev) => (prev === sid ? null : prev));
          repairRef.current = false;
          refetch();
          void fetchSessions(projectId);
        }
      } else if (type === "session.error") {
        const wasAwaiting = !!sid && awaitingRef.current.delete(sid);
        if (sid) markBusy(sid, false);
        if (wasAwaiting && shouldNotify()) {
          void notify(
            projectLabel(projectId),
            `${sessionLabel(sessionsRef.current, sid)} — gagal: ${ocErrorMessage(props.error) || "berhenti"}`,
            { projectId: projectId ?? undefined, sessionId: sid },
          );
        }
        if (isActive) {
          if (sendingForRef.current === sid) sendingForRef.current = null;
          setSendingFor((prev) => (prev === sid ? null : prev));
          const msg = ocErrorMessage(props.error);
          if (msg) setError(msg);
          refetch();
        }
      } else if (type === "todo.updated" && isActive) {
        const t = props.todos;
        if (Array.isArray(t)) setTodos(t as OcTodo[]);
      } else if (
        type === "permission.asked" ||
        type === "permission.v2.asked" ||
        type === "permission.updated"
      ) {
        if (props.id) {
          const patterns = [props.patterns, props.resources].flatMap((x) =>
            Array.isArray(x) ? x.map(String) : [],
          );
          const label = String(props.permission ?? props.action ?? "permission");
          const detail = patterns.join(" ");
          setPermission({
            requestID: String(props.id),
            sessionID: String(props.sessionID ?? ""),
            label,
            detail,
          });
          if (shouldNotify()) {
            const psid = String(props.sessionID ?? "");
            void notify(
              projectLabel(projectId),
              `${sessionLabel(sessionsRef.current, psid)} — butuh izin: ${`${label} ${detail}`.trim()}`,
              { projectId: projectId ?? undefined, sessionId: psid || undefined },
            );
          }
        }
      } else if (type === "permission.replied" || type === "permission.v2.replied") {
        setPermission(null);
      } else if (type === "question.asked" || type === "question.v2.asked") {
        const q = toQuestion(props);
        if (q) {
          setQuestion(q);
          if (shouldNotify()) {
            void notify(
              projectLabel(projectId),
              `${sessionLabel(sessionsRef.current, q.sessionID)} — ${q.questions[0]?.question || q.questions[0]?.header || "Ada pertanyaan"}`,
              { projectId: projectId ?? undefined, sessionId: q.sessionID },
            );
          }
        }
      } else if (
        type === "question.replied" ||
        type === "question.rejected" ||
        type === "question.v2.replied" ||
        type === "question.v2.rejected"
      ) {
        setQuestion(null);
      }
    };

    const connect = () => {
      if (closed) return;
      es = new EventSource(opencodeApi.eventUrl(projectId));
      es.addEventListener("message", (ev) => handle(ev.data));
      es.addEventListener("error", () => {
        es?.close();
        if (!closed) retry = setTimeout(connect, 3000);
      });
    };

    connect();
    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      es?.close();
    };
  }, [projectId, running, fetchMessages, fetchSessions, markBusy]);

  // Pending questions asked before the stream connected (or across a gap).
  useEffect(() => {
    if (!projectId || !running) return;
    let stopped = false;
    const tick = async () => {
      try {
        const list = await opencodeApi.questions(projectId);
        if (stopped || !Array.isArray(list) || list.length === 0) return;
        const q = toQuestion(list[0]);
        if (q && !answeredRef.current.has(q.requestID)) {
          setQuestion((prev) => prev ?? q);
        }
      } catch {
        // serve may be restarting
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), 5000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [projectId, running]);

  const sending = sendingFor !== null && sendingFor === activeSessionId;
  const activeBusy =
    sending || (activeSessionId !== null && !!sessionBusy[activeSessionId]);

  // Reconcile server truth while busy in case session.idle was missed.
  useEffect(() => {
    if (!projectId || !running || !activeBusy) return;
    const timer = setInterval(() => void fetchStatus(projectId), 4000);
    return () => clearInterval(timer);
  }, [projectId, running, activeBusy, fetchStatus]);

  return {
    running,
    starting,
    statusLoading,
    sessions,
    sessionsLoading,
    sessionBusy,
    activeSessionId,
    messages,
    loadingHistory,
    activeBusy,
    sending,
    aborting,
    error,
    todos,
    permission,
    question,
    models,
    modelsLoading,
    selectedModel,
    selectedVariant,
    commands,
    mode,
    startServer,
    refresh,
    fetchSessions,
    selectSession,
    createSession,
    deleteSession,
    send,
    stop,
    replyPermission,
    replyQuestion,
    dismissQuestion: () => setQuestion(null),
    setMode,
    chooseModel,
    chooseVariant,
    findFiles,
  };
}