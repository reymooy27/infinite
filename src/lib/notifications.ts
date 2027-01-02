export type NotificationKind =
  | "agent"
  | "question"
  | "permission"
  | "terminal"
  | "system";

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  tag: string;
  kind: NotificationKind;
  createdAt: number;
  read: boolean;
}

export interface NotificationInput {
  title: string;
  body: string;
  tag?: string;
  kind?: NotificationKind;
}

export interface NotificationFilters {
  read?: "all" | "unread" | "read";
  kind?: string;
  search?: string;
}

export const NOTIFICATION_KINDS: readonly NotificationKind[] = [
  "agent",
  "question",
  "permission",
  "terminal",
  "system",
];

export const NOTIFICATION_KIND_LABELS: Record<NotificationKind, string> = {
  agent: "Agent",
  question: "Question",
  permission: "Permission",
  terminal: "Terminal",
  system: "System",
};

export const NOTIFICATION_LIMIT = 100;
export const NOTIFICATION_PREF_KEY = "notifications";

export function isNotificationKind(value: unknown): value is NotificationKind {
  return (
    value === "agent" ||
    value === "question" ||
    value === "permission" ||
    value === "terminal" ||
    value === "system"
  );
}

export function inferNotificationKind(
  tagRaw: unknown,
  titleRaw?: unknown,
): NotificationKind {
  const tag = typeof tagRaw === "string" ? tagRaw.toLowerCase() : "";
  const title = typeof titleRaw === "string" ? titleRaw.toLowerCase() : "";
  const haystack = `${tag} ${title}`;
  if (haystack.includes("question")) return "question";
  if (haystack.includes("permission")) return "permission";
  if (
    tag.includes("terminal") ||
    tag.includes("claude-code") ||
    tag.includes("bell")
  ) {
    return "terminal";
  }
  if (
    haystack.includes("opencode") ||
    haystack.includes("agent") ||
    haystack.includes("harness") ||
    haystack.includes("thread") ||
    haystack.includes("claude") ||
    haystack.includes("codex")
  ) {
    return "agent";
  }
  return "system";
}

function clipText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const cleaned = value.replace(/\s+/g, " ").trim();
  if (cleaned.length <= max) return cleaned;
  return `${cleaned.slice(0, max - 1)}…`;
}

export function notificationId(now: number, random = Math.random): string {
  return `ntf-${now.toString(36)}-${Math.floor(random() * 1e6).toString(36)}`;
}

export function sortNotifications(entries: AppNotification[]): AppNotification[] {
  return [...entries].sort((a, b) => {
    if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
    return a.id.localeCompare(b.id);
  });
}

export function createNotification(
  input: NotificationInput,
  now: number,
  id: string = notificationId(now),
): AppNotification | null {
  if (!input) return null;
  const title = clipText(input.title, 160);
  const body = clipText(input.body, 500);
  if (!title && !body) return null;
  const tag = clipText(input.tag ?? "general", 80) || "general";
  const kind = isNotificationKind(input.kind)
    ? input.kind
    : inferNotificationKind(tag, title || body);
  return {
    id,
    title: title || "Notification",
    body,
    tag,
    kind,
    createdAt: now,
    read: false,
  };
}

export function normalizeNotifications(
  raw: unknown,
  now = Date.now(),
): AppNotification[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const entries: AppNotification[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const id = typeof record.id === "string" ? record.id.trim() : "";
    if (!id || seen.has(id)) continue;
    const title = clipText(record.title, 160);
    const body = clipText(record.body, 500);
    if (!title && !body) continue;
    const tag = clipText(record.tag ?? "general", 80) || "general";
    const createdAt =
      typeof record.createdAt === "number" &&
      Number.isFinite(record.createdAt) &&
      record.createdAt >= 0
        ? record.createdAt
        : now;
    seen.add(id);
    entries.push({
      id,
      title: title || "Notification",
      body,
      tag,
      kind: isNotificationKind(record.kind)
        ? record.kind
        : inferNotificationKind(tag, title || body),
      createdAt,
      read: typeof record.read === "boolean" ? record.read : false,
    });
  }
  return sortNotifications(entries).slice(0, NOTIFICATION_LIMIT);
}

