import { useCallback, useEffect, useRef, useState } from "react";
import EventSource from "react-native-sse";
import type { AgentThread, HarnessEvent, HarnessId, HarnessMessagePart } from "@infinite/shared";
import { threadsApi } from "@/api/endpoints";
import {
  mergeToolResultIn,
  type OcMessageEntry,
  type OcPermission,
  type OcQuestion,
  type PermissionReply,
} from "./opencode";
import type { DraftAttachment } from "./attachments";

function eventToEntry(event: HarnessEvent, seq: number): OcMessageEntry | null {
  const id = `th-${seq}-${Date.now()}`;
  const created = Date.now();
  if (event.type === "message") {
    return {
      info: { id, role: event.role, time: { created } },
      parts: event.parts.map((p, j) =>
        p.kind === "text"
          ? { id: `${id}-p${j}`, type: "text", text: p.text }
          : {
              id: `${id}-p${j}`,
              type: "tool",
              tool: p.name,
              toolUseId: p.id,
              state: {
                status: p.isError ? ("error" as const) : ("completed" as const),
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
  if (event.type === "error") {
    return {
      info: {
        id,
        role: "assistant",
        time: { created },
        error: { name: "Error", data: { message: event.message } },
      },
      parts: [],
    };
  }
  return null;
}

function applyEvent(
  prev: OcMessageEntry[],
  ev: HarnessEvent,
  seq: number,
): OcMessageEntry[] {
  if (ev.type !== "message") {
    const entry = eventToEntry(ev, seq);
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
  const entry = eventToEntry({ ...ev, parts }, seq);
  return entry ? [...next, entry] : next;
}

export interface ThreadRunOptions {
  model?: string | null;
  mode?: "plan" | "build";
  attachments?: DraftAttachment[];
}

export function useThreads(projectId: string | null) {
  const [threads, setThreads] = useState<AgentThread[]>([]);
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<OcMessageEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [permissionQueue, setPermissionQueue] = useState<OcPermission[]>([]);
  const permission = permissionQueue[0] ?? null;
  const pushPermission = (p: OcPermission) => {
    setPermissionQueue((prev) => {
      const i = prev.findIndex((x) => x.requestID === p.requestID);
      if (i === -1) return [...prev, p];
      return prev.map((x, j) => (j === i ? p : x));
    });
  };
  const [question, setQuestion] = useState<OcQuestion | null>(null);
  const [compacting, setCompacting] = useState(false);
  const esRef = useRef<EventSource | null>(null);
  const eventsRef = useRef<EventSource | null>(null);
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeId;
  const seqRef = useRef(0);

  const refresh = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      setThreads(await threadsApi.list(projectId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load sessions");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    esRef.current?.close();
    esRef.current = null;
    eventsRef.current?.close();
    eventsRef.current = null;
    activeIdRef.current = null;
    setActiveId(null);
    setMessages([]);
    setBusy(false);
    setError(null);
    setThreads([]);
    setPermissionQueue([]);
    setQuestion(null);
    if (projectId) void refresh();
  }, [projectId, refresh]);

  const clear = useCallback(() => {
    esRef.current?.close();
    esRef.current = null;
    eventsRef.current?.close();
    eventsRef.current = null;
    activeIdRef.current = null;
    setActiveId(null);
    setMessages([]);
    setBusy(false);
    setError(null);
    setPermissionQueue([]);
    setQuestion(null);
  }, []);

  const stop = useCallback(() => {
    esRef.current?.close();
    esRef.current = null;
    eventsRef.current?.close();
    eventsRef.current = null;
    setBusy(false);
    if (activeId) void threadsApi.interrupt(activeId).catch(() => {});
  }, [activeId]);

  const subscribeEvents = useCallback(
    (threadId: string) => {
      eventsRef.current?.close();
      const es = new EventSource(threadsApi.eventsUrl(threadId), {
        pollingInterval: 0,
        timeout: 0,
      });
      eventsRef.current = es;
      seqRef.current = 0;
      setBusy(true);
      es.addEventListener("message", (ev) => {
        const data = ev.data;
        if (data == null) return;
        if (data === "[DONE]") {
          es.close();
          if (eventsRef.current === es) eventsRef.current = null;
          setBusy(false);
          void refresh();
          if (activeIdRef.current === threadId) {
            void threadsApi
              .messages(threadId)
              .then((m) => {
                if (activeIdRef.current === threadId) setMessages(m);
              })
              .catch(() => {});
          }
          return;
        }
        let event: HarnessEvent;
        try {
          event = JSON.parse(data) as HarnessEvent;
        } catch {
          return;
        }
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
          setQuestion(event.question);
          return;
        }
        const seq = seqRef.current++;
        setMessages((prev) => applyEvent(prev, event, seq));
      });
      es.addEventListener("error", () => {
        es.close();
        if (eventsRef.current === es) eventsRef.current = null;
        setBusy(false);
      });
    },
    [refresh],
  );

  const open = useCallback(
    async (threadId: string) => {
      esRef.current?.close();
      esRef.current = null;
      eventsRef.current?.close();
      eventsRef.current = null;
      setActiveId(threadId);
      activeIdRef.current = threadId;
      setBusy(false);
      setError(null);
      setPermissionQueue([]);
      setQuestion(null);
      setMessages([]);
      try {
        const fresh = await threadsApi.get(threadId).catch(() => null);
        setMessages(await threadsApi.messages(threadId));
        if (fresh?.status === "running") subscribeEvents(threadId);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load session");
      }
    },
    [subscribeEvents],
  );

  const create = useCallback(
    async (harnessId: HarnessId, modelLabel?: string | null) => {
      if (!projectId) return null;
      try {
        const thread = await threadsApi.create(projectId, { harnessId, modelLabel });
        setThreads((prev) => [thread, ...prev]);
        activeIdRef.current = thread.id;
        setActiveId(thread.id);
        setMessages([]);
        setError(null);
        return thread;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to create session");
        return null;
      }
    },
    [projectId],
  );

  const run = useCallback(
    (threadId: string, prompt: string, opts: ThreadRunOptions = {}) => {
      const attachments = opts.attachments ?? [];
      if ((!prompt && attachments.length === 0) || busy) return;
      eventsRef.current?.close();
      eventsRef.current = null;
      activeIdRef.current = threadId;
      setActiveId(threadId);
      setError(null);
      setBusy(true);
      seqRef.current = 0;
      const now = Date.now();
      const uid = `th-user-${now}`;
      setMessages((prev) => [
        ...prev,
        {
          info: { id: uid, role: "user", time: { created: now } },
          parts: [
            ...attachments.map((a, i) => ({
              id: `${uid}-f${i}`,
              type: "file",
              mime: a.mime,
              filename: a.name,
              url: a.dataUrl,
            })),
            ...(prompt ? [{ id: `${uid}-text`, type: "text", text: prompt }] : []),
          ],
        },
      ]);

      const es = new EventSource(threadsApi.runUrl(threadId), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt,
          ...(opts.model && opts.model !== "default" ? { model: opts.model } : {}),
          ...(opts.mode ? { mode: opts.mode } : {}),
          ...(attachments.length > 0
            ? {
                attachments: attachments.map((a) => ({
                  name: a.name,
                  mime: a.mime,
                  dataUrl: a.dataUrl,
                })),
              }
            : {}),
        }),
        pollingInterval: 0,
        timeout: 0,
      });
      esRef.current = es;

      es.addEventListener("message", (ev) => {
        const data = ev.data;
        if (data == null) return;
        if (data === "[DONE]") {
          es.close();
          return;
        }
        let event: HarnessEvent;
        try {
          event = JSON.parse(data) as HarnessEvent;
        } catch {
          return;
        }
        if (activeIdRef.current !== threadId) return;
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
          setQuestion(event.question);
          return;
        }
        const seq = seqRef.current++;
        setMessages((prev) => applyEvent(prev, event, seq));
      });

      es.addEventListener("error", (ev) => {
        if (activeIdRef.current === threadId) {
          const message =
            "message" in ev && ev.message ? String(ev.message) : "Connection error";
          setError(message);
        }
        es.close();
      });

      es.addEventListener("close", () => {
        if (activeIdRef.current === threadId) setBusy(false);
        if (esRef.current === es) esRef.current = null;
        void refresh();
      });
    },
    [busy, refresh],
  );

  const remove = useCallback(
    async (threadId: string) => {
      try {
        await threadsApi.remove(threadId);
      } catch {
        // ignore
      }
      setThreads((prev) => prev.filter((t) => t.id !== threadId));
      if (activeId === threadId) {
        esRef.current?.close();
        esRef.current = null;
        eventsRef.current?.close();
        eventsRef.current = null;
        activeIdRef.current = null;
        setActiveId(null);
        setBusy(false);
        setMessages([]);
      }
    },
    [activeId],
  );

  const replyPermission = useCallback(
    async (reply: PermissionReply) => {
      const req = permission;
      if (!activeId || !req) return;
      setPermissionQueue((prev) => prev.filter((x) => x.requestID !== req.requestID));
      try {
        await threadsApi.replyPermission(activeId, req.requestID, reply);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to reply");
      }
    },
    [activeId, permission],
  );

  // Harness questions have no reply channel: the answer goes back as the next
  // user turn, like the web client does.
  const replyQuestion = useCallback(
    async (answers: string[][]) => {
      const req = question;
      if (!activeId || !req) return;
      setQuestion(null);
      try {
        await threadsApi.replyQuestion(activeId, req.requestID, answers);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to answer");
      }
    },
    [activeId, question],
  );

  const compact = useCallback(async () => {
    if (!activeId || compacting) return;
    setCompacting(true);
    try {
      const res = await threadsApi.compact(activeId);
      if (Array.isArray(res.messages)) setMessages(res.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to compact");
    } finally {
      setCompacting(false);
    }
  }, [activeId, compacting]);

  return {
    threads,
    loading,
    messages,
    busy,
    error,
    activeId,
    permission,
    question,
    compacting,
    refresh,
    open,
    create,
    run,
    stop,
    clear,
    remove,
    replyPermission,
    replyQuestion,
    dismissQuestion: () => setQuestion(null),
    compact,
    setError,
  };
}
