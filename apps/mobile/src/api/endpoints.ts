import type {
  CreateConnectionInput,
  CreateProjectInput,
  UpdateProjectInput,
  DiskCleanupRunResult,
  DiskCleanupScanEntry,
  DockerContainer,
  DockerImage,
  DockerNetwork,
  DockerPruneResult,
  DockerVolume,
  FileEntry,
  FileListResponse,
  GitAction,
  GitActionResult,
  GitCommitDetails,
  GitPullRequestList,
  GitPullRequestMergeResult,
  GitStatusPayload,
  AgentThread,
  HarnessId,
  Project,
  SSHConnection,
  Task,
  SysStats,
  VpnProfileEntry,
  VpnResult,
} from "@infinite/shared";
import type {
  OcCommand,
  OcMessageEntry,
  OcSession,
  PermissionReply,
  ProviderCatalog,
} from "@/agent/opencode";
import { getApiBase } from "../config";
import { api } from "./client";

export interface ThreadCheckpoint {
  id: string;
  commit: string;
  label: string;
  createdAt: string;
}

export interface HistorySessionHit {
  id: string;
  title: string | null;
  created: number | null;
  updated: number | null;
  model: string | null;
  snippet: string | null;
}

const enc = encodeURIComponent;

export const connectionsApi = {
  list: async () => {
    const res = await api.get<{ connections?: SSHConnection[] }>(
      "/api/connections",
    );
    return res.connections ?? [];
  },
  create: (input: CreateConnectionInput) =>
    api.post<SSHConnection>("/api/connections", input),
  update: (id: number, input: CreateConnectionInput) =>
    api.patch<SSHConnection>(`/api/connections/${id}`, input),
  remove: (id: number) => api.delete<{ ok: boolean }>(`/api/connections/${id}`),
};

export const projectsApi = {
  list: () => api.get<Project[]>("/api/projects"),
  create: (input: CreateProjectInput) =>
    api.post<Project>("/api/projects", input),
  update: (id: string, input: UpdateProjectInput) =>
    api.patch<{ ok: boolean }>(`/api/projects/${enc(id)}`, input),
  access: (id: string) =>
    api.post<{ ok: boolean; lastAccessedAt: string }>(`/api/projects/${enc(id)}/access`),
  remove: (id: string) =>
    api.delete<{ ok: boolean }>(`/api/projects/${enc(id)}`),
};

export const tasksApi = {
  list: (projectId: string) =>
    api.get<Task[]>(`/api/projects/${enc(projectId)}/tasks`),
  create: (projectId: string, input: { name: string; baseBranch?: string }) =>
    api.post<Task>(`/api/projects/${enc(projectId)}/tasks`, input),
  remove: (projectId: string, taskId: string, force = false) =>
    api.delete<{ ok: boolean }>(
      `/api/projects/${enc(projectId)}/tasks/${enc(taskId)}${force ? "?force=1" : ""}`,
    ),
};

export type RouterUsagePeriod = "today" | "24h" | "7d" | "30d" | "60d";

export interface RouterUsageEntry {
  requests?: number;
  promptTokens?: number;
  completionTokens?: number;
  cachedTokens?: number;
  cost?: number;
  lastUsed?: string;
}

export interface RouterUsageStats {
  totalRequests?: number;
  totalPromptTokens?: number;
  totalCompletionTokens?: number;
  totalCachedTokens?: number;
  totalCost?: number;
  byProvider?: Record<string, RouterUsageEntry>;
  byModel?: Record<string, RouterUsageEntry>;
  recentRequests?: Array<{
    timestamp: string;
    model: string;
    provider?: string;
    promptTokens: number;
    completionTokens: number;
    status?: string;
  }>;
}

export const usageApi = {
  stats: (period: RouterUsagePeriod, baseUrl?: string) =>
    api.get<RouterUsageStats>(
      `/api/router-usage/stats${query({ period, baseUrl })}`,
    ),
};

