import AsyncStorage from "@react-native-async-storage/async-storage";
import { api } from "../api/client";

// Cross-device UI state. Server (`/api/prefs`) is the source of truth; each key
// is mirrored to AsyncStorage so reads work offline and before hydration lands.
const PREFIX = "infinite-pref:";

const cache = new Map<string, unknown>();

async function lsGet(key: string): Promise<unknown> {
  try {
    const raw = await AsyncStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

async function lsSet(key: string, value: unknown) {
  try {
    await AsyncStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // storage failure: value stays in memory
  }
}

export async function getPref<T>(key: string, fallback: T): Promise<T> {
  if (cache.has(key)) return cache.get(key) as T;
  const local = await lsGet(key);
  if (local !== undefined) {
    cache.set(key, local);
    return local as T;
  }
  return fallback;
}

export async function setPref(key: string, value: unknown): Promise<void> {
  cache.set(key, value);
  await lsSet(key, value);
  try {
    await api.put(`/api/prefs/${encodeURIComponent(key)}`, { value });
  } catch {
    // offline / server down: local value kept
  }
}

let hydrated = false;
export async function hydratePrefs(): Promise<void> {
  if (hydrated) return;
  hydrated = true;
  try {
    const remote = await api.get<Record<string, unknown>>("/api/prefs");
    for (const [key, value] of Object.entries(remote)) {
      cache.set(key, value);
      await lsSet(key, value);
    }
  } catch {
    // keep local values
  }
}
