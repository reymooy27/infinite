import { create } from "zustand";
import { api } from "@/lib/api";
import { markProjectSwitch } from "@/lib/switchFocusGuard";
import { getPref, setPref } from "@/lib/prefs";
import type { Project, Task } from "@/types";

const RECENT_PROJECTS_KEY = "recent-projects";
const ACTIVE_PROJECT_KEY = "active-project";
const PREVIOUS_PROJECT_KEY = "previous-project";
const ACTIVE_TASK_KEY = "active-task";

export function readRecentProjectIds(): string[] {
  const parsed = getPref<unknown>(RECENT_PROJECTS_KEY, []);
  return Array.isArray(parsed)
    ? parsed.filter((id): id is string => typeof id === "string")
    : [];
}

function markProjectOpened(projectId: string) {
  const nextIds = [projectId, ...readRecentProjectIds().filter((id) => id !== projectId)];
  setPref(RECENT_PROJECTS_KEY, nextIds.slice(0, 100));
}

function touchProjectAccess(projectId: string): string {
  const lastAccessedAt = new Date().toISOString();
  void api.post(`/api/projects/${encodeURIComponent(projectId)}/access`).catch(() => {});
  return lastAccessedAt;
}

function readPreviousProjectId(): string | null {
  const value = getPref<string | null>(PREVIOUS_PROJECT_KEY, null);
  return typeof value === "string" ? value : null;
}

interface ProjectState {
  projects: Project[];
  tasks: Task[];
  activeProjectId: string | null;
  activeTaskId: string | null;
  previousProjectId: string | null;
  pendingOpenSession: { projectId: string; sessionId: string } | null;
  pendingOpenThread: { projectId: string; threadId: string } | null;
  activeSession: { projectId: string; sessionId: string } | null;
  loading: boolean;
  error: string | null;

  fetchProjects: () => Promise<void>;
  createProject: (
    name: string,
    directory?: string,
    connectionId?: number | null,
  ) => Promise<Project | null>;
  deleteProject: (id: string) => Promise<void>;
  renameProject: (
    id: string,
    name: string,
    directory?: string,
    connectionId?: number | null,
  ) => Promise<void>;
  switchProject: (id: string) => Promise<void>;
  fetchTasks: (projectId: string) => Promise<void>;
  switchTask: (taskId: string | null) => Promise<void>;
  createTask: (projectId: string, name: string) => Promise<Task | null>;
  deleteTask: (projectId: string, taskId: string, force?: boolean) => Promise<string | null>;
  openSession: (projectId: string, sessionId: string) => Promise<void>;
  clearPendingOpenSession: () => void;
  openThread: (projectId: string, threadId: string) => Promise<void>;
  clearPendingOpenThread: () => void;
  setActiveSession: (
    value: { projectId: string; sessionId: string } | null,
  ) => void;
  toggleLastProject: () => Promise<void>;
  saveCurrentProject: () => Promise<void>;
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  projects: [],
  tasks: [],
  activeProjectId: null,
  activeTaskId: null,
  previousProjectId: readPreviousProjectId(),
  pendingOpenSession: null,
  pendingOpenThread: null,
  activeSession: null,
  loading: false,
  error: null,

  fetchProjects: async () => {
    set({ loading: true, error: null });
    try {
      const projects = await api.get<Project[]>("/api/projects");

      if (!Array.isArray(projects) || projects.length === 0) {
        const newProject = await api.post<Project>("/api/projects", { name: "Default" });
        set({ projects: [newProject], activeProjectId: newProject.id, loading: false });
        const { useWindowStore } = await import("@/stores/useWindowStore");
        await useWindowStore.getState().loadProjectCanvas(newProject.id);
        return;
      }

      const storedId = getPref<string | null>(ACTIVE_PROJECT_KEY, null);
      const active =
        projects.find((p) => p.id === storedId) ??
        projects.find((p) => p.isDefault) ??
        projects[0];

      const accessedAt = touchProjectAccess(active.id);
      set({
        projects: projects.map((p) =>
          p.id === active.id ? { ...p, lastAccessedAt: accessedAt } : p,
        ),
        activeProjectId: active.id,
        loading: false,
      });
      markProjectOpened(active.id);
      set({ previousProjectId: readPreviousProjectId() });
      void get().fetchTasks(active.id);

      const { useWindowStore } = await import("@/stores/useWindowStore");
      await useWindowStore.getState().loadProjectCanvas(active.id);
    } catch (err) {
      const error = err instanceof Error ? err.message : "Unknown error";
      set({ error, loading: false });
    }
  },

  createProject: async (name, directory, connectionId) => {
    try {
      const project = await api.post<Project>("/api/projects", {
        name,
        ...(directory && { directory }),
        ...(typeof connectionId === "number" && { connectionId }),
      });
      set((state) => ({ projects: [...state.projects, project] }));
      return project;
    } catch {
      return null;
    }
  },

  deleteProject: async (id) => {
    const { projects, activeProjectId } = get();
    if (projects.length <= 1) return;

    try {
      await api.delete(`/api/projects/${id}`);

      const remaining = projects.filter((p) => p.id !== id);
      set({ projects: remaining });

      if (activeProjectId === id) {
        const next = remaining[0];
        set({ activeProjectId: next.id });
        setPref(ACTIVE_PROJECT_KEY, next.id);
        const { useWindowStore } = await import("@/stores/useWindowStore");
        await useWindowStore.getState().loadProjectCanvas(next.id);
      }
    } catch {
      // ignore
    }
  },

