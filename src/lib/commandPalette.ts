export const WORKSPACE_PANEL_EVENT = "infinite-workspace-panel";

export type WorkspacePanelId =
  | "agent"
  | "orchestrator"
  | "terminal"
  | "git"
  | "code";

export const WORKSPACE_PANEL_IDS: readonly WorkspacePanelId[] = [
  "agent",
  "orchestrator",
  "terminal",
  "git",
  "code",
];

export function isWorkspacePanelId(value: unknown): value is WorkspacePanelId {
  return (
    value === "agent" ||
    value === "orchestrator" ||
    value === "terminal" ||
    value === "git" ||
    value === "code"
  );
}

export type CommandCategory =
  | "workspace"
  | "panel"
  | "project"
  | "task"
  | "navigation"
  | "settings";

export interface PaletteCommand {
  id: string;
  title: string;
  subtitle?: string;
  category: CommandCategory;
  keywords?: readonly string[];
  shortcut?: string;
  action: () => void;
}

export interface CommandGroup {
  category: CommandCategory;
  label: string;
  commands: PaletteCommand[];
}

export const COMMAND_CATEGORY_ORDER: readonly CommandCategory[] = [
  "workspace",
  "panel",
  "project",
  "task",
  "navigation",
  "settings",
];

export const COMMAND_CATEGORY_LABELS: Record<CommandCategory, string> = {
  workspace: "Workspace",
  panel: "Panels",
  project: "Projects",
  task: "Tasks",
  navigation: "Navigate",
  settings: "Settings",
};

export function normalizeCommandText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function tokenize(value: string): string[] {
  return normalizeCommandText(value).split(" ").filter(Boolean);
}

function isSubsequence(needle: string, haystack: string): boolean {
  if (!needle) return true;
  if (needle.length > haystack.length) return false;
  let index = 0;
  for (let i = 0; i < haystack.length && index < needle.length; i += 1) {
    if (haystack[i] === needle[index]) index += 1;
  }
  return index === needle.length;
}

function wordStarts(haystack: string, token: string): boolean {
  if (!token) return false;
  return haystack
    .split(/[^a-z0-9]+/)
    .some((word) => word.length > 0 && word.startsWith(token));
}

function commandFields(command: PaletteCommand) {
  const title = normalizeCommandText(command.title);
  const subtitle = normalizeCommandText(command.subtitle ?? "");
  const keywords = (command.keywords ?? []).map(normalizeCommandText).filter(Boolean);
  const id = normalizeCommandText(command.id);
  return { title, subtitle, keywords, id };
}

function scoreToken(
  token: string,
  fields: ReturnType<typeof commandFields>,
): number {
  const { title, subtitle, keywords, id } = fields;
  let score = 0;

  if (title === token) {
    score = Math.max(score, 140);
  } else if (title.startsWith(token)) {
    score = Math.max(score, 110);
  } else if (wordStarts(title, token)) {
    score = Math.max(score, 95);
  } else if (title.includes(token)) {
    score = Math.max(score, 75);
  } else if (token.length >= 2 && isSubsequence(token, title)) {
    score = Math.max(score, 25);
  }

  if (keywords.some((keyword) => keyword === token)) {
    score = Math.max(score, 90);
  } else if (keywords.some((keyword) => keyword.startsWith(token))) {
    score = Math.max(score, 70);
  } else if (keywords.some((keyword) => keyword.includes(token))) {
    score = Math.max(score, 50);
  } else if (keywords.some((keyword) => wordStarts(keyword, token))) {
    score = Math.max(score, 55);
  }

  if (subtitle.includes(token)) {
    score = Math.max(score, 45);
  }

  if (id.includes(token)) {
    score = Math.max(score, 35);
  }

  return score;
}

/**
 * Score how well a command matches a query. Returns null when any query token
 * fails to match. An empty query matches everything with score 0.
 */
export function scoreCommandMatch(
  command: PaletteCommand,
  query: string,
): number | null {
  const normalized = normalizeCommandText(query);
  if (!normalized) return 0;
  const tokens = tokenize(normalized);
  if (tokens.length === 0) return 0;

  const fields = commandFields(command);
  let tokenScore = 0;
  for (const token of tokens) {
    const tokenMatch = scoreToken(token, fields);
    if (tokenMatch <= 0) return null;
    tokenScore += tokenMatch;
  }

  let bonus = 0;
  if (fields.title === normalized) bonus += 250;
  else if (fields.title.startsWith(normalized)) bonus += 120;
  else if (fields.title.includes(normalized)) bonus += 60;

  const haystack = [
    fields.title,
    fields.subtitle,
    fields.keywords.join(" "),
    fields.id,
  ]
    .filter(Boolean)
    .join(" ");
  if (haystack.includes(normalized)) bonus += 15;

  return tokenScore + bonus;
}

/**
 * Rank commands for a query. Empty queries preserve the source order;
 * non-empty queries sort by match score then original order.
 */
export function rankCommands(
  commands: readonly PaletteCommand[],
  query: string,
): PaletteCommand[] {
  const normalized = normalizeCommandText(query);
  if (!normalized) return [...commands];

  const scored: Array<{
    command: PaletteCommand;
    score: number;
    order: number;
  }> = [];

  commands.forEach((command, order) => {
    const score = scoreCommandMatch(command, normalized);
    if (score !== null) scored.push({ command, score, order });
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.order - b.order;
  });

  return scored.map((entry) => entry.command);
}

export function filterCommands(
  commands: readonly PaletteCommand[],
  query: string,
): PaletteCommand[] {
  return rankCommands(commands, query);
}

export function groupCommands(
  commands: readonly PaletteCommand[],
  query: string,
): CommandGroup[] {
  const ranked = rankCommands(commands, query);
  const groups: CommandGroup[] = [];
  for (const category of COMMAND_CATEGORY_ORDER) {
    const categoryCommands = ranked.filter(
      (command) => command.category === category,
    );
    if (categoryCommands.length === 0) continue;
    groups.push({
      category,
      label: COMMAND_CATEGORY_LABELS[category],
      commands: categoryCommands,
    });
  }
  return groups;
}

export function flattenCommandGroups(groups: readonly CommandGroup[]): PaletteCommand[] {
  const result: PaletteCommand[] = [];
  for (const group of groups) {
    for (const command of group.commands) result.push(command);
  }
  return result;
}

export function clampPaletteIndex(index: number, total: number): number {
  if (total <= 0) return -1;
  if (!Number.isFinite(index)) return 0;
  const rounded = Math.trunc(index);
  if (rounded < 0) return 0;
  if (rounded >= total) return total - 1;
  return rounded;
}

export function movePaletteIndex(
  current: number,
  delta: number,
  total: number,
): number {
  if (total <= 0) return -1;
  const base = current < 0 || current >= total ? 0 : current;
  const next = (base + delta) % total;
  return next < 0 ? next + total : next;
}

export function movePaletteIndexByStep(
  current: number,
  direction: 1 | -1,
  total: number,
): number {
  return movePaletteIndex(current, direction, total);
}
