import type {
  CreateConnectionInput,
  DockerContainer,
  DockerImage,
  DockerNetwork,
  DockerVolume,
  GitAction,
  GitActionResult,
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

export const gitApi = {
  status: (projectId: string) =>
    api.get<GitStatusPayload>(`/api/projects/${enc(projectId)}/git-status`),
  action: (
    projectId: string,
    body: { action: GitAction; paths?: string[]; message?: string; branch?: string },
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
