import type { HarnessEvent } from "../../routes/claude.js";
import { createCliHarnessAdapter } from "./cli.js";

// DeepSeek Harness (`dsh --profile headless --json`) emits NDJSON records:
// session, status, text, thinking, tool_call, tool_result, final.
export function normalizeDshEvent(
  raw: Record<string, unknown>,
  sessionId = "",
): HarnessEvent | null {
  const type = typeof raw.type === "string" ? raw.type : "";

  if (type === "session") {
    const id = String(raw.sessionId ?? sessionId);
    return id ? { type: "session", sessionId: id } : null;
  }

  if (type === "text") {
    const text = typeof raw.text === "string" ? raw.text : "";
    if (!text) return null;
    return {
      type: "message",
      sessionId,
      role: "assistant",
      parts: [{ kind: "text", text }],
    };
  }

  if (type === "tool_call") {
    return {
      type: "message",
      sessionId,
      role: "assistant",
      parts: [
        {
          kind: "tool",
          id: typeof raw.callId === "string" ? raw.callId : undefined,
          name: String(raw.tool ?? "tool"),
          input: raw.input,
        },
      ],
    };
  }

  if (type === "tool_result") {
    return {
      type: "message",
      sessionId,
      role: "assistant",
      parts: [
        {
          kind: "tool",
          id: typeof raw.callId === "string" ? raw.callId : undefined,
          name: "tool_result",
          output: raw.result,
          isError: raw.status === "error" || raw.error != null,
        },
      ],
    };
  }

  if (type === "final") {
    const reason = (raw.reason ?? null) as Record<string, unknown> | null;
    const error = (reason?.error ?? null) as Record<string, unknown> | null;
    if (reason?.kind === "error") {
      const message = String(error?.message ?? "DeepSeek Harness run failed");
      return { type: "error", sessionId: String(raw.sessionId ?? sessionId), message };
    }
    return {
      type: "result",
      sessionId: String(raw.sessionId ?? sessionId),
      isError: false,
    };
  }

  return null;
}

export const dshAdapter = createCliHarnessAdapter("dsh", {
  bin: "dsh",
  buildArgs: (opts) => {
    const args = ["--profile", "headless", "--json"];
    if (opts.resume) args.push("--session-id", opts.resume);
    if (opts.mode !== "plan") args.push("--approval-policy", "never");
    args.push(opts.prompt);
    return args;
  },
  normalize: normalizeDshEvent,
});
