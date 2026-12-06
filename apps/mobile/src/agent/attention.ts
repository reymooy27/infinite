// Sessions waiting on the user (a question or a permission prompt), so the
// sidebar can flag them from any project — not just the one on screen.
import { useSyncExternalStore } from "react";

export type AttentionKind = "question" | "permission";

export interface Attention {
  kind: AttentionKind;
  projectId: string;
  sessionId: string;
}

let map: Record<string, Attention> = {};
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): Record<string, Attention> {
  return map;
}

export function useAttention(): Record<string, Attention> {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

const key = (projectId: string, sessionId: string) => `${projectId}:${sessionId}`;

export function markAttention(
  projectId: string,
  sessionId: string,
  kind: AttentionKind,
): void {
  if (!sessionId) return;
  const k = key(projectId, sessionId);
  if (map[k]?.kind === kind) return;
  map = { ...map, [k]: { kind, projectId, sessionId } };
  emit();
}

export function clearAttention(sessionId: string): void {
  if (!sessionId || !Object.values(map).some((v) => v.sessionId === sessionId)) return;
  const next: Record<string, Attention> = {};
  for (const [k, v] of Object.entries(map)) {
    if (v.sessionId !== sessionId) next[k] = v;
  }
  map = next;
  emit();
}

export function clearProjectAttention(projectId: string): void {
  if (!Object.values(map).some((v) => v.projectId === projectId)) return;
  const next: Record<string, Attention> = {};
  for (const [k, v] of Object.entries(map)) {
    if (v.projectId !== projectId) next[k] = v;
  }
  map = next;
  emit();
}

/** Clear stale "question" flags for answered sessions; self-heals a missed `question.replied`. */
export function reconcileQuestionAttention(
  projectId: string,
  pendingSessionIds: Set<string>,
): void {
  let changed = false;
  const next: Record<string, Attention> = {};
  for (const [k, v] of Object.entries(map)) {
    if (v.projectId === projectId && v.kind === "question" && !pendingSessionIds.has(v.sessionId)) {
      changed = true;
      continue;
    }
    next[k] = v;
  }
  if (!changed) return;
  map = next;
  emit();
}
