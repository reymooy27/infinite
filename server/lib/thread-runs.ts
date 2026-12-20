import type { HarnessEvent, HarnessQuestion } from "../routes/claude.js";

export type PermissionReply = "once" | "always" | "reject";

export interface PendingPermissionEntry {
  requestID: string;
  sessionId: string;
  label: string;
  detail: string;
}

type Resolver = (requestId: string, reply: PermissionReply) => void;
type Subscriber = (event: HarnessEvent) => void;

export interface ThreadRun {
  controller: AbortController;
  startedAt: number;
  subscribers: Set<Subscriber>;
  endSubscribers: Set<() => void>;
  pendingPermissions: Map<string, PendingPermissionEntry>;
  pendingQuestions: Map<string, HarnessQuestion>;
  resolver: Resolver | null;
  questionResolver: ((requestId: string, answers: string[][]) => void) | null;
}

const runs = new Map<string, ThreadRun>();

export function getRun(threadId: string): ThreadRun | undefined {
  return runs.get(threadId);
}

export function createRun(threadId: string): ThreadRun | null {
  if (runs.has(threadId)) return null;
  const run: ThreadRun = {
    controller: new AbortController(),
    startedAt: Date.now(),
    subscribers: new Set(),
    endSubscribers: new Set(),
    pendingPermissions: new Map(),
    pendingQuestions: new Map(),
    resolver: null,
    questionResolver: null,
  };
  runs.set(threadId, run);
  return run;
}

export function finishRun(threadId: string, run: ThreadRun): void {
  if (runs.get(threadId) === run) runs.delete(threadId);
  for (const fn of run.endSubscribers) {
    try {
      fn();
    } catch {
      /* subscriber gone */
    }
  }
  run.subscribers.clear();
  run.endSubscribers.clear();
  run.pendingPermissions.clear();
  run.pendingQuestions.clear();
}

export function broadcast(threadId: string, event: HarnessEvent): void {
  const run = runs.get(threadId);
  if (!run) return;
  for (const fn of run.subscribers) {
    try {
      fn(event);
    } catch {
      /* subscriber gone */
    }
  }
}

export function subscribeRun(threadId: string, fn: Subscriber): (() => void) | null {
  const run = runs.get(threadId);
  if (!run) return null;
  run.subscribers.add(fn);
  return () => run.subscribers.delete(fn);
}

export function onRunEnd(threadId: string, fn: () => void): (() => void) | null {
  const run = runs.get(threadId);
  if (!run) return null;
  run.endSubscribers.add(fn);
  return () => run.endSubscribers.delete(fn);
}

export function setRunResolver(threadId: string, resolver: Resolver | null): void {
  const run = runs.get(threadId);
  if (run) run.resolver = resolver;
}

export function addPendingPermission(threadId: string, entry: PendingPermissionEntry): void {
  runs.get(threadId)?.pendingPermissions.set(entry.requestID, entry);
}

export function pendingPermissions(threadId: string): PendingPermissionEntry[] {
  const run = runs.get(threadId);
  return run ? [...run.pendingPermissions.values()] : [];
}

export function addPendingQuestion(threadId: string, question: HarnessQuestion): void {
  runs.get(threadId)?.pendingQuestions.set(question.requestID, question);
}

export function pendingQuestions(threadId: string): HarnessQuestion[] {
  const run = runs.get(threadId);
  return run ? [...run.pendingQuestions.values()] : [];
}

export function setQuestionResolver(
  threadId: string,
  resolver: ((requestId: string, answers: string[][]) => void) | null,
): void {
  const run = runs.get(threadId);
  if (run) run.questionResolver = resolver;
}

export function replyQuestion(
  threadId: string,
  requestId: string,
  answers: string[][],
): boolean {
  const run = runs.get(threadId);
  if (!run?.questionResolver) return false;
  if (!run.pendingQuestions.has(requestId)) return false;
  run.pendingQuestions.delete(requestId);
  run.questionResolver(requestId, answers);
  return true;
}

export function replyPermission(
  threadId: string,
  requestId: string,
  reply: PermissionReply,
): boolean {
  const run = runs.get(threadId);
  if (!run?.resolver) return false;
  if (!run.pendingPermissions.has(requestId)) return false;
  run.pendingPermissions.delete(requestId);
  run.resolver(requestId, reply);
  return true;
}

export function interruptRun(threadId: string): boolean {
  const run = runs.get(threadId);
  if (!run) return false;
  run.controller.abort();
  return true;
}
