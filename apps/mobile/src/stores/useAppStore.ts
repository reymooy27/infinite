import type { CreateProjectInput, Project, SSHConnection } from "@infinite/shared";
import { create } from "zustand";
import { connectionsApi, projectsApi } from "../api/endpoints";
import { getApiBase } from "../config";
import { getPref, setPref } from "../lib/prefs";

const ACTIVE_PROJECT_KEY = "active-project";
const RECENT_PROJECTS_KEY = "recent-projects";
const ACTIVE_CONNECTION_KEY = "mobile-active-connection";

function apiHostname(): string | null {
  try {
    return new URL(getApiBase()).hostname;
  } catch {
    return null;
  }
}

export function selectProjectConnectionId(
  project: Project | null,
  connections: SSHConnection[],
): number | null {
  if (project?.connectionId != null) return project.connectionId;
  if (connections.length === 1) return connections[0]?.id ?? null;
  return null;
}

async function readRecentProjects(): Promise<string[]> {
  const parsed = await getPref<unknown>(RECENT_PROJECTS_KEY, []);
  return Array.isArray(parsed)
    ? parsed.filter((id): id is string => typeof id === "string")
    : [];
}

function withRecent(list: string[], id: string): string[] {
  return [id, ...list.filter((x) => x !== id)].slice(0, 100);
}

interface AppState {
  connections: SSHConnection[];
  projects: Project[];
  activeProjectId: string | null;
  activeConnectionId: number | null;
  recentProjectIds: string[];
  requestedSessionId: string | null;
  requestedThreadId: string | null;
  activeAgentKey: string | null;
  loading: boolean;
  error: string | null;
  fetchConnections: () => Promise<void>;
  fetchProjects: () => Promise<void>;
  createProject: (
    input: CreateProjectInput,
  ) => Promise<Project | null>;
  setActiveProject: (id: string) => void;
  setActiveConnection: (id: number) => void;
  requestSession: (id: string) => void;
  clearRequestedSession: () => void;
  requestThread: (id: string) => void;
  clearRequestedThread: () => void;
  setActiveAgentKey: (key: string | null) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  connections: [],
  projects: [],
  activeProjectId: null,
  activeConnectionId: null,
  recentProjectIds: [],
  requestedSessionId: null,
  requestedThreadId: null,
  activeAgentKey: null,
  loading: false,
  error: null,

  fetchConnections: async () => {
    set({ loading: true, error: null });
    try {
      const connections = await connectionsApi.list();
      const current = get().activeConnectionId;
      const stored = await getPref<number | null>(ACTIVE_CONNECTION_KEY, null);
      const host = apiHostname();
      const keep =
        connections.find((c) => c.id === current)?.id ??
        connections.find((c) => c.id === stored)?.id ??
        (host ? connections.find((c) => c.host === host)?.id : undefined) ??
        connections[0]?.id ??
        null;
      set({ connections, activeConnectionId: keep, loading: false });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e), loading: false });
    }
  },

  fetchProjects: async () => {
    set({ loading: true, error: null });
    try {
      const projects = await projectsApi.list();
      const [stored, recentProjectIds] = await Promise.all([
        getPref<string | null>(ACTIVE_PROJECT_KEY, null),
        readRecentProjects(),
      ]);
      const current = get().activeProjectId ?? stored;
      const valid = projects.some((p) => p.id === current) ? current : null;
      const fallback =
        valid ??
        projects.find((p) => p.isDefault)?.id ??
        projects[0]?.id ??
        null;
      set({
        projects,
        activeProjectId: fallback,
        recentProjectIds,
        loading: false,
      });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e), loading: false });
    }
  },

  createProject: async (input) => {
    set({ loading: true, error: null });
    try {
      const project = await projectsApi.create(input);
      const recentProjectIds = withRecent(get().recentProjectIds, project.id);
      await Promise.all([
        setPref(ACTIVE_PROJECT_KEY, project.id),
        setPref(RECENT_PROJECTS_KEY, recentProjectIds),
      ]);
      set((state) => ({
        projects: [...state.projects, project],
        activeProjectId: project.id,
        recentProjectIds,
        loading: false,
      }));
      return project;
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e), loading: false });
      return null;
    }
  },

  setActiveProject: (id) => {
    const recentProjectIds = withRecent(get().recentProjectIds, id);
    set({ activeProjectId: id, recentProjectIds });
    void setPref(ACTIVE_PROJECT_KEY, id);
    void setPref(RECENT_PROJECTS_KEY, recentProjectIds);
  },
  setActiveConnection: (id) => {
    set({ activeConnectionId: id });
    void setPref(ACTIVE_CONNECTION_KEY, id);
  },
  requestSession: (id) => set({ requestedSessionId: id }),
  clearRequestedSession: () => set({ requestedSessionId: null }),
  requestThread: (id) => set({ requestedThreadId: id }),
  clearRequestedThread: () => set({ requestedThreadId: null }),
  setActiveAgentKey: (key) => set({ activeAgentKey: key }),
}));

export function selectActiveProject(): Project | null {
  const { projects, activeProjectId } = useAppStore.getState();
  return projects.find((p) => p.id === activeProjectId) ?? null;
}
