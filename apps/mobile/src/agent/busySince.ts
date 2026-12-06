// When each session's current turn started, so the "working…" elapsed time
// survives sidebar open/close and app restarts instead of recounting from zero.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

const STORAGE_KEY = "infinite.busySince";

let map: Record<string, number> = {};
const listeners = new Set<() => void>();
let hydration: Promise<void> | null = null;

function emit() {
  for (const listener of listeners) listener();
}

function persist() {
  void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(map)).catch(() => {});
}

function hydrate(): Promise<void> {
  hydration ??= AsyncStorage.getItem(STORAGE_KEY)
    .then((raw) => {
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== "object") return;
      map = { ...(parsed as Record<string, number>), ...map };
      emit();
    })
    .catch(() => {});
  return hydration;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  void hydrate();
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): Record<string, number> {
  return map;
}

export function useBusySince(): Record<string, number> {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** Record a busy session. A server `ts` overwrites (authoritative turn start);
 * otherwise the first-seen time is kept so later polls don't reset it. */
export function markBusySince(sessionId: string, ts?: number): void {
  const value = ts ?? map[sessionId] ?? Date.now();
  if (map[sessionId] === value) return;
  map = { ...map, [sessionId]: value };
  emit();
  persist();
}

export function clearBusySince(sessionId: string): void {
  if (map[sessionId] == null) return;
  const next = { ...map };
  delete next[sessionId];
  map = next;
  emit();
  persist();
}
