import type { CreateProjectInput, Project, SSHConnection } from "@infinite/shared";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { connectionsApi, projectsApi } from "../api/endpoints";

const ACTIVE_PROJECT_KEY = "infinite.activeProjectId";

interface AppState {
  connections: SSHConnection[];
  projects: Project[];
  activeProjectId: string | null;
  activeConnectionId: number | null;
  loading: boolean;
  error: string | null;
  fetchConnections: () => Promise<void>;
  fetchProjects: () => Promise<void>;
  createProject: (
    input: CreateProjectInput,
  ) => Promise<Project | null>;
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
      const stored = await AsyncStorage.getItem(ACTIVE_PROJECT_KEY);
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
      await AsyncStorage.setItem(ACTIVE_PROJECT_KEY, project.id);
      set((state) => ({
        projects: [...state.projects, project],
        activeProjectId: project.id,
        loading: false,
      }));
      return project;
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e), loading: false });
      return null;
    }
  },

  setActiveProject: (id) => {
    set({ activeProjectId: id });
    void AsyncStorage.setItem(ACTIVE_PROJECT_KEY, id);
  },
  setActiveConnection: (id) => set({ activeConnectionId: id }),
}));

export function selectActiveProject(): Project | null {
  const { projects, activeProjectId } = useAppStore.getState();
  return projects.find((p) => p.id === activeProjectId) ?? null;
}
