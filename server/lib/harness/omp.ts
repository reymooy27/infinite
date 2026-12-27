import type { HarnessEvent, HarnessMessagePart } from "../../routes/claude.js";
import { createCliHarnessAdapter, modelFlag } from "./cli.js";

function contentParts(content: unknown): HarnessMessagePart[] {
  if (!Array.isArray(content)) return [];
  const parts: HarnessMessagePart[] = [];
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const b = block as Record<string, unknown>;
    if (b.type === "text" && typeof b.text === "string") {
      parts.push({ kind: "text", text: b.text });
    } else if (b.type === "toolCall") {
      parts.push({
        kind: "tool",
        id: typeof b.id === "string" ? b.id : undefined,
        name: String(b.name ?? "tool"),
        input: b.arguments,
      });
    }
  }
  return parts;
}

// oh-my-pi (`omp`) `--mode json` emits pi-style agent events; assistant/tool
// messages are complete on `message_end`.
export function normalizeOmpEvent(
  raw: Record<string, unknown>,
  sessionId = "",
): HarnessEvent | null {
  const type = typeof raw.type === "string" ? raw.type : "";

  if (type === "session") {
    const id = String(raw.id ?? raw.sessionId ?? "");
    return id ? { type: "session", sessionId: id } : null;
  }

  if (type === "message_end") {
    const message = (raw.message ?? {}) as Record<string, unknown>;
    const role = message.role;
    if (role === "assistant") {
      const parts = contentParts(message.content);
      if (parts.length === 0) return null;
      return {
        type: "message",
        sessionId: String(message.sessionId ?? sessionId),
        role: "assistant",
        parts,
      };
    }
    if (role === "toolResult") {
      const text = Array.isArray(message.content)
        ? (message.content as Record<string, unknown>[])
            .map((c) => (c?.type === "text" ? String(c.text ?? "") : ""))
            .join("")
        : "";
      return {
        type: "message",
        sessionId: String(message.sessionId ?? sessionId),
        role: "assistant",
        parts: [
          {
            kind: "tool",
            id: typeof message.toolCallId === "string" ? message.toolCallId : undefined,
            name: String(message.toolName ?? "tool_result"),
            output: text,
            isError: message.isError === true,
          },
        ],
      };
    }
    return null;
  }

  if (type === "agent_end") {
    const messages = Array.isArray(raw.messages)
      ? (raw.messages as Record<string, unknown>[])
      : [];
    const last = [...messages].reverse().find((m) => m?.role === "assistant");
    const errorMessage = last && typeof last.errorMessage === "string" ? last.errorMessage : "";
    if (errorMessage) return { type: "error", sessionId, message: errorMessage };
    return { type: "result", sessionId, isError: false };
  }

  if (type === "error") {
    const message =
      typeof raw.message === "string"
        ? raw.message
        : typeof raw.error === "string"
          ? raw.error
          : "omp error";
    return { type: "error", sessionId, message };
  }

  return null;
}

export const ompAdapter = createCliHarnessAdapter("omp", {
  bin: "omp",
  buildArgs: (opts) => {
    const args = ["-p", "--mode", "json"];
    const model = modelFlag(opts.model);
    if (model) args.push("--model", model);
    if (opts.resume) args.push("--resume", opts.resume);
    if (opts.mode !== "plan") args.push("--auto-approve");
    args.push("--", opts.prompt);
    return args;
  },
  normalize: normalizeOmpEvent,
});