export const sysmonApi = {
  stats: (connectionId: number, sort: "cpu" | "mem" = "cpu") =>
    api.get<SysStats>(`/api/sysmon/${connectionId}/stats?sort=${sort}`),
  kill: (connectionId: number, pid: number, signal: "TERM" | "KILL" = "TERM") =>
    api.post<{ ok: boolean; message?: string }>(
      `/api/sysmon/${connectionId}/kill`,
      { pid, signal },
    ),
  diskCleanupScan: async (connectionId: number) => {
    const res = await api.get<{ targets?: DiskCleanupScanEntry[] }>(
      `/api/sysmon/${connectionId}/disk-cleanup`,
    );
    return res.targets ?? [];
  },
  diskCleanupRun: (connectionId: number, targets: string[]) =>
    api.post<DiskCleanupRunResult>(
      `/api/sysmon/${connectionId}/disk-cleanup`,
      { targets },
      120_000,
    ),
};

export const dockerApi = {
  containers: async (connectionId: number, all = false) => {
    const res = await api.get<{ containers?: DockerContainer[] }>(
      `/api/docker/${connectionId}/containers${all ? "?all=1" : ""}`,
    );
    return res.containers ?? [];
  },
  images: async (connectionId: number) => {
    const res = await api.get<{ images?: DockerImage[] }>(
      `/api/docker/${connectionId}/images`,
    );
    return res.images ?? [];
  },
  volumes: async (connectionId: number) => {
    const res = await api.get<{ volumes?: DockerVolume[] }>(
      `/api/docker/${connectionId}/volumes`,
    );
    return res.volumes ?? [];
  },
  networks: async (connectionId: number) => {
    const res = await api.get<{ networks?: DockerNetwork[] }>(
      `/api/docker/${connectionId}/networks`,
    );
    return res.networks ?? [];
  },
  action: (connectionId: number, action: string, id: string, force = false) =>
    api.post<{ ok: boolean; message?: string }>(
      `/api/docker/${connectionId}/containers/${action}`,
      { id, force },
    ),
  removeImage: (connectionId: number, id: string) =>
    api.post<{ ok: boolean; message?: string }>(
      `/api/docker/${connectionId}/images/remove`,
      { id, force: true },
    ),
  removeVolume: (connectionId: number, name: string) =>
    api.post<{ ok: boolean; message?: string }>(
      `/api/docker/${connectionId}/volumes/remove`,
      { name, force: true },
    ),
  removeNetwork: (connectionId: number, id: string) =>
    api.post<{ ok: boolean; message?: string }>(
      `/api/docker/${connectionId}/networks/remove`,
      { id },
    ),
  prune: (connectionId: number, volumes = false) =>
    api.post<DockerPruneResult>(`/api/docker/${connectionId}/prune`, { volumes }, 120_000),
  logs: async (connectionId: number, id: string, tail = 500) => {
    const res = await api.get<{ logs?: string }>(
      `/api/docker/${connectionId}/containers/${enc(id)}/logs?tail=${tail}`,
    );
    return res.logs ?? "";
  },
  inspect: async (connectionId: number, id: string) => {
    const res = await api.get<{ inspect?: string }>(
      `/api/docker/${connectionId}/containers/${enc(id)}/inspect`,
    );
    return res.inspect ?? "";
  },
};

export const vpnApi = {
  profiles: async (connectionId: number) => {
    const res = await api.get<{ profiles?: VpnProfileEntry[]; dir?: string }>(
      `/api/vpn/${connectionId}/profiles`,
    );
    return { profiles: res.profiles ?? [], dir: res.dir ?? "" };
  },
  connect: (connectionId: number, profile: string) =>
    api.post<VpnResult>(`/api/vpn/${connectionId}/connect`, { profile }),
  disconnect: (connectionId: number, profile = "") =>
    api.post<VpnResult>(`/api/vpn/${connectionId}/disconnect`, { profile }),
  log: async (connectionId: number, profile = "") => {
    const res = await api.get<{ log?: string }>(
      `/api/vpn/${connectionId}/log${profile ? `?profile=${enc(profile)}` : ""}`,
    );
    return res.log ?? "";
  },
  saveAuth: (connectionId: number, name: string, username: string, password: string) =>
    api.post<VpnResult>(`/api/vpn/${connectionId}/auth`, { name, username, password }),
  saveProfile: (connectionId: number, filename: string, content: string) =>
    api.post<VpnResult & { name?: string }>(`/api/vpn/${connectionId}/profile`, {
      filename,
      content,
    }),
  removeProfile: (connectionId: number, name: string) =>
    api.delete<VpnResult>(`/api/vpn/${connectionId}/profile?name=${enc(name)}`),
};

interface GitContext {
  connectionId?: number | null;
  directory?: string | null;
}

