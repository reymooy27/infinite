import { useEffect, useRef, useState } from "react";
import { Send, Square } from "lucide-react";
import { API_BASE } from "@/lib/api";
import type { HarnessEvent, HarnessMessagePart } from "@infinite/shared";

async function streamRun(
  harnessId: string,
  projectId: string,
  prompt: string,
  onEvent: (event: HarnessEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const res = await fetch(
    `${API_BASE}/api/harness/${harnessId}/${encodeURIComponent(projectId)}/run`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt }),
      signal,
    },
  );
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || `Request failed: ${res.status}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const chunk = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const line = chunk.split("\n").find((l) => l.startsWith("data: "));
      if (!line) continue;
      const data = line.slice(6);
      if (data === "[DONE]") return;
      try {
        onEvent(JSON.parse(data) as HarnessEvent);
      } catch {
        /* ignore malformed line */
      }
    }
  }
}

function Part({ part, user }: { part: HarnessMessagePart; user: boolean }) {
  if (part.kind === "tool") {
    return (
      <div className="font-mono text-[11px] text-neutral-500">⚙ {part.name}</div>
    );
  }
  return (
    <div
      className={`whitespace-pre-wrap break-words rounded-xl px-3 py-2 text-sm leading-relaxed select-text ${
        user
          ? "border border-[#EC5B2B]/25 bg-[#EC5B2B]/[0.07] text-[#FFC799]"
          : "bg-neutral-900/60 text-neutral-200"
      }`}
    >
      {part.text}
    </div>
  );
}

export default function HarnessChat({
  projectId,
  harnessId,
}: {
  projectId: string;
  harnessId: string;
}) {
  const [events, setEvents] = useState<HarnessEvent[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [events]);

  const stop = () => abortRef.current?.abort();

  const send = async () => {
    const prompt = input.trim();
    if (!prompt || busy) return;
    setInput("");
    setError(null);
    setBusy(true);
    setEvents((prev) => [
      ...prev,
      { type: "message", sessionId: "", role: "user", parts: [{ kind: "text", text: prompt }] },
    ]);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      await streamRun(
        harnessId,
        projectId,
        prompt,
        (event) => setEvents((prev) => [...prev, event]),
        ctrl.signal,
      );
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-neutral-950">
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {events.length === 0 && (
          <div className="py-10 text-center text-xs text-neutral-500">
            Send a prompt to the {harnessId} harness.
          </div>
        )}
        {events.map((event, i) => {
          if (event.type === "message") {
            const user = event.role === "user";
            return (
              <div key={i} className={`flex flex-col gap-1 ${user ? "items-end" : "items-start"}`}>
                <span className="px-1 text-[10px] uppercase tracking-wider text-neutral-600">
                  {user ? "You" : harnessId}
                </span>
                {event.parts.map((part, j) => (
                  <Part key={j} part={part} user={user} />
                ))}
              </div>
            );
          }
          if (event.type === "error") {
            return (
              <div
                key={i}
                className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1.5 text-xs text-rose-300"
              >
                {event.message}
              </div>
            );
          }
          return null;
        })}
        {error && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1.5 text-xs text-rose-300">
            {error}
          </div>
        )}
        <div ref={bottomRef} />
      </div>
      <div className="flex items-end gap-2 border-t border-neutral-800 p-2">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          rows={1}
          placeholder={`Message ${harnessId}…`}
          className="max-h-40 min-h-[38px] flex-1 resize-none rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-700"
        />
        {busy ? (
          <button
            onClick={stop}
            title="Stop"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-neutral-700 text-neutral-300 hover:bg-neutral-800 cursor-pointer"
          >
            <Square size={14} />
          </button>
        ) : (
          <button
            onClick={() => void send()}
            disabled={!input.trim()}
            title="Send"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-neutral-100 text-neutral-950 hover:bg-white disabled:opacity-40 cursor-pointer"
          >
            <Send size={14} />
          </button>
        )}
      </div>
    </div>
  );
}