// Harness contract — the shared shape every coding-agent runtime (harness)
// normalizes to, so the model picker and chat surface can stay harness-agnostic.
// A harness is the runtime that turns a model into an agent (OpenCode serve,
// Claude Code, Codex). See t3 Code's control-plane model.

export type HarnessId = "opencode" | "claude" | "codex" | "agy" | "omp" | "dsh";
export type HarnessProtocol = "proxy" | "thread";

export const HARNESS_IDS: readonly HarnessId[] = [
  "opencode",
  "claude",
  "codex",
  "agy",
  "omp",
  "dsh",
];

export const HARNESS_PROTOCOLS: Record<HarnessId, HarnessProtocol> = {
  opencode: "proxy",
  claude: "thread",
  codex: "thread",
  agy: "thread",
  omp: "thread",
  dsh: "thread",
};

export const HARNESS_LABELS: Record<HarnessId, string> = {
  opencode: "OpenCode",
  claude: "Claude",
  codex: "Codex",
  agy: "Antigravity",
  omp: "Oh My Pi",
  dsh: "DeepSeek Harness",
};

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
  | { kind: "tool"; id?: string; name: string; input?: unknown; output?: unknown; isError?: boolean };

export interface HarnessQuestionInfo {
  question: string;
  header?: string;
  options: { label: string; description?: string }[];
  multiple?: boolean;
  custom?: boolean;
}

export interface HarnessQuestion {
  requestID: string;
  sessionID: string;
  questions: HarnessQuestionInfo[];
}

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
  | { type: "question"; sessionId: string; question: HarnessQuestion }
  | {
      type: "permission";
      sessionId: string;
      requestID: string;
      label: string;
      detail?: string;
    }
  | { type: "error"; sessionId?: string; message: string };

// ponytail: only the event variants seen from a real harness so far. Add
// permission/partial-delta variants when an adapter needs to emit them.

function staticModel(
  harnessId: HarnessId,
  modelID: string,
  name: string,
  isDefault = false,
): HarnessModel {
  return {
    harnessId,
    providerID: harnessId,
    providerName: HARNESS_LABELS[harnessId],
    modelID,
    label: `${harnessId}/${modelID}`,
    name,
    isDefault,
  };
}

// The claude/codex CLIs expose no model catalog, so their pickers list a small
// static set. modelID "default" means "pass no model flag" — the CLI's own
// default. opencode's list comes from its live /provider catalog instead.
export const HARNESS_STATIC_MODELS: Record<HarnessId, HarnessModel[]> = {
  opencode: [],
  claude: [
    staticModel("claude", "default", "Default", true),
    staticModel("claude", "opus", "Opus"),
    staticModel("claude", "sonnet", "Sonnet"),
    staticModel("claude", "haiku", "Haiku"),
  ],
  codex: [
    staticModel("codex", "default", "Default", true),
    staticModel("codex", "gpt-5-codex", "GPT-5 Codex"),
    staticModel("codex", "gpt-5", "GPT-5"),
    staticModel("codex", "o3", "o3"),
  ],
  agy: [
    staticModel("agy", "default", "Default", true),
    staticModel("agy", "gemini-helium-high", "Gemini Helium (High)"),
    staticModel("agy", "gemini-4-hydrogen-high", "Gemini Hydrogen (High)"),
  ],
  omp: [
    staticModel("omp", "default", "Default", true),
    // FreePi (api.freepi.ai/v1) models — add the provider on the host first:
    //   node ~/.omp/freepi-sync.mjs   (writes providers.freepi in ~/.omp/agent/models.yml)
    staticModel("omp", "freepi/particle", "FreePi · Particle-1 · 🔥 FREE"),
    staticModel("omp", "freepi/deepseek-v4.1-flash", "FreePi · DeepSeek V4.1 Flash 1214 · 🔥 FREE"),
    staticModel("omp", "freepi/glm-5.3-flash", "FreePi · GLM 5.3 Flash · 🔥 FREE"),
    staticModel("omp", "freepi/deepseek-v4-pro", "FreePi · DeepSeek V4 Pro"),
    staticModel("omp", "freepi/kimi-k3.1-pro", "FreePi · Kimi K3.1 Pro"),
    staticModel("omp", "freepi/claude-sonnet-5.6", "FreePi · Claude Sonnet 5.6"),
  ],
  dsh: [staticModel("dsh", "default", "Default", true)],
};

export interface AgentThread {
  id: string;
  projectId: string;
  taskId?: string | null;
  harnessId: HarnessId;
  providerSessionId: string | null;
  title: string;
  status: "idle" | "running" | "error";
  modelLabel: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HarnessCapabilities {
  persistentSessions: boolean;
  resume: boolean;
  planMode: boolean;
  permissions: boolean;
  questions: boolean;
  compact: boolean;
  attachments: boolean;
  liveModels: boolean;
  interrupt: boolean;
  mcp: boolean;
}

export const HARNESS_CAPABILITIES: Record<HarnessId, HarnessCapabilities> = {
  opencode: {
    persistentSessions: true,
    resume: true,
    planMode: true,
    permissions: true,
    questions: true,
    compact: true,
    attachments: true,
    liveModels: true,
    interrupt: true,
    mcp: false,
  },
  claude: {
    persistentSessions: true,
    resume: true,
    planMode: true,
    permissions: true,
    questions: true,
    compact: true,
    attachments: true,
    liveModels: false,
    interrupt: true,
    mcp: true,
  },
  codex: {
    persistentSessions: false,
    resume: true,
    planMode: true,
    permissions: false,
    questions: false,
    compact: false,
    attachments: true,
    liveModels: false,
    interrupt: true,
    mcp: true,
  },
  agy: {
    persistentSessions: true,
    resume: true,
    planMode: true,
    permissions: false,
    questions: false,
    compact: false,
    attachments: true,
    liveModels: false,
    interrupt: true,
    mcp: false,
  },
  omp: {
    persistentSessions: true,
    resume: true,
    planMode: false,
    permissions: false,
    questions: false,
    compact: false,
    attachments: true,
    liveModels: false,
    interrupt: true,
    mcp: false,
  },
  dsh: {
    persistentSessions: true,
    resume: true,
    planMode: false,
    permissions: false,
    questions: false,
    compact: false,
    attachments: true,
    liveModels: false,
    interrupt: true,
    mcp: false,
  },
};