function gitQuery(ctx?: GitContext): string {
  const params: string[] = [];
  if (typeof ctx?.connectionId === "number" && Number.isFinite(ctx.connectionId)) {
    params.push(`connectionId=${ctx.connectionId}`);
  }
  if (ctx?.directory?.trim()) {
    params.push(`directory=${enc(ctx.directory.trim())}`);
  }
  return params.length > 0 ? `?${params.join("&")}` : "";
}

function withGitContext(url: string, ctx?: GitContext): string {
  const extra = gitQuery(ctx);
  if (!extra) return url;
  return url.includes("?") ? `${url}&${extra.slice(1)}` : `${url}${extra}`;
}

export const gitApi = {
  status: (projectId: string, ctx?: GitContext) =>
    api.get<GitStatusPayload>(
      `/api/projects/${enc(projectId)}/git-status${gitQuery(ctx)}`,
    ),
  diff: (
    projectId: string,
    opts: { file: string; staged: boolean; hash?: string },
    ctx?: GitContext,
  ) =>
    api.get<{ diff: string }>(
      withGitContext(
        `/api/projects/${enc(projectId)}/git/diff?file=${enc(opts.file)}&staged=${opts.staged}${
          opts.hash ? `&hash=${enc(opts.hash)}` : ""
        }`,
        ctx,
      ),
    ),
  commitDiff: (projectId: string, hash: string, ctx?: GitContext) =>
    api.get<{ diff: string }>(
      withGitContext(
        `/api/projects/${enc(projectId)}/git/commit-diff?hash=${enc(hash)}`,
        ctx,
      ),
    ),
  commitDetails: (projectId: string, hash: string, ctx?: GitContext) =>
    api.get<GitCommitDetails>(
      withGitContext(
        `/api/projects/${enc(projectId)}/git/commit-details?hash=${enc(hash)}`,
        ctx,
      ),
    ),
  fileHead: (projectId: string, path: string, ctx?: GitContext) =>
    api.get<{ content: string }>(
      withGitContext(
        `/api/projects/${enc(projectId)}/git/file-head?path=${enc(path)}`,
        ctx,
      ),
    ),
  generateCommitMessage: (projectId: string, ctx?: GitContext) =>
    api.post<{ message: string }>(
      `/api/projects/${enc(projectId)}/git/generate-commit-message`,
      { directory: ctx?.directory ?? null, connectionId: ctx?.connectionId ?? null },
    ),
  action: (
    projectId: string,
    body: {
      action: GitAction;
      paths?: string[];
      message?: string;
      branch?: string;
      hash?: string;
    } & GitContext,
  ) =>
    api.post<GitActionResult>(
      `/api/projects/${enc(projectId)}/git/action`,
      body,
    ),
  pullRequests: (
    projectId: string,
    opts: { head?: string | null } = {},
    ctx?: GitContext,
  ) =>
    api.get<GitPullRequestList>(
      withGitContext(
        `/api/projects/${enc(projectId)}/git/pull-requests${
          opts.head ? `?head=${enc(opts.head)}` : ""
        }`,
        ctx,
      ),
    ),
  mergePr: (
    projectId: string,
    body: { number: number; method?: "merge" | "squash" | "rebase" } & GitContext,
  ) =>
    api.post<GitPullRequestMergeResult>(
      `/api/projects/${enc(projectId)}/git/pr-merge`,
      body,
    ),
};

function query(params: Record<string, string | number | null | undefined>): string {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => `${k}=${enc(String(v))}`);
  return parts.length > 0 ? `?${parts.join("&")}` : "";
}

