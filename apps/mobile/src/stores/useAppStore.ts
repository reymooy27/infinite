import type { CreateProjectInput, Project, SSHConnection, Task } from "@infinite/shared";
import { create } from "zustand";
import { connectionsApi, projectsApi, tasksApi } from "../api/endpoints";
import { getApiBase } from "../config";
import { getPref, setPref } from "../lib/prefs";

const ACTIVE_PROJECT_KEY = "active-project";
const RECENT_PROJECTS_KEY = "recent-projects";
const ACTIVE_CONNECTION_KEY = "mobile-active-connection";
const ACTIVE_TASK_KEY = "active-task";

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
  tasks: Task[];
  activeTaskId: string | null;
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
  fetchTasks: (projectId: string) => Promise<void>;
  setActiveTask: (taskId: string | null) => void;
  createTask: (projectId: string, name: string) => Promise<Task | null>;
  deleteTask: (projectId: string, taskId: string, force?: boolean) => Promise<string | null>;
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
  tasks: [],
  activeTaskId: null,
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
      const lastAccessedAt = fallback ? new Date().toISOString() : null;
      set({
        projects: fallback
          ? projects.map((p) =>
              p.id === fallback ? { ...p, lastAccessedAt: lastAccessedAt! } : p,
            )
          : projects,
        activeProjectId: fallback,
        tasks: [],
        activeTaskId: null,
        recentProjectIds,
        loading: false,
      });
      if (fallback) {
        void projectsApi.access(fallback).catch(() => {});
        void get().fetchTasks(fallback);
      }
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
        tasks: [],
        activeTaskId: null,
        recentProjectIds,
        loading: false,
      }));
      void get().fetchTasks(project.id);
      return project;
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e), loading: false });
      return null;
    }
  },

  setActiveProject: (id) => {
    const recentProjectIds = withRecent(get().recentProjectIds, id);
    const lastAccessedAt = new Date().toISOString();
    set((state) => ({
      activeProjectId: id,
      tasks: [],
      activeTaskId: null,
      recentProjectIds,
      projects: state.projects.map((p) =>
        p.id === id ? { ...p, lastAccessedAt } : p,
      ),
    }));
    void projectsApi.access(id).catch(() => {});
    void setPref(ACTIVE_PROJECT_KEY, id);
    void setPref(ACTIVE_TASK_KEY, null);
    void setPref(RECENT_PROJECTS_KEY, recentProjectIds);
    void get().fetchTasks(id);
  },

  fetchTasks: async (projectId) => {
    try {
      const tasks = await tasksApi.list(projectId);
      if (get().activeProjectId !== projectId) return;
      const [saved, current] = await Promise.all([
        getPref<string | null>(ACTIVE_TASK_KEY, null),
        Promise.resolve(get().activeTaskId),
      ]);
      const activeTaskId = tasks.some((t) => t.id === current)
        ? current
        : saved && tasks.some((t) => t.id === saved)
          ? saved
          : null;
      set({ tasks, activeTaskId });
    } catch {
      // tasks are optional; the project root remains usable without them
    }
  },

  setActiveTask: (taskId) => {
    set({ activeTaskId: taskId });
    void setPref(ACTIVE_TASK_KEY, taskId);
  },

  createTask: async (projectId, name) => {
    try {
      const task = await tasksApi.create(projectId, { name });
      if (get().activeProjectId === projectId) {
        set((state) => ({ tasks: [task, ...state.tasks] }));
      }
      return task;
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
      return null;
    }
  },

  deleteTask: async (projectId, taskId, force = false) => {
    try {
      await tasksApi.remove(projectId, taskId, force);
      const active = get().activeTaskId === taskId ? null : get().activeTaskId;
      set((state) => ({
        tasks: state.tasks.filter((t) => t.id !== taskId),
        activeTaskId: active,
      }));
      if (active === null) void setPref(ACTIVE_TASK_KEY, null);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : "Failed to delete task";
    }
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

export function selectActiveTask(): Task | null {
  const { tasks, activeTaskId } = useAppStore.getState();
  return tasks.find((t) => t.id === activeTaskId) ?? null;
}

export function selectActiveScopeId(): string | null {
  const { activeTaskId, activeProjectId } = useAppStore.getState();
  return activeTaskId ?? activeProjectId;
}
