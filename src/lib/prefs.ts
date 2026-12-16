import { api } from "@/lib/api";

// Cross-device UI state. The server (`/api/prefs`) is the source of truth, but
// each key is mirrored to localStorage so synchronous readers keep working
// before the hydrate round-trip lands and while the server is unreachable.
const PREFIX = "infinite-pref:";

const cache = new Map<string, unknown>();

function lsGet(key: string): unknown {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

function lsSet(key: string, value: unknown) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* quota/privacy — cache stays in memory */
  }
}

/** Synchronous read; localStorage mirror is the instant value. */
export function getPref<T>(key: string, fallback: T): T {
  if (cache.has(key)) return cache.get(key) as T;
  const local = lsGet(key);
  if (local !== undefined) {
    cache.set(key, local);
    return local as T;
  }
  return fallback;
}

/** Write through: cache + localStorage now, server in the background. */
export function setPref(key: string, value: unknown) {
  cache.set(key, value);
  lsSet(key, value);
  void api.put(`/api/prefs/${encodeURIComponent(key)}`, { value }).catch(() => {
    /* offline / server down — localStorage keeps the local value */
  });
}

/**
 * Pull every stored preference once at startup and overwrite the cache.
 * Safe to call multiple times; later server values win over stale localStorage.
 */
export async function hydratePrefs(): Promise<void> {
  try {
    const remote = await api.get<Record<string, unknown>>("/api/prefs");
    for (const [key, value] of Object.entries(remote)) {
      cache.set(key, value);
      lsSet(key, value);
    }
  } catch {
    /* keep localStorage values */
  }
}