export const filesApi = {
  list: (projectId: string, path = "", connectionId?: number | null) =>
    api.get<FileListResponse>(
      `/api/projects/${enc(projectId)}/files${query({ path, connectionId })}`,
    ),
  read: (projectId: string, path: string, connectionId?: number | null) =>
    api.get<{ path: string; content: string }>(
      `/api/projects/${enc(projectId)}/files/read${query({ path, connectionId })}`,
    ),
  write: (
    projectId: string,
    path: string,
    content: string,
    connectionId?: number | null,
  ) =>
    api.put<{ ok: boolean; path: string }>(
      `/api/projects/${enc(projectId)}/files/write${query({ connectionId })}`,
      { path, content },
    ),
  search: (projectId: string, q: string, connectionId?: number | null) =>
    api.get<{ query: string; entries: FileEntry[] }>(
      `/api/projects/${enc(projectId)}/files/search${query({ q, connectionId })}`,
    ),
  ignored: (projectId: string, connectionId?: number | null) =>
    api.get<{ ignored: string[] }>(
      `/api/projects/${enc(projectId)}/files/ignored${query({ connectionId })}`,
    ),
  create: (
    projectId: string,
    path: string,
    isDir: boolean,
    connectionId?: number | null,
  ) =>
    api.post<{ ok: boolean; path: string }>(
      `/api/projects/${enc(projectId)}/files/create${query({ connectionId })}`,
      { path, isDir },
    ),
  rename: (
    projectId: string,
    path: string,
    newPath: string,
    connectionId?: number | null,
  ) =>
    api.post<{ ok: boolean; path: string; from: string }>(
      `/api/projects/${enc(projectId)}/files/rename${query({ connectionId })}`,
      { path, newPath },
    ),
  remove: (projectId: string, path: string, connectionId?: number | null) =>
    api.delete<{ ok: boolean; path: string }>(
      `/api/projects/${enc(projectId)}/files${query({ path, connectionId })}`,
    ),
};

export const opencodeApi = {
  start: (projectId: string) =>
    api.post<{ running: boolean; port?: number }>(
      `/api/harness/opencode/${enc(projectId)}/start`,
      undefined,
      120_000,
    ),
  stop: (projectId: string) =>
    api.post<{ ok: boolean }>(`/api/harness/opencode/${enc(projectId)}/stop`),
  status: (projectId: string) =>
    api.get<{ running: boolean; port?: number | null }>(
      `/api/harness/opencode/${enc(projectId)}/status`,
    ),

  sessions: (projectId: string) =>
    api.get<OcSession[]>(`/api/harness/opencode/${enc(projectId)}/proxy/session`),
  createSession: (projectId: string) =>
    api.post<OcSession>(`/api/harness/opencode/${enc(projectId)}/proxy/session`, {}),
  deleteSession: (projectId: string, sessionId: string) =>
    api.delete<{ ok?: boolean }>(
      `/api/harness/opencode/${enc(projectId)}/proxy/session/${enc(sessionId)}`,
    ),
  messages: (projectId: string, sessionId: string) =>
    api.get<OcMessageEntry[]>(
      `/api/harness/opencode/${enc(projectId)}/proxy/session/${enc(sessionId)}/message`,
    ),
  historySessions: (projectId: string, q?: string) =>
    api.get<{ sessions: HistorySessionHit[] }>(
      `/api/harness/opencode/${enc(projectId)}/history/sessions${query({ q })}`,
    ),
  historyMessages: (projectId: string, sessionId: string) =>
    api.get<OcMessageEntry[]>(
      `/api/harness/opencode/${enc(projectId)}/history/sessions/${enc(sessionId)}`,
    ),
  sendMessage: (
    projectId: string,
    sessionId: string,
    body: {
      parts: unknown[];
      agent?: string;
      model?: { providerID: string; modelID: string };
      variant?: string;
    },
  ) =>
    api.post<OcMessageEntry>(
      `/api/harness/opencode/${enc(projectId)}/proxy/session/${enc(sessionId)}/message`,
      body,
      0,
    ),
  abort: (projectId: string, sessionId: string) =>
    api.post<{ ok?: boolean }>(
      `/api/harness/opencode/${enc(projectId)}/proxy/session/${enc(sessionId)}/abort`,
    ),
  summarize: (
    projectId: string,
    sessionId: string,
    body: { providerID: string; modelID: string },
  ) =>
    api.post<boolean>(
      `/api/harness/opencode/${enc(projectId)}/proxy/session/${enc(sessionId)}/summarize`,
      body,
      0,
    ),
  sessionStatus: (projectId: string) =>
    api.get<Record<string, { type?: string }>>(
      `/api/harness/opencode/${enc(projectId)}/proxy/session/status`,
    ),
  providers: (projectId: string) =>
    api.get<ProviderCatalog>(`/api/harness/opencode/${enc(projectId)}/proxy/provider`),
  commands: (projectId: string) =>
    api.get<OcCommand[]>(`/api/harness/opencode/${enc(projectId)}/proxy/command`),
  sendCommand: (
    projectId: string,
    sessionId: string,
    body: { command: string; arguments: string; model?: string; variant?: string },
  ) =>
    api.post<{ ok?: boolean }>(
      `/api/harness/opencode/${enc(projectId)}/proxy/session/${enc(sessionId)}/command`,
      body,
      0,
    ),
  findFiles: (projectId: string, query: string) =>
    api.get<string[]>(
      `/api/harness/opencode/${enc(projectId)}/proxy/find/file?query=${enc(query)}&type=file&limit=80`,
    ),
  questions: (projectId: string) =>
    api.get<Array<{ id?: string; sessionID?: string; questions?: unknown }>>(
      `/api/harness/opencode/${enc(projectId)}/proxy/question`,
    ),
  replyPermission: (
    projectId: string,
    requestId: string,
    reply: PermissionReply,
  ) =>
    api.post<{ ok?: boolean }>(
      `/api/harness/opencode/${enc(projectId)}/proxy/permission/${enc(requestId)}/reply`,
      { reply },
    ),
  replyQuestion: (projectId: string, requestId: string, answers: string[][]) =>
    api.post<{ ok?: boolean }>(
      `/api/harness/opencode/${enc(projectId)}/proxy/question/${enc(requestId)}/reply`,
      { answers },
    ),

  /** SSE stream of opencode events (use with react-native-sse). */
  eventUrl: (projectId: string) =>
    `${getApiBase()}/api/harness/opencode/${enc(projectId)}/proxy/event`,
};

