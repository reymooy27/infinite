export type AutomationAction = "prompt" | "command" | "url";
export type AutomationTrigger = "manual" | "interval";

export interface Automation {
  id: string;
  name: string;
  description: string;
  action: AutomationAction;
  payload: string;
  trigger: AutomationTrigger;
  intervalMinutes: number;
  enabled: boolean;
  tags: string[];
  lastRunAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface AutomationInput {
  name: string;
  description?: string;
  action: AutomationAction;
  payload: string;
  trigger?: AutomationTrigger;
  intervalMinutes?: number;
  enabled?: boolean;
  tags?: string[] | string;
  lastRunAt?: number | null;
}

export interface Plugin {
  id: string;
  name: string;
  description: string;
  action: AutomationAction;
  payload: string;
  tags: string[];
  enabled: boolean;
  builtin?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface PluginInput {
  name: string;
  description?: string;
  action: AutomationAction;
  payload: string;
  tags?: string[] | string;
  enabled?: boolean;
  builtin?: boolean;
}

export const AUTOMATION_ACTIONS: readonly AutomationAction[] = [
  "prompt",
  "command",
  "url",
];
export const AUTOMATION_TRIGGERS: readonly AutomationTrigger[] = [
  "manual",
  "interval",
];
export const MIN_INTERVAL_MINUTES = 1;
export const MAX_INTERVAL_MINUTES = 1440;
export const DEFAULT_INTERVAL_MINUTES = 30;

export const ACTION_LABELS: Record<AutomationAction, string> = {
  prompt: "Draft in agent",
  command: "Run command",
  url: "Open URL",
};

export const TRIGGER_LABELS: Record<AutomationTrigger, string> = {
  manual: "Manual",
  interval: "Interval",
};

interface BuiltinPluginDef {
  id: string;
  name: string;
  description: string;
  action: AutomationAction;
  payload: string;
  tags: string[];
}

const BUILTIN_PLUGIN_DEFS: BuiltinPluginDef[] = [
  {
    id: "plugin-summarize-changes",
    name: "Summarize recent changes",
    description: "Draft a review prompt for the current repo changes.",
    action: "prompt",
    payload:
      "Review the recent changes in this repository. Summarize what changed, risks, and follow-up work.",
    tags: ["review"],
  },
  {
    id: "plugin-explain-architecture",
    name: "Explain architecture",
    description: "Ask the agent for a tour of the project structure.",
    action: "prompt",
    payload:
      "Explain the project architecture, key modules, and how they connect.",
    tags: ["docs"],
  },
  {
    id: "plugin-run-tests",
    name: "Run test suite",
    description: "Run the project's check scripts in the active terminal.",
    action: "command",
    payload: "npm test",
    tags: ["testing"],
  },
  {
    id: "plugin-run-lint",
    name: "Run lint",
    description: "Run the project linter in the active terminal.",
    action: "command",
    payload: "npm run lint",
    tags: ["quality"],
  },
];

export function isAutomationAction(value: unknown): value is AutomationAction {
  return value === "prompt" || value === "command" || value === "url";
}

export function isAutomationTrigger(
  value: unknown,
): value is AutomationTrigger {
  return value === "manual" || value === "interval";
}

export function parseAutomationTags(raw: unknown): string[] {
  const values = Array.isArray(raw) ? raw.map(String) : [String(raw ?? "")];
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const value of values) {
    for (const piece of value.split(/[,\n]/)) {
      const tag = piece.trim().replace(/^#+/, "").trim();
      if (!tag) continue;
      const key = tag.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      tags.push(tag);
    }
  }
  return tags;
}

export function isSafeAutomationUrl(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  const value = raw.trim();
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function validateActionPayload(
  action: unknown,
  payloadRaw: unknown,
): string | null {
  if (!isAutomationAction(action)) return "Unknown automation action";
  const payload = typeof payloadRaw === "string" ? payloadRaw.trim() : "";
  if (!payload) {
    if (action === "url") return "URL is required";
    if (action === "command") return "Command is required";
    return "Prompt is required";
  }
  if (action === "url" && !isSafeAutomationUrl(payload)) {
    return "Only http(s) URLs can be opened";
  }
  return null;
}

export function normalizeInterval(value: unknown): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return DEFAULT_INTERVAL_MINUTES;
  return Math.min(
    MAX_INTERVAL_MINUTES,
    Math.max(MIN_INTERVAL_MINUTES, Math.floor(num)),
  );
}

export function automationId(now: number, random = Math.random): string {
  return `auto-${now.toString(36)}-${Math.floor(random() * 1e6).toString(36)}`;
}

export function pluginId(now: number, random = Math.random): string {
  return `plug-${now.toString(36)}-${Math.floor(random() * 1e6).toString(36)}`;
}

function normalizeTimestamp(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : fallback;
}

function normalizeLastRun(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

function fallbackName(payload: string): string {
  return payload.split("\n")[0].trim().slice(0, 60);
}

export function sortAutomations(entries: Automation[]): Automation[] {
  return [...entries].sort((a, b) => {
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
    if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
    return a.name.localeCompare(b.name);
  });
}

export function createAutomation(
  input: AutomationInput,
  now: number,
  id: string = automationId(now),
): Automation | null {
  if (!input || !isAutomationAction(input.action)) return null;
  const payload = typeof input.payload === "string" ? input.payload.trim() : "";
  if (validateActionPayload(input.action, payload) !== null) return null;
  const name = (input.name ?? "").trim() || fallbackName(payload);
  if (!name) return null;
  const trigger = isAutomationTrigger(input.trigger)
    ? input.trigger
    : "manual";
  return {
    id,
    name,
    description:
      typeof input.description === "string" ? input.description.trim() : "",
    action: input.action,
    payload,
    trigger,
    intervalMinutes: normalizeInterval(input.intervalMinutes),
    enabled: input.enabled !== false,
    tags: parseAutomationTags(input.tags),
    lastRunAt: normalizeLastRun(input.lastRunAt),
    createdAt: now,
    updatedAt: now,
  };
}

export function normalizeAutomations(
  raw: unknown,
  now = Date.now(),
): Automation[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const entries: Automation[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const id = typeof record.id === "string" ? record.id.trim() : "";
    if (!id || seen.has(id)) continue;
    const action = record.action;
    if (!isAutomationAction(action)) continue;
    const payload =
      typeof record.payload === "string" ? record.payload.trim() : "";
    if (validateActionPayload(action, payload) !== null) continue;
    const createdAt = normalizeTimestamp(record.createdAt, now);
    const name =
      (typeof record.name === "string" ? record.name.trim() : "") ||
      fallbackName(payload) ||
      "Untitled automation";
    seen.add(id);
    entries.push({
      id,
      name,
      description:
        typeof record.description === "string" ? record.description.trim() : "",
      action,
      payload,
      trigger: isAutomationTrigger(record.trigger)
        ? record.trigger
        : "manual",
      intervalMinutes: normalizeInterval(record.intervalMinutes),
      enabled: typeof record.enabled === "boolean" ? record.enabled : true,
      tags: parseAutomationTags(record.tags),
      lastRunAt: normalizeLastRun(record.lastRunAt),
      createdAt,
      updatedAt: normalizeTimestamp(record.updatedAt, createdAt),
    });
  }
  return sortAutomations(entries);
}

export function updateAutomation(
  entries: Automation[],
  id: string,
  patch: Partial<AutomationInput>,
  now: number,
): Automation[] {
  const existing = entries.find((entry) => entry.id === id);
  if (!existing) return entries;
  const action = patch.action !== undefined ? patch.action : existing.action;
  if (!isAutomationAction(action)) return entries;
  const payload =
    patch.payload !== undefined ? patch.payload.trim() : existing.payload;
  if (validateActionPayload(action, payload) !== null) return entries;
  const rawName = patch.name !== undefined ? patch.name : existing.name;
  const name = rawName.trim() || fallbackName(payload) || existing.name;
  const trigger =
    patch.trigger !== undefined ? patch.trigger : existing.trigger;
  if (!isAutomationTrigger(trigger)) return entries;
  const next: Automation[] = entries.map((entry) => {
    if (entry.id !== id) return entry;
    return {
      ...entry,
      name,
      description:
        patch.description !== undefined
          ? patch.description.trim()
          : entry.description,
      action,
      payload,
      trigger,
      intervalMinutes:
        patch.intervalMinutes !== undefined
          ? normalizeInterval(patch.intervalMinutes)
          : entry.intervalMinutes,
      enabled:
        patch.enabled !== undefined ? Boolean(patch.enabled) : entry.enabled,
      tags:
        patch.tags !== undefined ? parseAutomationTags(patch.tags) : entry.tags,
      lastRunAt:
        patch.lastRunAt !== undefined
          ? normalizeLastRun(patch.lastRunAt)
          : entry.lastRunAt,
      updatedAt: now,
    };
  });
  return sortAutomations(next);
}

export function deleteAutomation(
  entries: Automation[],
  id: string,
): Automation[] {
  const next = entries.filter((entry) => entry.id !== id);
  return next.length === entries.length ? entries : next;
}

export function toggleAutomationEnabled(
  entries: Automation[],
  id: string,
  now: number,
): Automation[] {
  const existing = entries.find((entry) => entry.id === id);
  if (!existing) return entries;
  const next = entries.map((entry) =>
    entry.id === id
      ? { ...entry, enabled: !entry.enabled, updatedAt: now }
      : entry,
  );
  return sortAutomations(next);
}

export function markAutomationRun(
  entries: Automation[],
  id: string,
  now: number,
): Automation[] {
  const existing = entries.find((entry) => entry.id === id);
  if (!existing) return entries;
  return entries.map((entry) =>
    entry.id === id ? { ...entry, lastRunAt: now } : entry,
  );
}

export function nextAutomationRunAt(automation: Automation): number | null {
  if (!automation.enabled || automation.trigger !== "interval") return null;
  const interval = normalizeInterval(automation.intervalMinutes);
  const base = automation.lastRunAt ?? automation.createdAt;
  return base + interval * 60_000;
}

export function isAutomationDue(
  automation: Automation,
  now: number,
): boolean {
  const next = nextAutomationRunAt(automation);
  return next !== null && now >= next;
}

export function dueAutomations(
  entries: Automation[],
  now: number,
): Automation[] {
  return entries
    .filter((entry) => isAutomationDue(entry, now))
    .sort((a, b) => {
      const nextA = nextAutomationRunAt(a) ?? Number.MAX_SAFE_INTEGER;
      const nextB = nextAutomationRunAt(b) ?? Number.MAX_SAFE_INTEGER;
      if (nextA !== nextB) return nextA - nextB;
      return a.name.localeCompare(b.name);
    });
}

export function formatInterval(minutes: number): string {
  const value = Math.max(1, Math.round(Number.isFinite(minutes) ? minutes : 1));
  if (value < 60) return `every ${value} min`;
  const hours = Math.floor(value / 60);
  const remainder = value % 60;
  return remainder === 0
    ? `every ${hours}h`
    : `every ${hours}h ${remainder}m`;
}

export function searchAutomations(
  entries: Automation[],
  query: string,
): Automation[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return sortAutomations(entries);
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  return sortAutomations(
    entries.filter((entry) => {
      const haystack = `${entry.name}\n${entry.description}\n${entry.action}\n${entry.trigger}\n${entry.payload}\n${entry.tags.join(" ")}`.toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    }),
  );
}

export function createBuiltinPlugins(now: number): Plugin[] {
  return BUILTIN_PLUGIN_DEFS.map((def) => ({
    ...def,
    tags: [...def.tags],
    enabled: true,
    builtin: true,
    createdAt: now,
    updatedAt: now,
  }));
}

export function sortPlugins(entries: Plugin[]): Plugin[] {
  return [...entries].sort((a, b) => {
    if (Boolean(a.builtin) !== Boolean(b.builtin)) return a.builtin ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export function createPlugin(
  input: PluginInput,
  now: number,
  id: string = pluginId(now),
): Plugin | null {
  if (!input || !isAutomationAction(input.action)) return null;
  const payload = typeof input.payload === "string" ? input.payload.trim() : "";
  if (validateActionPayload(input.action, payload) !== null) return null;
  const name = (input.name ?? "").trim() || fallbackName(payload);
  if (!name) return null;
  return {
    id,
    name,
    description:
      typeof input.description === "string" ? input.description.trim() : "",
    action: input.action,
    payload,
    tags: parseAutomationTags(input.tags),
    enabled: input.enabled !== false,
    ...(input.builtin ? { builtin: true } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

export function normalizePlugins(raw: unknown, now = Date.now()): Plugin[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const entries: Plugin[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const id = typeof record.id === "string" ? record.id.trim() : "";
    if (!id || seen.has(id)) continue;
    const action = record.action;
    if (!isAutomationAction(action)) continue;
    const payload =
      typeof record.payload === "string" ? record.payload.trim() : "";
    if (validateActionPayload(action, payload) !== null) continue;
    const createdAt = normalizeTimestamp(record.createdAt, now);
    const name =
      (typeof record.name === "string" ? record.name.trim() : "") ||
      fallbackName(payload) ||
      "Untitled plugin";
    seen.add(id);
    entries.push({
      id,
      name,
      description:
        typeof record.description === "string" ? record.description.trim() : "",
      action,
      payload,
      tags: parseAutomationTags(record.tags),
      enabled: typeof record.enabled === "boolean" ? record.enabled : true,
      ...(record.builtin ? { builtin: true } : {}),
      createdAt,
      updatedAt: normalizeTimestamp(record.updatedAt, createdAt),
    });
  }
  return sortPlugins(entries);
}

export function updatePlugin(
  entries: Plugin[],
  id: string,
  patch: Partial<PluginInput>,
  now: number,
): Plugin[] {
  const existing = entries.find((entry) => entry.id === id);
  if (!existing) return entries;
  const action = patch.action !== undefined ? patch.action : existing.action;
  if (!isAutomationAction(action)) return entries;
  const payload =
    patch.payload !== undefined ? patch.payload.trim() : existing.payload;
  if (validateActionPayload(action, payload) !== null) return entries;
  const rawName = patch.name !== undefined ? patch.name : existing.name;
  const name = rawName.trim() || fallbackName(payload) || existing.name;
  const next = entries.map((entry) => {
    if (entry.id !== id) return entry;
    return {
      ...entry,
      name,
      description:
        patch.description !== undefined
          ? patch.description.trim()
          : entry.description,
      action,
      payload,
      tags:
        patch.tags !== undefined ? parseAutomationTags(patch.tags) : entry.tags,
      enabled:
        patch.enabled !== undefined ? Boolean(patch.enabled) : entry.enabled,
      updatedAt: now,
    };
  });
  return sortPlugins(next);
}

export function deletePlugin(entries: Plugin[], id: string): Plugin[] {
  const next = entries.filter((entry) => entry.id !== id);
  return next.length === entries.length ? entries : next;
}

export function togglePluginEnabled(
  entries: Plugin[],
  id: string,
  now: number,
): Plugin[] {
  const existing = entries.find((entry) => entry.id === id);
  if (!existing) return entries;
  const next = entries.map((entry) =>
    entry.id === id
      ? { ...entry, enabled: !entry.enabled, updatedAt: now }
      : entry,
  );
  return sortPlugins(next);
}

export function searchPlugins(entries: Plugin[], query: string): Plugin[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return sortPlugins(entries);
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  return sortPlugins(
    entries.filter((entry) => {
      const haystack = `${entry.name}\n${entry.description}\n${entry.action}\n${entry.payload}\n${entry.tags.join(" ")}`.toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    }),
  );
}

export function automationInputFromPlugin(plugin: Plugin): AutomationInput {
  return {
    name: plugin.name,
    description: plugin.description,
    action: plugin.action,
    payload: plugin.payload,
    trigger: "manual",
    enabled: true,
    tags: plugin.tags,
  };
}

export function automationFromPlugin(
  plugin: Plugin,
  now: number,
  id?: string,
): Automation | null {
  return id
    ? createAutomation(automationInputFromPlugin(plugin), now, id)
    : createAutomation(automationInputFromPlugin(plugin), now);
}

export function allWorkspaceTags(
  automations: Automation[],
  plugins: Plugin[],
): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  const add = (tag: string) => {
    const key = tag.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    tags.push(tag);
  };
  for (const entry of automations) entry.tags.forEach(add);
  for (const entry of plugins) entry.tags.forEach(add);
  return tags.sort((a, b) => a.localeCompare(b));
}

export function summarizeAutomationWorkspace(
  automations: Automation[],
  plugins: Plugin[],
  now: number,
): {
  automations: number;
  enabledAutomations: number;
  scheduled: number;
  dueNow: number;
  plugins: number;
  enabledPlugins: number;
  tags: string[];
} {
  return {
    automations: automations.length,
    enabledAutomations: automations.filter((entry) => entry.enabled).length,
    scheduled: automations.filter(
      (entry) => entry.enabled && entry.trigger === "interval",
    ).length,
    dueNow: automations.filter((entry) => isAutomationDue(entry, now)).length,
    plugins: plugins.length,
    enabledPlugins: plugins.filter((entry) => entry.enabled).length,
    tags: allWorkspaceTags(automations, plugins),
  };
}

export function automationPrefKey(scopeId: string): string {
  return `automations:${scopeId.trim() || "default"}`;
}

export function pluginPrefKey(scopeId: string): string {
  return `plugins:${scopeId.trim() || "default"}`;
}
