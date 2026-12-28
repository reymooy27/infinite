import {
  HARNESS_IDS,
  type HarnessEvent,
  type HarnessId,
} from "@infinite/shared";

export type ParallelRunStatus = "queued" | "running" | "done" | "error" | "cancelled";

export interface ParallelRunState {
  harnessId: HarnessId;
  status: ParallelRunStatus;
  output: string;
  error: string;
  threadId: string | null;
  startedAt: number | null;
  endedAt: number | null;
}

export interface ParallelRunSummary {
  total: number;
  queued: number;
  running: number;
  done: number;
  error: number;
  cancelled: number;
}

export function defaultSelectedHarnesses(): HarnessId[] {
  return ["claude", "codex"];
}

export function toggleHarnessSelection(
  selected: HarnessId[],
  id: HarnessId,
): HarnessId[] {
  if (selected.includes(id)) {
    if (selected.length <= 1) return selected;
    return selected.filter((entry) => entry !== id);
  }
  const next = new Set([...selected, id]);
  return HARNESS_IDS.filter((entry) => next.has(entry));
}

export function createParallelRun(harnessId: HarnessId): ParallelRunState {
  return {
    harnessId,
    status: "queued",
    output: "",
    error: "",
    threadId: null,
    startedAt: null,
    endedAt: null,
  };
}

export function beginParallelRun(
  run: ParallelRunState,
  threadId: string | null,
  now: number,
): ParallelRunState {
  return {
    ...run,
    status: "running",
    threadId,
    startedAt: now,
    endedAt: null,
    error: "",
  };
}

function appendText(output: string, addition: string): string {
  const text = addition.trim();
  if (!text) return output;
  if (!output) return text;
  if (output.endsWith(text)) return output;
  return `${output}\n\n${text}`;
}

export function applyHarnessEventToRun(
  run: ParallelRunState,
  event: HarnessEvent,
  now: number,
): ParallelRunState {
  if (event.type === "message" && event.role === "assistant") {
    const text = event.parts
      .filter((part): part is { kind: "text"; text: string } => part.kind === "text")
      .map((part) => part.text)
      .join("");
    const nextOutput = appendText(run.output, text);
    if (run.status === "queued") {
      return {
        ...run,
        status: "running",
        output: nextOutput,
        startedAt: run.startedAt ?? now,
      };
    }
    return nextOutput === run.output ? run : { ...run, output: nextOutput };
  }
  if (event.type === "result") {
    const nextOutput = event.text
      ? appendText(run.output, event.text)
      : run.output;
    if (event.isError) {
      return {
        ...run,
        status: "error",
        output: nextOutput,
        error: run.error || "Harness returned an error",
        endedAt: now,
      };
    }
    return {
      ...run,
      status: "done",
      output: nextOutput,
      endedAt: now,
    };
  }
  if (event.type === "error") {
    return {
      ...run,
      status: "error",
      error: event.message || "Harness error",
      endedAt: now,
    };
  }
  if (event.type === "session" && !run.threadId) {
    return { ...run, threadId: event.sessionId };
  }
  return run;
}

export function finishParallelRun(
  run: ParallelRunState,
  outcome: { error?: string; cancelled?: boolean },
  now: number,
): ParallelRunState {
  if (run.status === "done" || run.status === "error" || run.status === "cancelled") {
    return run;
  }
  if (outcome.cancelled) {
    return {
      ...run,
      status: "cancelled",
      error: "",
      endedAt: now,
    };
  }
  if (outcome.error) {
    return {
      ...run,
      status: "error",
      error: outcome.error,
      endedAt: now,
    };
  }
  return {
    ...run,
    status: "done",
    endedAt: now,
    startedAt: run.startedAt ?? now,
  };
}

export function consumeSseBuffer(buffer: string): {
  events: HarnessEvent[];
  rest: string;
  done: boolean;
} {
  const events: HarnessEvent[] = [];
  let rest = buffer;
  let done = false;
  let idx: number;
  while ((idx = rest.indexOf("\n\n")) !== -1) {
    const frame = rest.slice(0, idx);
    rest = rest.slice(idx + 2);
    if (done) continue;
    const dataLines = frame
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""));
    if (dataLines.length === 0) continue;
    const payload = dataLines.join("\n");
    if (payload === "[DONE]") {
      done = true;
      continue;
    }
    try {
      events.push(JSON.parse(payload) as HarnessEvent);
    } catch {
      // Ignore keepalives or malformed frames.
    }
  }
  return { events, rest, done };
}

export function extractOpencodeReply(entries: unknown): {
  id: string;
  text: string;
  completed: boolean;
  error: string;
} | null {
  if (!Array.isArray(entries)) return null;
  let latest: {
    id: string;
    text: string;
    completed: boolean;
    error: string;
  } | null = null;
  for (const raw of entries) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as {
      info?: {
        id?: unknown;
        role?: unknown;
        time?: { completed?: unknown };
        error?: { name?: unknown; message?: unknown; data?: { message?: unknown } };
      };
      parts?: unknown;
    };
    const info = entry.info;
    if (!info || info.role !== "assistant") continue;
    const id = typeof info.id === "string" ? info.id : "";
    const text = Array.isArray(entry.parts)
      ? entry.parts
          .filter(
            (part): part is { type: string; text?: string } =>
              Boolean(part) &&
              typeof part === "object" &&
              (part as { type?: unknown }).type === "text",
          )
          .map((part) => (typeof part.text === "string" ? part.text : ""))
          .join("")
      : "";
    const error =
      (typeof info.error?.data?.message === "string" && info.error.data.message) ||
      (typeof info.error?.message === "string" && info.error.message) ||
      (typeof info.error?.name === "string" && info.error.name) ||
      "";
    latest = {
      id,
      text,
      completed:
        typeof info.time?.completed === "number" ||
        Boolean(error) ||
        typeof info.time?.completed === "boolean",
      error,
    };
  }
  return latest;
}

export function summarizeParallelRuns(
  runs: Record<string, ParallelRunState>,
): ParallelRunSummary {
  const summary: ParallelRunSummary = {
    total: 0,
    queued: 0,
    running: 0,
    done: 0,
    error: 0,
    cancelled: 0,
  };
  for (const run of Object.values(runs)) {
    summary.total += 1;
    summary[run.status] += 1;
  }
  return summary;
}

export function formatRunDuration(
  startedAt: number | null,
  endedAt: number | null,
  now: number,
): string {
  if (!startedAt) return "";
  const end = endedAt ?? now;
  const elapsed = Math.max(0, end - startedAt);
  if (elapsed < 1000) return `${elapsed}ms`;
  const seconds = elapsed / 1000;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)}s`;
  const minutes = Math.floor(seconds / 60);
  const remaining = Math.round(seconds % 60);
  return `${minutes}m ${remaining}s`;
}
