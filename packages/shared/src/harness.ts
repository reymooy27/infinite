// Harness contract — the shared shape every coding-agent runtime (harness)
// normalizes to, so the model picker and chat surface can stay harness-agnostic.
// A harness is the runtime that turns a model into an agent (OpenCode serve,
// Claude Code, Codex). See t3 Code's control-plane model.

export type HarnessId = "opencode" | "claude" | "codex";

export const HARNESS_IDS: readonly HarnessId[] = ["opencode", "claude", "codex"];

// One selectable model, tagged with the harness that serves it. Fields mirror
// OpenCode's `/provider` catalog; other harnesses fill what they can.
export interface HarnessModel {
  harnessId: HarnessId;
  providerID: string;
  providerName: string;
  modelID: string;
  label: string;
  name?: string;
  isDefault?: boolean;
  context?: number;
  toolcall?: boolean;
  variants?: string[];
}

export type HarnessMessagePart =
  | { kind: "text"; text: string }
  | { kind: "tool"; id?: string; name: string; input?: unknown; output?: unknown };

export type HarnessEvent =
  | { type: "session"; sessionId: string; model?: string }
  | {
      type: "message";
      sessionId: string;
      role: "assistant" | "user";
      parts: HarnessMessagePart[];
    }
  | {
      type: "result";
      sessionId: string;
      isError: boolean;
      text?: string;
      costUsd?: number;
      durationMs?: number;
    }
  | { type: "error"; sessionId?: string; message: string };

// ponytail: only the event variants seen from a real harness so far. Add
// permission/partial-delta variants when an adapter needs to emit them.
