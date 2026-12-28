export interface MemoryEntry {
  id: string;
  title: string;
  content: string;
  tags: string[];
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface MemoryEntryInput {
  title: string;
  content: string;
  tags?: string[] | string;
  pinned?: boolean;
}

export interface MemorySummary {
  total: number;
  pinned: number;
  tags: string[];
}

export function parseTagInput(raw: unknown): string[] {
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

export function memoryId(now: number, random = Math.random): string {
  return `mem-${now.toString(36)}-${Math.floor(random() * 1e6).toString(36)}`;
}

function normalizeTimestamp(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : fallback;
}

export function sortMemoryEntries(entries: MemoryEntry[]): MemoryEntry[] {
  return [...entries].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
    return a.title.localeCompare(b.title);
  });
}

export function normalizeMemoryEntries(
  raw: unknown,
  now = Date.now(),
): MemoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const entries: MemoryEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const id = typeof record.id === "string" ? record.id.trim() : "";
    if (!id || seen.has(id)) continue;
    const title = typeof record.title === "string" ? record.title.trim() : "";
    const content =
      typeof record.content === "string" ? record.content.trim() : "";
    if (!title && !content) continue;
    const createdAt = normalizeTimestamp(record.createdAt, now);
    seen.add(id);
    entries.push({
      id,
      title: title || content.split("\n")[0].slice(0, 60),
      content,
      tags: parseTagInput(record.tags),
      pinned: Boolean(record.pinned),
      createdAt,
      updatedAt: normalizeTimestamp(record.updatedAt, createdAt),
    });
  }
  return sortMemoryEntries(entries);
}

export function createMemoryEntry(
  input: MemoryEntryInput,
  now: number,
  id: string = memoryId(now),
): MemoryEntry | null {
  const title = input.title.trim();
  const content = input.content.trim();
  if (!title && !content) return null;
  return {
    id,
    title: title || content.split("\n")[0].slice(0, 60),
    content,
    tags: parseTagInput(input.tags),
    pinned: Boolean(input.pinned),
    createdAt: now,
    updatedAt: now,
  };
}

export function updateMemoryEntry(
  entries: MemoryEntry[],
  id: string,
  patch: Partial<MemoryEntryInput>,
  now: number,
): MemoryEntry[] {
  let changed = false;
  const next = entries.map((entry) => {
    if (entry.id !== id) return entry;
    changed = true;
    const nextTitle =
      patch.title !== undefined ? patch.title.trim() : entry.title;
    const nextContent =
      patch.content !== undefined ? patch.content.trim() : entry.content;
    return {
      ...entry,
      title: nextTitle || nextContent.split("\n")[0].slice(0, 60),
      content: nextContent,
      tags: patch.tags !== undefined ? parseTagInput(patch.tags) : entry.tags,
      pinned: patch.pinned !== undefined ? Boolean(patch.pinned) : entry.pinned,
      updatedAt: now,
    };
  });
  return changed ? sortMemoryEntries(next) : entries;
}

export function deleteMemoryEntry(
  entries: MemoryEntry[],
  id: string,
): MemoryEntry[] {
  const next = entries.filter((entry) => entry.id !== id);
  return next.length === entries.length ? entries : next;
}

export function togglePinnedMemory(
  entries: MemoryEntry[],
  id: string,
  now: number,
): MemoryEntry[] {
  let changed = false;
  const next = entries.map((entry) => {
    if (entry.id !== id) return entry;
    changed = true;
    return { ...entry, pinned: !entry.pinned, updatedAt: now };
  });
  return changed ? sortMemoryEntries(next) : entries;
}

export interface MemoryMatch {
  entry: MemoryEntry;
  score: number;
}

export function searchMemoryEntries(
  entries: MemoryEntry[],
  query: string,
): MemoryEntry[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return sortMemoryEntries(entries);
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const matches: MemoryMatch[] = [];
  for (const entry of entries) {
    const title = entry.title.toLowerCase();
    const content = entry.content.toLowerCase();
    const tags = entry.tags.map((tag) => tag.toLowerCase()).join(" ");
    const haystack = `${title}\n${content}\n${tags}`;
    if (!tokens.every((token) => haystack.includes(token))) continue;
    let score = entry.pinned ? 100 : 0;
    for (const token of tokens) {
      if (title === token) score += 40;
      else if (title.startsWith(token)) score += 30;
      else if (title.includes(token)) score += 20;
      if (tags.split(" ").includes(token)) score += 15;
      if (content.includes(token)) score += 5;
    }
    matches.push({ entry, score });
  }
  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.entry.updatedAt !== a.entry.updatedAt) {
      return b.entry.updatedAt - a.entry.updatedAt;
    }
    return a.entry.title.localeCompare(b.entry.title);
  });
  return matches.map((match) => match.entry);
}

export function allMemoryTags(entries: MemoryEntry[]): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const entry of entries) {
    for (const tag of entry.tags) {
      const key = tag.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      tags.push(tag);
    }
  }
  return tags.sort((a, b) => a.localeCompare(b));
}

export function summarizeMemory(entries: MemoryEntry[]): MemorySummary {
  return {
    total: entries.length,
    pinned: entries.filter((entry) => entry.pinned).length,
    tags: allMemoryTags(entries),
  };
}

export function buildMemoryContext(
  entries: MemoryEntry[],
  options?: { pinnedOnly?: boolean },
): string {
  const selected = sortMemoryEntries(
    options?.pinnedOnly
      ? entries.filter((entry) => entry.pinned)
      : entries,
  );
  if (selected.length === 0) return "";
  const sections = selected.map((entry) => {
    const header = entry.pinned ? `${entry.title} (pinned)` : entry.title;
    const lines = [`### ${header}`];
    if (entry.tags.length > 0) lines.push(`Tags: ${entry.tags.join(", ")}`);
    if (entry.content) {
      if (entry.tags.length > 0) lines.push("");
      lines.push(entry.content);
    }
    return lines.join("\n");
  });
  return `## Project memory\n\n${sections.join("\n\n")}`;
}