  renameProject: async (id, name, directory, connectionId) => {
    set((state) => ({
      projects: state.projects.map((p) =>
        p.id === id
          ? {
              ...p,
              name,
              ...(directory !== undefined && { directory: directory || undefined }),
              ...(connectionId !== undefined && { connectionId }),
            }
          : p
      ),
    }));
    try {
      await api.patch(`/api/projects/${id}`, {
        name,
        ...(directory !== undefined && { directory }),
        ...(connectionId !== undefined && { connectionId }),
      });
    } catch {
      const projects = await api.get<Project[]>("/api/projects");
      set({ projects });
    }
  },

  switchProject: async (id) => {
    const { activeProjectId } = get();
    if (id === activeProjectId) return;

    (document.activeElement as HTMLElement | null)?.blur();
    markProjectSwitch();

    const { useWindowStore } = await import("@/stores/useWindowStore");
    // Snapshot is taken synchronously inside saveProjectCanvas before its
    // first await, so firing it without awaiting cannot race loadProjectCanvas.
    // ponytail: save failures only reach console.error; upgrade path is to
    // await Promise.allSettled and surface a toast on rejection.
    if (activeProjectId) {
      void useWindowStore.getState().saveProjectCanvas(activeProjectId);
    }

    const accessedAt = touchProjectAccess(id);
    set((state) => ({
      activeProjectId: id,
      previousProjectId: activeProjectId,
      activeTaskId: null,
      tasks: [],
      projects: state.projects.map((p) =>
        p.id === id ? { ...p, lastAccessedAt: accessedAt } : p,
      ),
    }));
    setPref(ACTIVE_PROJECT_KEY, id);
    if (activeProjectId) {
      setPref(PREVIOUS_PROJECT_KEY, activeProjectId);
    }
    markProjectOpened(id);
    void get().fetchTasks(id);
    await useWindowStore.getState().loadProjectCanvas(id);
  },

  fetchTasks: async (projectId) => {
    try {
      const tasks = await api.get<Task[]>(
        `/api/projects/${encodeURIComponent(projectId)}/tasks`,
      );
      if (get().activeProjectId !== projectId) return;
      const saved = getPref<string | null>(ACTIVE_TASK_KEY, null);
      const activeTaskId =
        tasks.some((t) => t.id === get().activeTaskId)
          ? get().activeTaskId
          : saved && tasks.some((t) => t.id === saved)
            ? saved
            : null;
      set({ tasks, activeTaskId });
    } catch {
      /* tasks are optional; project still works without them */
    }
  },

  switchTask: async (taskId) => {
    (document.activeElement as HTMLElement | null)?.blur();
    markProjectSwitch();
    set({ activeTaskId: taskId });
    setPref(ACTIVE_TASK_KEY, taskId);
  },

  createTask: async (projectId, name) => {
    try {
      const task = await api.post<Task>(
        `/api/projects/${encodeURIComponent(projectId)}/tasks`,
        { name },
      );
      if (get().activeProjectId === projectId) {
        set((state) => ({ tasks: [task, ...state.tasks] }));
      }
      return task;
    } catch (err) {
      throw err;
    }
  },

  deleteTask: async (projectId, taskId, force = false) => {
    try {
      await api.delete(
        `/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}${force ? "?force=1" : ""}`,
      );
      set((state) => {
        const tasks = state.tasks.filter((t) => t.id !== taskId);
        const activeTaskId = state.activeTaskId === taskId ? null : state.activeTaskId;
        return { tasks, activeTaskId };
      });
      if (get().activeTaskId === null) setPref(ACTIVE_TASK_KEY, null);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : "Failed to delete task";
    }
  },

  openSession: async (projectId, sessionId) => {
    if (get().activeProjectId !== projectId) {
      await get().switchProject(projectId);
    }
    set({ pendingOpenSession: { projectId, sessionId } });
  },

  clearPendingOpenSession: () => set({ pendingOpenSession: null }),

  openThread: async (projectId, threadId) => {
    if (get().activeProjectId !== projectId) {
      await get().switchProject(projectId);
    }
    set({ pendingOpenThread: { projectId, threadId } });
  },

  clearPendingOpenThread: () => set({ pendingOpenThread: null }),

  setActiveSession: (value) => set({ activeSession: value }),

  toggleLastProject: async () => {
    const { activeProjectId, previousProjectId, projects } = get();
    const exists = (id: string | null) =>
      !!id && id !== activeProjectId && projects.some((p) => p.id === id);

    const target = exists(previousProjectId)
      ? previousProjectId
      : readRecentProjectIds().find((id) => exists(id)) ?? null;

    if (target) await get().switchProject(target);
  },

  saveCurrentProject: async () => {
    const { activeProjectId } = get();
    if (!activeProjectId) return;
    const { useWindowStore } = await import("@/stores/useWindowStore");
    await useWindowStore.getState().saveProjectCanvas(activeProjectId);
  },
}));
