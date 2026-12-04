import type {
  CreateConnectionInput,
  CreateProjectInput,
  UpdateProjectInput,
  DockerContainer,
  DockerImage,
  DockerNetwork,
  DockerVolume,
  GitAction,
  GitActionResult,
  GitCommitDetails,
  GitStatusPayload,
  Project,
  SSHConnection,
  SysStats,
} from "@infinite/shared";
import { getApiBase } from "../config";
import { api } from "./client";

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
  remove: (id: number) => api.delete<{ ok: boolean }>(`/api/connections/${id}`),
};

export const projectsApi = {
  list: () => api.get<Project[]>("/api/projects"),
  create: (input: CreateProjectInput) =>
    api.post<Project>("/api/projects", input),
  update: (id: string, input: UpdateProjectInput) =>
    api.patch<{ ok: boolean }>(`/api/projects/${enc(id)}`, input),
  remove: (id: string) =>
    api.delete<{ ok: boolean }>(`/api/projects/${enc(id)}`),
};

export const sysmonApi = {
  stats: (connectionId: number, sort: "cpu" | "mem" = "cpu") =>
    api.get<SysStats>(`/api/sysmon/${connectionId}/stats?sort=${sort}`),
  kill: (connectionId: number, pid: number, signal: "TERM" | "KILL" = "TERM") =>
    api.post<{ ok: boolean }>(`/api/sysmon/${connectionId}/kill`, { pid, signal }),
};

export const dockerApi = {
  containers: (connectionId: number) =>
    api.get<DockerContainer[]>(`/api/docker/${connectionId}/containers`),
  images: (connectionId: number) =>
    api.get<DockerImage[]>(`/api/docker/${connectionId}/images`),
  volumes: (connectionId: number) =>
    api.get<DockerVolume[]>(`/api/docker/${connectionId}/volumes`),
  networks: (connectionId: number) =>
    api.get<DockerNetwork[]>(`/api/docker/${connectionId}/networks`),
  action: (connectionId: number, action: string, id: string) =>
    api.post<{ ok: boolean }>(
      `/api/docker/${connectionId}/containers/${action}`,
      { id },
    ),
  logs: (connectionId: number, id: string) =>
    api.get<{ logs: string }>(`/api/docker/${connectionId}/containers/${id}/logs`),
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
};

export const filesApi = {
  read: (projectId: string, path: string) =>
    api.get<{ path: string; content: string }>(
      `/api/projects/${enc(projectId)}/files/read?path=${enc(path)}`,
    ),
  write: (projectId: string, path: string, content: string) =>
    api.post<{ ok: boolean }>(`/api/projects/${enc(projectId)}/files/write`, {
      path,
      content,
    }),
};

export const opencodeApi = {
  start: (projectId: string) =>
    api.post<{ running: boolean; port?: number }>(
      `/api/opencode/${enc(projectId)}/start`,
    ),
  stop: (projectId: string) =>
    api.post<{ ok: boolean }>(`/api/opencode/${enc(projectId)}/stop`),
  status: (projectId: string) =>
    api.get<{ running: boolean; port?: number | null }>(
      `/api/opencode/${enc(projectId)}/status`,
    ),
  /** SSE stream of opencode events (use with react-native-sse). */
  eventUrl: (projectId: string) =>
    `${getApiBase()}/api/opencode/${enc(projectId)}/proxy/event`,
};
