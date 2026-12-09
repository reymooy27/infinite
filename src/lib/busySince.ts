const STORAGE_KEY = "infinite.busySince";

function read(): Record<string, number> {
  if (typeof localStorage === "undefined") return {};
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, number>)
      : {};
  } catch {
    return {};
  }
}

let map: Record<string, number> = read();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    return;
  }
}

export function subscribeBusySince(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getBusySince(): Record<string, number> {
  return map;
}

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
