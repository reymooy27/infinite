export interface EditorTab {
  path: string;
  content: string;
  loading: boolean;
  error: string;
  editContent: string | null;
}

export function createLoadingTab(path: string): EditorTab {
  return {
    path,
    content: "",
    loading: true,
    error: "",
    editContent: null,
  };
}

export function isTabDirty(tab: EditorTab): boolean {
  return (
    tab.editContent !== null &&
    !tab.loading &&
    tab.editContent !== tab.content
  );
}

export function openEditorTab(tabs: EditorTab[], path: string): EditorTab[] {
  if (tabs.some((tab) => tab.path === path)) return tabs;
  return [...tabs, createLoadingTab(path)];
}

export function updateEditorTab(
  tabs: EditorTab[],
  path: string,
  patch: Partial<Omit<EditorTab, "path">>,
): EditorTab[] {
  return tabs.map((tab) => (tab.path === path ? { ...tab, ...patch } : tab));
}

export function closeEditorTab(
  tabs: EditorTab[],
  activePath: string | null,
  path: string,
): { tabs: EditorTab[]; activePath: string | null } {
  const index = tabs.findIndex((tab) => tab.path === path);
  if (index === -1) return { tabs, activePath };
  const nextTabs = tabs.filter((tab) => tab.path !== path);
  if (activePath !== path) return { tabs: nextTabs, activePath };
  if (nextTabs.length === 0) return { tabs: nextTabs, activePath: null };
  const nextIndex = Math.min(index, nextTabs.length - 1);
  return { tabs: nextTabs, activePath: nextTabs[nextIndex]?.path ?? null };
}

export function nextTabPath(
  tabs: EditorTab[],
  activePath: string | null,
  delta: number,
): string | null {
  if (tabs.length === 0) return null;
  const currentIndex = tabs.findIndex((tab) => tab.path === activePath);
  if (currentIndex === -1) return tabs[0]?.path ?? null;
  const nextIndex = (currentIndex + delta + tabs.length) % tabs.length;
  return tabs[nextIndex]?.path ?? null;
}

export function removeEditorTabsUnder(
  tabs: EditorTab[],
  activePath: string | null,
  targetPath: string,
): { tabs: EditorTab[]; activePath: string | null } {
  const matches = (tab: EditorTab) =>
    tab.path === targetPath || tab.path.startsWith(`${targetPath}/`);
  const firstIndex = tabs.findIndex(matches);
  if (firstIndex === -1) return { tabs, activePath };
  const removedActive =
    activePath !== null && tabs.some((tab) => matches(tab) && tab.path === activePath);
  const nextTabs = tabs.filter((tab) => !matches(tab));
  if (!removedActive) return { tabs: nextTabs, activePath };
  if (nextTabs.length === 0) return { tabs: nextTabs, activePath: null };
  const nextIndex = Math.min(firstIndex, nextTabs.length - 1);
  return { tabs: nextTabs, activePath: nextTabs[nextIndex]?.path ?? null };
}

export function normalizeEditorTabs(raw: unknown): EditorTab[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const tabs: EditorTab[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    if (typeof record.path !== "string" || !record.path.trim()) continue;
    const path = record.path;
    if (seen.has(path)) continue;
    seen.add(path);
    tabs.push({
      path,
      content: typeof record.content === "string" ? record.content : "",
      loading: Boolean(record.loading),
      error: typeof record.error === "string" ? record.error : "",
      editContent:
        typeof record.editContent === "string" ? record.editContent : null,
    });
  }
  return tabs;
}

export interface QuickOpenCandidate {
  path: string;
  name?: string;
  isDir?: boolean;
}

function baseName(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? path : path.slice(index + 1);
}

function subsequenceScore(haystack: string, needle: string): number | null {
  let cursor = 0;
  let gapPenalty = 0;
  let lastIndex = -1;
  for (const char of needle) {
    const found = haystack.indexOf(char, cursor);
    if (found === -1) return null;
    if (lastIndex !== -1) gapPenalty += found - lastIndex - 1;
    lastIndex = found;
    cursor = found + 1;
  }
  return gapPenalty;
}

function scoreCandidate(path: string, query: string): number | null {
  const lowerPath = path.toLowerCase();
  const lowerQuery = query.toLowerCase();
  if (!lowerQuery) return 0;
  const lowerName = baseName(path).toLowerCase();
  if (lowerName === lowerQuery) return 1000;
  if (lowerName.startsWith(lowerQuery)) return 900 - lowerName.length;
  const nameIndex = lowerName.indexOf(lowerQuery);
  if (nameIndex !== -1) return 800 - nameIndex * 2 - lowerName.length;
  const pathIndex = lowerPath.indexOf(lowerQuery);
  if (pathIndex !== -1) return 600 - pathIndex;
  const gap = subsequenceScore(lowerPath, lowerQuery);
  if (gap !== null) return 400 - gap * 5 - lowerPath.length;
  return null;
}

export function filterQuickOpenCandidates<T extends QuickOpenCandidate>(
  entries: T[],
  query: string,
  limit = 50,
): T[] {
  const trimmed = query.trim();
  const unique: T[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (entry.isDir) continue;
    if (seen.has(entry.path)) continue;
    seen.add(entry.path);
    unique.push(entry);
  }
  if (!trimmed) {
    return unique.slice(0, limit);
  }
  const scored: { entry: T; score: number }[] = [];
  for (const entry of unique) {
    const score = scoreCandidate(entry.path, trimmed);
    if (score !== null) scored.push({ entry, score });
  }
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const nameDiff = baseName(a.entry.path).length - baseName(b.entry.path).length;
    if (nameDiff !== 0) return nameDiff;
    return a.entry.path.localeCompare(b.entry.path);
  });
  return scored.slice(0, limit).map((item) => item.entry);
}

export function moveQuickOpenIndex(
  current: number,
  delta: number,
  length: number,
): number {
  if (length <= 0) return 0;
  return (current + delta + length) % length;
}

export function quickOpenSuggestions(
  recentPaths: string[],
  openPaths: string[],
  limit = 8,
): QuickOpenCandidate[] {
  const seen = new Set<string>();
  const result: QuickOpenCandidate[] = [];
  for (const path of [...recentPaths, ...openPaths]) {
    if (!path || seen.has(path)) continue;
    seen.add(path);
    result.push({ path, name: baseName(path) });
    if (result.length >= limit) break;
  }
  return result;
}
