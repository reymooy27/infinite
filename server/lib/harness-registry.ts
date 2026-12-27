export type HarnessId = "opencode" | "claude" | "codex";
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
}

// Mirrors @infinite/shared harness.ts (server build cannot reach the workspace
// package). Keep in sync with packages/shared/src/harness.ts.
interface HarnessBase {
  label: string;
  capabilities: HarnessCapabilities;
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
    },
  },
  claude: {
    id: "claude",
    label: "Claude Code",
    protocol: "thread",
    bin: "claude",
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
    },
  },
  codex: {
    id: "codex",
    label: "Codex",
    protocol: "thread",
    bin: "codex",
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