export const harnessApi = {
  list: async (): Promise<HarnessId[]> => {
    const res = await api.get<{ harnesses?: HarnessId[] }>("/api/harness");
    return res.harnesses ?? [];
  },
  runUrl: (harnessId: HarnessId, projectId: string) =>
    `${getApiBase()}/api/harness/${enc(harnessId)}/${enc(projectId)}/run`,
};

export const threadsApi = {
  list: (projectId: string, limit?: number, includeTasks = false) =>
    api.get<AgentThread[]>(
      `/api/projects/${enc(projectId)}/threads${query({
        limit,
        includeTasks: includeTasks ? 1 : undefined,
      })}`,
    ),
  create: (
    projectId: string,
    input: { harnessId: HarnessId; title?: string; modelLabel?: string | null },
  ) => api.post<AgentThread>(`/api/projects/${enc(projectId)}/threads`, input),
  get: (threadId: string) =>
    api.get<AgentThread>(`/api/threads/${enc(threadId)}`),
  rename: (threadId: string, title: string) =>
    api.patch<{ ok: boolean; title: string }>(
      `/api/threads/${enc(threadId)}`,
      { title },
    ),
  messages: (threadId: string) =>
    api.get<OcMessageEntry[]>(`/api/threads/${enc(threadId)}/messages`),
  eventsUrl: (threadId: string) => `${getApiBase()}/api/threads/${enc(threadId)}/events`,
  checkpoints: (threadId: string) =>
    api.get<ThreadCheckpoint[]>(`/api/threads/${enc(threadId)}/checkpoints`),
  restoreCheckpoint: (threadId: string, checkpointId: string) =>
    api.post<{ ok: boolean }>(
      `/api/threads/${enc(threadId)}/checkpoints/${enc(checkpointId)}/restore`,
    ),
  remove: (threadId: string) =>
    api.delete<{ ok: boolean }>(`/api/threads/${enc(threadId)}`),
  interrupt: (threadId: string) =>
    api.post<{ ok: boolean }>(`/api/threads/${enc(threadId)}/interrupt`),
  replyPermission: (
    threadId: string,
    requestId: string,
    reply: "once" | "always" | "reject",
  ) =>
    api.post<{ ok: boolean }>(
      `/api/threads/${enc(threadId)}/permission/${enc(requestId)}`,
      { reply },
    ),
  replyQuestion: (threadId: string, requestId: string, answers: string[][]) =>
    api.post<{ ok: boolean }>(
      `/api/threads/${enc(threadId)}/question/${enc(requestId)}`,
      { answers },
    ),
  compact: (threadId: string) =>
    api.post<{ ok: boolean; messages: OcMessageEntry[] }>(
      `/api/threads/${enc(threadId)}/compact`,
    ),
  runUrl: (threadId: string) => `${getApiBase()}/api/threads/${enc(threadId)}/run`,
};
