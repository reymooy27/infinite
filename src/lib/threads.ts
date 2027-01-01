import type { AgentThread, HarnessId } from "@infinite/shared";
import { API_BASE, api } from "./api";
import type { OcMessageEntry } from "@/apps/opencode-parts";

const enc = encodeURIComponent;

export const threadsApi = {
  list: (projectId: string) =>
    api.get<AgentThread[]>(`/api/projects/${enc(projectId)}/threads`),
  create: (
    scopeId: string,
    input: { harnessId: HarnessId; title?: string; modelLabel?: string | null; taskId?: string | null },
  ) => api.post<AgentThread>(`/api/projects/${enc(scopeId)}/threads`, input),
  switchHarness: (
    scopeId: string,
    input: { harnessId: HarnessId; threadId?: string; openCodeSessionId?: string },
  ) => api.post<AgentThread>(`/api/projects/${enc(scopeId)}/threads/switch`, input),
  get: (threadId: string) =>
    api.get<AgentThread>(`/api/threads/${enc(threadId)}`),
  messages: (threadId: string) =>
    api.get<OcMessageEntry[]>(`/api/threads/${enc(threadId)}/messages`),
  eventsUrl: (threadId: string) => `${API_BASE}/api/threads/${enc(threadId)}/events`,
  rename: (threadId: string, title: string) =>
    api.patch<{ ok: boolean; title?: string }>(`/api/threads/${enc(threadId)}`, { title }),
  remove: (threadId: string) =>
    api.delete<{ ok: boolean }>(`/api/threads/${enc(threadId)}`),
  interrupt: (threadId: string) =>
    api.post<{ ok: boolean }>(`/api/threads/${enc(threadId)}/interrupt`),
  replyPermission: (threadId: string, requestId: string, reply: "once" | "always" | "reject") =>
    api.post<{ ok: boolean }>(
      `/api/threads/${enc(threadId)}/permission/${enc(requestId)}`,
      { reply },
    ),
  replyQuestion: (threadId: string, requestId: string, answers: string[][]) =>
    api.post<{ ok: boolean }>(
      `/api/threads/${enc(threadId)}/question/${enc(requestId)}`,
      { answers },
    ),
  checkpoints: (threadId: string) =>
    api.get<Array<{ id: string; commit: string; label: string; createdAt: string }>>(
      `/api/threads/${enc(threadId)}/checkpoints`,
    ),
  restoreCheckpoint: (threadId: string, checkpointId: string) =>
    api.post<{ ok: boolean }>(
      `/api/threads/${enc(threadId)}/checkpoints/${enc(checkpointId)}/restore`,
    ),
  compact: (threadId: string) =>
    api.post<{ ok: boolean; messages: OcMessageEntry[] }>(`/api/threads/${enc(threadId)}/compact`),
  runUrl: (threadId: string) => `${API_BASE}/api/threads/${enc(threadId)}/run`,
};