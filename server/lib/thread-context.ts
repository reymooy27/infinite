import type { ThreadMessageDto } from "./thread-store.js";

const CONTEXT_START = "[Infinite conversation history]\n";
const CONTEXT_END = "\n[End Infinite conversation history]\n\n";
const CONTEXT_LIMIT = 20_000;

export function continueThreadPrompt(history: ThreadMessageDto[], prompt: string): string {
  const lines = history.flatMap(({ info, parts }) => {
    if (info.role !== "user" && info.role !== "assistant") return [];
    const text = parts.flatMap((raw) => {
      if (!raw || typeof raw !== "object") return [];
      const part = raw as Record<string, unknown>;
      if (part.type === "text" && typeof part.text === "string") return part.text;
      if (part.type === "tool" && typeof part.tool === "string") {
        const state = part.state as { input?: unknown; output?: unknown } | undefined;
        const input = state?.input === undefined ? "" : JSON.stringify(state.input).slice(0, 1_000);
        const output = state?.output === undefined ? "" : String(state.output).slice(0, 2_000);
        return [`[Tool: ${part.tool}]`, input, output].filter(Boolean).join("\n");
      }
      return [];
    }).join("\n");
    return text ? [JSON.stringify({ role: info.role, text })] : [];
  });
  if (!lines.length) return prompt;

  const recent = lines.join("\n");
  const excerpt = recent.length > CONTEXT_LIMIT
    ? `Earlier history omitted.\n${recent.slice(-CONTEXT_LIMIT)}`
    : recent;
  return CONTEXT_START +
    "Use these prior turns as conversation context. Respond to the new user message below.\n" +
    excerpt + CONTEXT_END + prompt;
}

export function hasThreadContext(text: string): boolean {
  return text.startsWith(CONTEXT_START) && text.includes(CONTEXT_END);
}

export function stripThreadContext(text: string): string {
  if (!hasThreadContext(text)) return text;
  const end = text.indexOf(CONTEXT_END);
  return text.slice(end + CONTEXT_END.length);
}

export function cleanThreadMessages(messages: ThreadMessageDto[]): ThreadMessageDto[] {
  return messages.map((message) => {
    if (message.info.role !== "user") return message;
    return {
      ...message,
      parts: message.parts.map((raw) => {
        if (!raw || typeof raw !== "object") return raw;
        const part = raw as Record<string, unknown>;
        return part.type === "text" && typeof part.text === "string"
          ? { ...part, text: stripThreadContext(part.text) }
          : raw;
      }),
    };
  });
}
