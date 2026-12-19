export interface VoiceStreamText {
  committed: string;
  tentative: string;
}

export type VoiceServerMessage =
  | { type: "ready"; language?: string; model?: string }
  | { type: "update"; revision?: number; text: VoiceStreamText | null }
  | { type: "finished"; text: string }
  | { type: "error"; message: string };

export function parseVoiceMessage(raw: string): VoiceServerMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || !("type" in parsed)) return null;
  const message = parsed as Record<string, unknown>;
  switch (message.type) {
    case "ready":
      return { type: "ready", language: stringOrUndefined(message.language), model: stringOrUndefined(message.model) };
    case "update": {
      const text = message.text;
      if (text === null || text === undefined) return { type: "update", revision: numberOrUndefined(message.revision), text: null };
      if (!text || typeof text !== "object") return null;
      const value = text as Record<string, unknown>;
      if (typeof value.committed !== "string" || typeof value.tentative !== "string") return null;
      return {
        type: "update",
        revision: numberOrUndefined(message.revision),
        text: { committed: value.committed, tentative: value.tentative },
      };
    }
    case "finished":
      return typeof message.text === "string" ? { type: "finished", text: message.text } : null;
    case "error":
      return typeof message.message === "string" ? { type: "error", message: message.message } : null;
    default:
      return null;
  }
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function numberOrUndefined(value: unknown): number | undefined {
  return typeof value === "number" ? value : undefined;
}

export function appendDraft(existing: string, incoming: string): string {
  const next = incoming.trim();
  if (!next) return existing;
  const current = existing.trimEnd();
  return current ? `${current} ${next}` : next;
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}