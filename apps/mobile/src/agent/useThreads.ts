import { useCallback, useEffect, useRef, useState } from "react";
import EventSource from "react-native-sse";
import type { AgentThread, HarnessEvent, HarnessId } from "@infinite/shared";
import { threadsApi } from "@/api/endpoints";
import type { OcMessageEntry } from "./opencode";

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
              state: {
                status: "completed" as const,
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

export function useThreads(projectId: string | null) {
  const [threads, setThreads] = useState<AgentThread[]>([]);
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<OcMessageEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const esRef = useRef<EventSource | null>(null);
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
    setActiveId(null);
    setMessages([]);
    setBusy(false);
    setError(null);
    setThreads([]);
    if (projectId) void refresh();
  }, [projectId, refresh]);

  const clear = useCallback(() => {
    esRef.current?.close();
    esRef.current = null;
    setActiveId(null);
    setMessages([]);
    setBusy(false);
    setError(null);
  }, []);

  const stop = useCallback(() => {
    esRef.current?.close();
    esRef.current = null;
    setBusy(false);
    if (activeId) void threadsApi.interrupt(activeId).catch(() => {});
  }, [activeId]);

  const open = useCallback(async (threadId: string) => {
    esRef.current?.close();
    esRef.current = null;
    setActiveId(threadId);
    setBusy(false);
    setError(null);
    setMessages([]);
    try {
      setMessages(await threadsApi.messages(threadId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load session");
    }
  }, []);

  const create = useCallback(
    async (harnessId: HarnessId, modelLabel?: string | null) => {
      if (!projectId) return null;
      try {
        const thread = await threadsApi.create(projectId, { harnessId, modelLabel });
        setThreads((prev) => [thread, ...prev]);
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
    (threadId: string, prompt: string, model?: string | null) => {
      if (!prompt || busy) return;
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
          parts: [{ id: `${uid}-text`, type: "text", text: prompt }],
        },
      ]);

      const es = new EventSource(threadsApi.runUrl(threadId), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, ...(model && model !== "default" ? { model } : {}) }),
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
        const entry = eventToEntry(event, seqRef.current++);
        if (entry) setMessages((prev) => [...prev, entry]);
      });

      es.addEventListener("error", (ev) => {
        const message =
          "message" in ev && ev.message ? String(ev.message) : "Connection error";
        setError(message);
        es.close();
      });

      es.addEventListener("close", () => {
        setBusy(false);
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
        setActiveId(null);
        setMessages([]);
      }
    },
    [activeId],
  );

  return {
    threads,
    loading,
    messages,
    busy,
    error,
    activeId,
    refresh,
    open,
    create,
    run,
    stop,
    clear,
    remove,
    setError,
  };
}