export function recordNotification(
  entries: AppNotification[],
  input: NotificationInput,
  now: number,
  id?: string,
): AppNotification[] {
  const next = id
    ? createNotification(input, now, id)
    : createNotification(input, now);
  if (!next) return entries;
  const existingIndex = entries.findIndex(
    (entry) => !entry.read && entry.tag === next.tag,
  );
  if (existingIndex >= 0) {
    const existing = entries[existingIndex];
    const replaced: AppNotification = {
      ...existing,
      title: next.title,
      body: next.body,
      kind: next.kind,
      createdAt: now,
      read: false,
    };
    return sortNotifications(
      entries.map((entry, index) => (index === existingIndex ? replaced : entry)),
    );
  }
  return sortNotifications([next, ...entries]).slice(0, NOTIFICATION_LIMIT);
}

export function markNotificationRead(
  entries: AppNotification[],
  id: string,
  read = true,
): AppNotification[] {
  let changed = false;
  const next = entries.map((entry) => {
    if (entry.id !== id || entry.read === read) return entry;
    changed = true;
    return { ...entry, read };
  });
  return changed ? next : entries;
}

export function markAllNotificationsRead(
  entries: AppNotification[],
): AppNotification[] {
  if (!entries.some((entry) => !entry.read)) return entries;
  return entries.map((entry) =>
    entry.read ? entry : { ...entry, read: true },
  );
}

export function deleteNotification(
  entries: AppNotification[],
  id: string,
): AppNotification[] {
  const next = entries.filter((entry) => entry.id !== id);
  return next.length === entries.length ? entries : next;
}

export function filterNotifications(
  entries: AppNotification[],
  filters: NotificationFilters = {},
): AppNotification[] {
  const read = filters.read ?? "all";
  const kind = filters.kind?.trim().toLowerCase();
  const search = filters.search?.trim().toLowerCase();
  const tokens = search ? search.split(/\s+/).filter(Boolean) : [];
  return sortNotifications(entries).filter((entry) => {
    if (read === "unread" && entry.read) return false;
    if (read === "read" && !entry.read) return false;
    if (kind && kind !== "all" && entry.kind !== kind) return false;
    if (tokens.length > 0) {
      const haystack = `${entry.title}\n${entry.body}\n${entry.kind}\n${entry.tag}`.toLowerCase();
      if (!tokens.every((token) => haystack.includes(token))) return false;
    }
    return true;
  });
}

export function summarizeNotifications(entries: AppNotification[]): {
  total: number;
  unread: number;
  read: number;
  byKind: Record<NotificationKind, number>;
} {
  const byKind: Record<NotificationKind, number> = {
    agent: 0,
    question: 0,
    permission: 0,
    terminal: 0,
    system: 0,
  };
  let unread = 0;
  for (const entry of entries) {
    if (!entry.read) unread += 1;
    byKind[entry.kind] += 1;
  }
  return {
    total: entries.length,
    unread,
    read: entries.length - unread,
    byKind,
  };
}

/** Alerts raised since `since` that the snackbar hasn't shown yet. */
export function newNotifications(
  entries: AppNotification[],
  since: number,
  shown: ReadonlySet<string>,
): AppNotification[] {
  return entries.filter(
    (entry) => entry.createdAt >= since && !shown.has(entry.id),
  );
}

export function unreadNotificationCount(entries: AppNotification[]): number {
  return entries.reduce((count, entry) => count + (entry.read ? 0 : 1), 0);
}

export function formatNotificationTime(isoTs: number, now = Date.now()): string {
  if (!Number.isFinite(isoTs) || isoTs < 0) return "—";
  const diff = Math.max(0, now - isoTs);
  if (diff < 60_000) return "just now";
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(isoTs).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}
