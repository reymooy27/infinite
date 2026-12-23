import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import EventSource from "react-native-sse";
import { opencodeApi, type HistorySessionHit } from "@/api/endpoints";
import { ApiError } from "@/api/client";
import {
  appendDeltaIn,
  buildModelCatalog,
  contextUsed,
  extractLastTodos,
  isSummarizing,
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
import {
  getCachedCatalog,
  getCachedCommands,
  getSelectedModel as getSavedModel,
  setCachedCatalog,
  setCachedCommands,
  setSelectedModel as persistModel,
} from "./modelPrefs";
import { clearAttention } from "./attention";
interface AgentEvent {
  type?: string;
  properties?: Record<string, unknown>;
}

function historyToSession(h: HistorySessionHit): OcSession {
  let model: OcSession["model"];
  if (h.model) {
    try {
      const m = JSON.parse(h.model) as { id?: string; providerID?: string; variant?: string };
      model = { id: m.id, providerID: m.providerID, variant: m.variant };
    } catch {
      model = undefined;
    }
  }
  return {
    id: h.id,
    title: h.title ?? undefined,
    time: { created: h.created ?? undefined, updated: h.updated ?? undefined },
    model,
  };
}

export function useAgent(projectId: string | null) {
  const [running, setRunning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
  const [sessions, setSessions] = useState<OcSession[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [searchHits, setSearchHits] = useState<Array<OcSession & { snippet?: string | null }>>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [sessionBusy, setSessionBusy] = useState<Record<string, boolean>>({});
  const [compacting, setCompacting] = useState<Record<string, boolean>>({});
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<OcMessageEntry[]>([]);
  const [pending, setPending] = useState<OcMessageEntry | null>(null);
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
  const [reloadKey, setReloadKey] = useState(0);
  const [fgTick, setFgTick] = useState(0);
  const contextRef = useRef<{
    tokens: number;
    limit: number;
    pct: number | null;
  } | null>(null);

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
  const draftRef = useRef(false);
  const answeredRef = useRef<Set<string>>(new Set());
  const permissionRef = useRef<OcPermission | null>(null);
  permissionRef.current = permission;
  const questionRef = useRef<OcQuestion | null>(null);
  questionRef.current = question;
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messagesRef = useRef<OcMessageEntry[]>([]);
  messagesRef.current = messages;
  const pendingBaseRef = useRef<Set<string>>(new Set());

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

  const fetchSessions = useCallback(async (pid: string) => {
    setSessionsLoading(true);
    try {
      const data = await opencodeApi.sessions(pid);
      if (projectRef.current !== pid) return;
      setSessions(Array.isArray(data) ? data : []);
    } catch {
      try {
        const hist = await opencodeApi.historySessions(pid);
        if (projectRef.current !== pid) return;
        setSessions((hist.sessions ?? []).map(historyToSession));
      } catch (e) {
        if (projectRef.current === pid) setError(ocErrorText(e));
      }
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
      const sid = activeRef.current;
      if (sid && !busy[sid] && sendingForRef.current === sid) {
        sendingForRef.current = null;
        setSendingFor((prev) => (prev === sid ? null : prev));
      }
    } catch (e) {
      if (
        e instanceof ApiError &&
        (e.status === 409 || e.status === 502) &&
        projectRef.current === pid
      ) {
        setSessionBusy({});
        sendingForRef.current = null;
        setSendingFor(null);
      }
    }
  }, []);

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

  const fetchMessages = useCallback(async (pid: string, sid: string) => {
    try {
      const data = await opencodeApi.messages(pid, sid);
      if (projectRef.current !== pid || activeRef.current !== sid) return;
      const list = Array.isArray(data) ? data : [];
      noteEcho(list);
      setMessages(list);
    } catch {
      try {
        const data = await opencodeApi.historyMessages(pid, sid);
        if (projectRef.current !== pid || activeRef.current !== sid) return;
        const list = Array.isArray(data) ? data : [];
        noteEcho(list);
        setMessages(list);
      } catch (e) {
        if (projectRef.current === pid && activeRef.current === sid) {
          setError(ocErrorText(e));
        }
      }
    }
  }, [noteEcho]);

  const searchSessions = useCallback(async (q: string) => {
    const pid = projectRef.current;
    if (!pid) return;
    const text = q.trim();
    if (text.length < 2) {
      setSearchHits([]);
      return;
    }
    setSearchLoading(true);
    try {
      const data = await opencodeApi.historySessions(pid, text);
      if (projectRef.current !== pid) return;
      setSearchHits(
        (data.sessions ?? []).map((h) => ({ ...historyToSession(h), snippet: h.snippet })),
      );
    } catch {
      setSearchHits([]);
    } finally {
      if (projectRef.current === pid) setSearchLoading(false);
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

  // After idle-release the serve is down but `running` can lag a few seconds;
  // a proxied call then answers 409/502 — start it and retry once.
  const withRestart = useCallback(
    async <T,>(run: () => Promise<T>): Promise<T> => {
      try {
        return await run();
      } catch (e) {
        if (
          e instanceof ApiError &&
          (e.status === 409 || e.status === 502) &&
          (await startServer())
        ) {
          return await run();
        }
        throw e;
      }
    },
    [startServer],
  );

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
        setSessionBusy({});
        sendingForRef.current = null;
        setSendingFor(null);
        await startServer();
      }
    } catch (e) {
      if (projectRef.current === pid) setError(ocErrorText(e));
    }
  }, [fetchSessions, fetchStatus, fetchMessages, startServer]);

  const selectSession = useCallback((id: string, keepPending = false) => {
    const same = activeRef.current === id;
    draftRef.current = false;
    repairRef.current = false;
    activeRef.current = id;
    setActiveSessionId(id);
    setMessages([]);
    if (same) setReloadKey((n) => n + 1);
    if (!keepPending) setPending(null);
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
      const session = await withRestart(() => opencodeApi.createSession(pid));
      if (projectRef.current !== pid) return null;
      setSessions((prev) => [session, ...prev.filter((s) => s.id !== session.id)]);
      selectSession(session.id, true);
      return session;
    } catch (e) {
      setError(ocErrorText(e));
      return null;
    }
  }, [selectSession, withRestart]);

  // Local-only draft; the server session is created on first send so empty
  // drafts never hit history.
  const newSession = useCallback(() => {
    draftRef.current = true;
    repairRef.current = false;
    activeRef.current = null;
    setActiveSessionId(null);
    setMessages([]);
    setPending(null);
    setTodos([]);
    setError(null);
    setPermission(null);
    setQuestion(null);
  }, []);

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
        setPending(null);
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

      const optimisticId = `optimistic-${Date.now()}`;
      const optimistic: OcMessageEntry = {
        info: { id: optimisticId, role: "user", time: { created: Date.now() } },
        parts: [
          ...mentionParts.map((m, i) => ({ ...m, id: `${optimisticId}-m${i}` })),
          ...(text ? [{ id: `${optimisticId}-p`, type: "text", text }] : []),
        ],
      };
      // Paint the user's turn right away; the serve boot / session create
      // happens behind it instead of blocking the thread with a spinner.
      pendingBaseRef.current = new Set(
        messagesRef.current.filter((m) => m.info.role === "user").map((m) => m.info.id),
      );
      setPending(optimistic);
      setError(null);

      if (!running) {
        const ok = await startServer();
        if (!ok) {
          setPending(null);
          return;
        }
      }
      let sid = activeRef.current;
      if (!sid) {
        const created = await createSession();
        if (!created) {
          setPending(null);
          return;
        }
        sid = created.id;
      }
      if (!sid || sendingForRef.current === sid) {
        setPending(null);
        return;
      }

      const variant =
        selectedVariant && selectedModel?.variants?.includes(selectedVariant)
          ? selectedVariant
          : undefined;
      const slash = text
        ? /^\/([A-Za-z0-9][\w.:-]*)(?:\s+([\s\S]*))?$/.exec(text)
        : null;
      const cmd = slash ? commands.find((c) => c.name === slash[1]) : undefined;

      sendingForRef.current = sid;
      setSendingFor(sid);
      markBusy(sid, true);

      const sameSession = () =>
        projectRef.current === pid && activeRef.current === sid;
      const settlePending = () => {
        if (sameSession()) setPending(null);
      };
      const deliver = async () => {
        if (cmd) {
          await opencodeApi.sendCommand(pid, sid, {
            command: cmd.name,
            arguments: slash?.[2]?.trim() ?? "",
            ...(selectedModel ? { model: selectedModel.label } : {}),
            ...(variant ? { variant } : {}),
          });
          settlePending();
          return;
        }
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
            ...prev.filter((m) => m.info.id !== res.info.id),
            res,
          ]);
          setPending(null);
        }
      };
      try {
        await withRestart(deliver);
      } catch (e) {
        if (sameSession()) {
          setPending(null);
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
      withRestart,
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

  const compact = useCallback(async () => {
    const pid = projectRef.current;
    const sid = activeRef.current;
    const model = selectedModelRef.current;
    if (!pid || !sid || !model) return;
    markCompacting(sid, true);
    try {
      await withRestart(() =>
        opencodeApi.summarize(pid, sid, {
          providerID: model.providerID,
          modelID: model.modelID,
        }),
      );
    } catch (e) {
      markCompacting(sid, false);
      setError(ocErrorText(e));
    }
  }, [withRestart, markCompacting]);

  const replyPermission = useCallback(async (reply: PermissionReply) => {
    const pid = projectRef.current;
    const req = permissionRef.current;
    if (!pid || !req) return;
    setPermission(null);
    clearAttention(req.sessionID);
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
    clearAttention(req.sessionID);
    try {
      await opencodeApi.replyQuestion(pid, req.requestID, answers);
    } catch (e) {
      setError(ocErrorText(e));
    }
    const sid = activeRef.current;
    if (sid) void fetchMessages(pid, sid);
  }, [fetchMessages]);

  // Project switch: reset everything, then reflect the serve status. The serve
  // is not auto-started — history loads from opencode's store until the user
  // sends a message (or taps Start server).
  useEffect(() => {
    setRunning(false);
    setStarting(false);
    setStatusLoading(false);
    setSessionBusy({});
    setCompacting({});
    setActiveSessionId(null);
    setMessages([]);
    setPending(null);
    sendingForRef.current = null;
    setSendingFor(null);
    setError(null);
    setTodos([]);
    setPermission(null);
    setQuestion(null);
    setSelectedModel(null);
    setSelectedVariant(undefined);
    repairRef.current = false;
    draftRef.current = false;
    answeredRef.current.clear();

    if (!projectId) return;
    let cancelled = false;
    setStatusLoading(true);
    void (async () => {
      try {
        const st = await opencodeApi.status(projectId);
        if (!cancelled) setRunning(Boolean(st?.running));
      } catch {
        // leave stopped; history still loads from the store
      } finally {
        if (!cancelled) setStatusLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      setFgTick((n) => n + 1);
      const pid = projectRef.current;
      if (!pid) return;
      void opencodeApi
        .status(pid)
        .then((st) => {
          if (projectRef.current === pid) setRunning(Boolean(st?.running));
        })
        .catch(() => {});
    });
    return () => sub.remove();
  }, []);

  // Keep the selected session valid as the list changes.
  useEffect(() => {
    if (draftRef.current) return;
    setActiveSessionId((prev) =>
      prev && sessions.some((s) => s.id === prev) ? prev : sessions[0]?.id ?? null,
    );
  }, [sessions]);

  // Initial load + reload whenever the selected session changes.
  useEffect(() => {
    if (!projectId || !running) return;
    void fetchSessions(projectId);
    void fetchStatus(projectId);
  }, [projectId, running, fetchSessions, fetchStatus, fgTick]);

  useEffect(() => {
    if (!projectId || running) return;
    void fetchSessions(projectId);
  }, [projectId, running, fetchSessions, fgTick]);

  useEffect(() => {
    if (!projectId || !activeSessionId) return;
    let live = true;
    setLoadingHistory(true);
    void fetchMessages(projectId, activeSessionId).finally(() => {
      if (live) setLoadingHistory(false);
    });
    return () => {
      live = false;
    };
  }, [projectId, running, activeSessionId, fetchMessages, reloadKey, fgTick]);

  // Rebuild plan progress from history (SSE todo.updated may have been missed).
  useEffect(() => {
    const t = extractLastTodos(messages);
    if (t) setTodos(t);
  }, [messages]);

  // Model catalog + slash commands for the running server. While it is down the
  // picker falls back to the last cached catalog so it stays usable.
  useEffect(() => {
    if (!projectId || !running) {
      setModelsLoading(false);
      let live = true;
      void getCachedCatalog().then((m) => {
        if (live) setModels(m);
      });
      void getCachedCommands().then((c) => {
        if (live) setCommands(c);
      });
      return () => {
        live = false;
      };
    }
    let live = true;
    setModelsLoading(true);
    opencodeApi
      .providers(projectId)
      .then((catalog) => {
        if (!live) return;
        const built = buildModelCatalog(catalog);
        setModels(built);
        if (built.length > 0) void setCachedCatalog(built);
      })
      .catch(() => {
        if (!live) return;
        void getCachedCatalog().then((m) => {
          if (live) setModels(m);
        });
      })
      .finally(() => {
        if (live) setModelsLoading(false);
      });
    opencodeApi
      .commands(projectId)
      .then((c) => {
        if (!live) return;
        const list = Array.isArray(c) ? c : [];
        setCommands(list);
        if (list.length > 0)
          void setCachedCommands(list.map((cm) => ({ name: cm.name, description: cm.description })));
      })
      .catch(() => {
        if (!live) return;
        void getCachedCommands().then((c) => {
          if (live) setCommands(c);
        });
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
        if (info?.id) {
          if (info.role === "user" && !info.id.startsWith("optimistic-")) setPending(null);
          setMessages((prev) => upsertInfoIn(prev, info));
        }
      } else if (type === "session.status") {
        if (sid) {
          const st = props.status as { type?: string } | undefined;
          markBusy(sid, Boolean(st?.type && st.type !== "idle"));
        }
      } else if (type === "session.compacted") {
        if (sid) markCompacting(sid, false);
        if (isActive) {
          refetch();
          void fetchSessions(projectId);
        }
      } else if (type === "session.idle") {
        if (sid) {
          markBusy(sid, false);
          markCompacting(sid, false);
        }
        if (isActive) {
          if (sendingForRef.current === sid) sendingForRef.current = null;
          setSendingFor((prev) => (prev === sid ? null : prev));
          repairRef.current = false;
          setPending(null);
          refetch();
          void fetchSessions(projectId);
        }
      } else if (type === "session.error") {
        if (sid) {
          markBusy(sid, false);
          markCompacting(sid, false);
        }
        if (isActive) {
          if (sendingForRef.current === sid) sendingForRef.current = null;
          setSendingFor((prev) => (prev === sid ? null : prev));
          const msg = ocErrorMessage(props.error);
          if (msg) setError(msg);
          setPending(null);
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
        }
      } else if (type === "permission.replied" || type === "permission.v2.replied") {
        setPermission(null);
      } else if (type === "question.asked" || type === "question.v2.asked") {
        const q = toQuestion(props);
        if (q) setQuestion(q);
      } else if (
        type === "question.replied" ||
        type === "question.rejected" ||
        type === "question.v2.replied" ||
        type === "question.v2.rejected"
      ) {
        setQuestion(null);
      }
    };

    let everOpened = false;
    const connect = () => {
      if (closed) return;
      es = new EventSource(opencodeApi.eventUrl(projectId));
      es.addEventListener("open", () => {
        if (everOpened) {
          refetch();
          void fetchStatus(projectId);
        } else {
          everOpened = true;
        }
      });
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
  }, [projectId, running, fetchMessages, fetchSessions, fetchStatus, markBusy, markCompacting, fgTick]);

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

  const activeCompacting =
    (activeSessionId !== null && !!compacting[activeSessionId]) || isSummarizing(messages);

  const used = contextUsed(messages);
  const usedModel = used
    ? models.find((m) => m.providerID === used.providerID && m.modelID === used.modelID)
    : undefined;
  const ctxLimit = (usedModel ?? selectedModel)?.context;
  const nextContext =
    used && ctxLimit && ctxLimit > 0
      ? {
          tokens: used.tokens,
          limit: ctxLimit,
          pct: Math.min(100, Math.round((used.tokens / ctxLimit) * 100)),
        }
      : used
        ? { tokens: used.tokens, limit: 0, pct: null }
        : null;
  const prevContext = contextRef.current;
  const context =
    prevContext &&
    nextContext &&
    prevContext.tokens === nextContext.tokens &&
    prevContext.limit === nextContext.limit &&
    prevContext.pct === nextContext.pct
      ? prevContext
      : nextContext;
  contextRef.current = context;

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
    searchHits,
    searchLoading,
    sessionBusy,
    activeSessionId,
    messages,
    pending,
    loadingHistory,
    activeBusy,
    activeCompacting,
    context,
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
    searchSessions,
    selectSession,
    createSession,
    newSession,
    deleteSession,
    send,
    stop,
    compact,
    replyPermission,
    replyQuestion,
    dismissQuestion: () => setQuestion(null),
    setMode,
    chooseModel,
    chooseVariant,
    findFiles,
  };
}