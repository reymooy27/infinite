// Per-user model preferences for the OpenCode model picker.
// Bookmarks and last-used timestamps live in localStorage, keyed by model label.
const STORAGE_KEY = "infinite.model-prefs";
const MAX_LAST_USED = 100;

interface ModelPrefs {
  bookmarks: string[];
  lastUsed: Record<string, number>;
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
    };
  } catch {
    cache = { bookmarks: [], lastUsed: {} };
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

export function getBookmarks(): string[] {
  return [...load().bookmarks];
}

export function getLastUsed(): Record<string, number> {
  return { ...load().lastUsed };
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