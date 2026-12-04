import type { Project, SSHConnection } from "@infinite/shared";
import { create } from "zustand";
import { connectionsApi, projectsApi } from "../api/endpoints";

interface AppState {
  connections: SSHConnection[];
  projects: Project[];
  activeProjectId: string | null;
  activeConnectionId: number | null;
  loading: boolean;
  error: string | null;
  fetchConnections: () => Promise<void>;
  fetchProjects: () => Promise<void>;
  setActiveProject: (id: string) => void;
  setActiveConnection: (id: number) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  connections: [],
  projects: [],
  activeProjectId: null,
  activeConnectionId: null,
  loading: false,
  error: null,

  fetchConnections: async () => {
    set({ loading: true, error: null });
    try {
      const connections = await connectionsApi.list();
      const current = get().activeConnectionId;
      const keep = connections.some((c) => c.id === current)
        ? current
        : (connections[0]?.id ?? null);
      set({ connections, activeConnectionId: keep, loading: false });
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
  setActiveConnection: (id) => set({ activeConnectionId: id }),
}));

export function selectActiveProject(): Project | null {
  const { projects, activeProjectId } = useAppStore.getState();
  return projects.find((p) => p.id === activeProjectId) ?? null;
}
