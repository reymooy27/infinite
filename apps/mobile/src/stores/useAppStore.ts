import type { Project, SSHConnection } from "@infinite/shared";
import { create } from "zustand";
import { connectionsApi, projectsApi } from "../api/endpoints";

interface AppState {
  connections: SSHConnection[];
  projects: Project[];
  activeProjectId: string | null;
  loading: boolean;
  error: string | null;
  fetchConnections: () => Promise<void>;
  fetchProjects: () => Promise<void>;
  setActiveProject: (id: string) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  connections: [],
  projects: [],
  activeProjectId: null,
  loading: false,
  error: null,

  fetchConnections: async () => {
    set({ loading: true, error: null });
    try {
      set({ connections: await connectionsApi.list(), loading: false });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e), loading: false });
    }
  },

  fetchProjects: async () => {
    set({ loading: true, error: null });
    try {
      const projects = await projectsApi.list();
      const current = get().activeProjectId;
      const fallback =
        projects.find((p) => p.isDefault)?.id ?? projects[0]?.id ?? null;
      set({
        projects,
        activeProjectId: current ?? fallback,
        loading: false,
      });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e), loading: false });
    }
  },

  setActiveProject: (id) => set({ activeProjectId: id }),
}));

export function selectActiveProject(): Project | null {
  const { projects, activeProjectId } = useAppStore.getState();
  return projects.find((p) => p.id === activeProjectId) ?? null;
}
