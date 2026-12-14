import type { HarnessModel } from "@infinite/shared";

// Per-user model preferences for the OpenCode model picker.
// Bookmarks and last-used timestamps live in localStorage, keyed by model label.
const STORAGE_KEY = "infinite.model-prefs";
const CATALOG_KEY = "infinite.model-catalog";
const MAX_LAST_USED = 100;
const MAX_CACHED_MODELS = 500;

interface SelectedModel {
  label: string;
  variant?: string;
}

interface ModelPrefs {
  bookmarks: string[];
  lastUsed: Record<string, number>;
  selected: Record<string, SelectedModel>;
  harnessSelected: Record<string, SelectedModel>;
}

let cache: ModelPrefs | null = null;

function load(): ModelPrefs {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<ModelPrefs>) : {};
    cache = {
      bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
      lastUsed:
        parsed.lastUsed && typeof parsed.lastUsed === "object" ? parsed.lastUsed : {},
      selected:
        parsed.selected && typeof parsed.selected === "object" ? parsed.selected : {},
      harnessSelected:
        parsed.harnessSelected && typeof parsed.harnessSelected === "object"
          ? parsed.harnessSelected
          : {},
    };
  } catch {
    cache = { bookmarks: [], lastUsed: {}, selected: {}, harnessSelected: {} };
  }
  return cache;
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache ?? {}));
  } catch {
    /* quota or privacy mode — preferences stay in memory */
  }
}

// Last known OpenCode model catalog, persisted so the picker still works while
// the server is stopped (it is refreshed whenever a live catalog loads).
export function getCachedCatalog(): HarnessModel[] {
  try {
    const raw = localStorage.getItem(CATALOG_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return Array.isArray(parsed) ? (parsed as HarnessModel[]) : [];
  } catch {
    return [];
  }
}

export function setCachedCatalog(models: HarnessModel[]) {
  try {
    localStorage.setItem(
      CATALOG_KEY,
      JSON.stringify(models.slice(0, MAX_CACHED_MODELS)),
    );
  } catch {
    /* quota or privacy mode — cache stays in memory for this session */
  }
}

export function getBookmarks(): string[] {
  return [...load().bookmarks];
}

export function getLastUsed(): Record<string, number> {
  return { ...load().lastUsed };
}

export function getSelectedModel(projectId: string): SelectedModel | null {
  return load().selected[projectId] ?? null;
}

export function setSelectedModel(projectId: string, label: string, variant?: string) {
  const prefs = load();
  prefs.selected[projectId] = variant ? { label, variant } : { label };
  save();
}

/** Last model picked for a non-opencode harness (claude/codex), keyed by harness. */
export function getHarnessModel(harness: string): SelectedModel | null {
  return load().harnessSelected[harness] ?? null;
}

export function setHarnessModel(harness: string, label: string) {
  const prefs = load();
  prefs.harnessSelected[harness] = { label };
  save();
}

/** Toggle a model bookmark and return the new bookmarked state. */
export function toggleBookmark(label: string): boolean {
  const prefs = load();
  const idx = prefs.bookmarks.indexOf(label);
  if (idx >= 0) {
    prefs.bookmarks.splice(idx, 1);
    save();
    return false;
  }
  prefs.bookmarks.push(label);
  save();
  return true;
}

/** Record that a model was selected, so the picker can order by recency. */
export function markModelUsed(label: string) {
  const prefs = load();
  prefs.lastUsed[label] = Date.now();
  const entries = Object.entries(prefs.lastUsed);
  if (entries.length > MAX_LAST_USED) {
    entries.sort((a, b) => b[1] - a[1]);
    prefs.lastUsed = Object.fromEntries(entries.slice(0, MAX_LAST_USED));
  }
  save();
}