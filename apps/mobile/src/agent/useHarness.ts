import { useCallback, useRef, useState } from "react";
import EventSource from "react-native-sse";
import type { HarnessEvent, HarnessId } from "@infinite/shared";
import { harnessApi } from "@/api/endpoints";

export function useHarness(projectId: string | null, harnessId: HarnessId) {
  const [events, setEvents] = useState<HarnessEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const esRef = useRef<EventSource | null>(null);
  const sessionRef = useRef<string | null>(null);

  const stop = useCallback(() => {
    esRef.current?.close();
    esRef.current = null;
    setBusy(false);
  }, []);

  const send = useCallback(
    (raw: string) => {
      const prompt = raw.trim();
      if (!prompt || busy || !projectId) return;
      stop();
      setError(null);
      setBusy(true);
      setEvents((prev) => [
        ...prev,
        {
          type: "message",
          sessionId: sessionRef.current ?? "",
          role: "user",
          parts: [{ kind: "text", text: prompt }],
        },
      ]);

      const es = new EventSource(harnessApi.runUrl(harnessId, projectId), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt,
          ...(sessionRef.current ? { sessionId: sessionRef.current } : {}),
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
        if (event.type === "session") sessionRef.current = event.sessionId;
        setEvents((prev) => [...prev, event]);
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
      });
    },
    [busy, projectId, harnessId, stop],
  );

  return { events, busy, error, send, stop };
}
