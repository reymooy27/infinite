export type HarnessId = "opencode" | "claude" | "codex" | "agy" | "omp" | "dsh";
export type ThreadHarnessId = Exclude<HarnessId, "opencode">;
export type AgentKind = HarnessId;
export type HarnessProtocol = "proxy" | "thread";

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

// Mirrors @infinite/shared harness.ts (server build cannot reach the workspace
// package). Keep in sync with packages/shared/src/harness.ts.
interface HarnessBase {
  label: string;
  capabilities: HarnessCapabilities;
  installHint: string;
}

export type HarnessEntry =
  | (HarnessBase & { id: "opencode"; protocol: "proxy" })
  | (HarnessBase & { id: ThreadHarnessId; protocol: "thread"; bin: ThreadHarnessId });

export type ProxyHarnessId = Extract<HarnessEntry, { protocol: "proxy" }>["id"];

export const HARNESS_REGISTRY: Record<HarnessId, HarnessEntry> = {
  opencode: {
    id: "opencode",
    label: "OpenCode",
    protocol: "proxy",
    installHint:
      'opencode CLI not found on the backend host — install it with "curl -fsSL https://opencode.ai/install | bash"',
    capabilities: {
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
  },
  claude: {
    id: "claude",
    label: "Claude Code",
    protocol: "thread",
    bin: "claude",
    installHint:
      'claude CLI not found on the backend host — install Claude Code and run "claude /login"',
    capabilities: {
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
  },
  codex: {
    id: "codex",
    label: "Codex",
    protocol: "thread",
    bin: "codex",
    installHint:
      'codex CLI not found on the backend host — install it with "npm install -g @openai/codex" and run "codex login"',
    capabilities: {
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
  },
  agy: {
    id: "agy",
    label: "Antigravity",
    protocol: "thread",
    bin: "agy",
    installHint:
      'agy CLI not found on the backend host — install it with "curl -fsSL https://antigravity.google/cli/install.sh | bash" and sign in once with "agy"',
    capabilities: {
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
  },
  omp: {
    id: "omp",
    label: "Oh My Pi",
    protocol: "thread",
    bin: "omp",
    installHint:
      'omp CLI not found on the backend host — install it with "curl -fsSL https://omp.sh/install | sh" and sign in with "omp login"',
    capabilities: {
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
  },
  dsh: {
    id: "dsh",
    label: "DeepSeek Harness",
    protocol: "thread",
    bin: "dsh",
    installHint:
      'dsh CLI not found on the backend host — install it with "npm install -g @deepseek-ai/dsh" and export DEEPSEEK_API_KEY',
    capabilities: {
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
  },
};

export const HARNESS_IDS = Object.keys(HARNESS_REGISTRY) as HarnessId[];

export function getHarness(id: string): HarnessEntry | null {
  return Object.hasOwn(HARNESS_REGISTRY, id) ? HARNESS_REGISTRY[id as HarnessId] : null;
}

export function isHarnessId(value: unknown): value is HarnessId {
  return typeof value === "string" && Object.hasOwn(HARNESS_REGISTRY, value);
}
