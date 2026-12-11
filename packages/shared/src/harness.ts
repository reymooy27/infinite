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

// ponytail: no HarnessEvent union yet — it has no consumer until a second
// harness lands, and OpenCode's part shape is too rich to guess. Add it when
// the first non-OpenCode adapter needs to emit normalized events.
