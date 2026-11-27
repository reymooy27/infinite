import { create } from "zustand";
import { api } from "@/lib/api";
import type { AppId, WindowData, TerminalTab } from "@/types";
import { isAppId, normalizeWindow } from "@/types";
import { canvasTransform } from "@/lib/canvasTransform";
import { triggerTerminalCleanup, triggerTerminalTabCleanup } from "@/lib/terminalCleanup";

interface WindowState {
  windows: WindowData[];
  topZ: number;
  draggingId: string | null;
  focusTargetId: string | null;
  placingAppId: AppId | null;
  placingMetadata: Record<string, unknown> | null;
  minimizedWindows: string[];
  fitViewportKey: number;
  fitViewportWindows: WindowData[];
  setDragging: (id: string | null) => void;
  clearDragging: () => void;
  setPlacingApp: (
    appId: AppId | null,
    metadata?: Record<string, unknown> | null,
  ) => void;
  clearPlacing: () => void;
  updateWindowPosition: (id: string, updates: Partial<WindowData>) => void;
  openApp: (
    appId: AppId,
    x?: number,
    y?: number,
    metadata?: Record<string, unknown>
  ) => string;
  closeWindow: (id: string) => void;
  bringToFront: (id: string) => void;
  focusWindow: (id: string) => void;
  clearFocus: () => void;
  minimizeWindow: (id: string) => void;
  restoreWindow: (id: string) => void;
  maximizeWindow: (id: string) => void;
  focusLastWindow: () => void;
  renameWindow: (id: string, title: string) => void;
  setAutoTitle: (id: string, title: string) => void;
  loadLayout: () => Promise<void>;
  saveLayout: () => Promise<void>;
  loadProjectCanvas: (projectId: string) => Promise<void>;
  saveProjectCanvas: (projectId: string) => Promise<void>;
  addTerminalTab: (windowId: string, tab: TerminalTab) => void;
  closeTerminalTab: (windowId: string, tabId: string) => void;
  setActiveTerminalTab: (windowId: string, tabId: string) => void;
  setActiveTabTitle: (windowId: string, tabId: string, title: string) => void;
  markTabNavigated: (windowId: string, tabId: string) => void;
  consumeFitViewport: () => WindowData[];
}

const DEFAULT_DIMENSIONS: Record<AppId, { width: number; height: number }> = {
  notes: { width: 600, height: 450 },
  ssh: { width: 400, height: 350 },
  opencode: { width: 720, height: 560 },
  devBrowser: { width: 1024, height: 768 },
  fileTransfer: { width: 560, height: 520 },
};

export const useWindowStore = create<WindowState>((set, get) => ({
  windows: [],
  topZ: 0,
  draggingId: null,
  focusTargetId: null,
  placingAppId: null,
  placingMetadata: null,
  minimizedWindows: [],
  fitViewportKey: 0,
  fitViewportWindows: [],

  setDragging: (id) => set({ draggingId: id }),
  clearDragging: () => {
    set({ draggingId: null });
    get().saveLayout();
  },

  setPlacingApp: (appId, metadata = null) =>
    set({ placingAppId: appId, placingMetadata: metadata }),
  clearPlacing: () => set({ placingAppId: null, placingMetadata: null }),

  updateWindowPosition: (id, updates) => {
    set((state) => ({
      windows: state.windows.map((w) =>
        w.id === id ? { ...w, ...updates } : w
      ),
    }));
  },

  openApp: (appId, x, y, metadata) => {
    if (x === undefined || y === undefined) {
      const center = canvasTransform.getViewportCenter();
      if (center) {
        const { width, height } = DEFAULT_DIMENSIONS[appId];
        x = center.x - width / 2 + (Math.random() - 0.5) * 100;
        y = center.y - height / 2 + (Math.random() - 0.5) * 100;
      } else {
        x = Math.random() * 400 + 100;
        y = Math.random() * 300 + 100;
      }
    }
    const id = `window-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const { width, height } = DEFAULT_DIMENSIONS[appId];
    const topZ = get().topZ + 1;
    set((state) => ({
      windows: [
        ...state.windows,
        { id, appId, z: topZ, x, y, width, height, metadata },
      ],
      topZ,
      placingAppId: null,
      placingMetadata: null,
    }));
    get().saveLayout();
    get().focusWindow(id);
    return id;
  },

  closeWindow: (id) => {
    const state = get();
    const window = state.windows.find((w) => w.id === id);
    if (window?.appId === "ssh" && window.metadata?.tabs) {
      for (const tab of window.metadata.tabs as TerminalTab[]) {
        triggerTerminalTabCleanup(id, tab.id);
      }
    } else {
      triggerTerminalCleanup(id);
    }
    set((state) => ({
      windows: state.windows.filter((w) => w.id !== id),
    }));
    get().saveLayout();
  },

  bringToFront: (id) => {
    const state = get();
    const current = state.windows.find((w) => w.id === id);
    if (!current) return;
    const currentTopZ = Math.max(0, ...state.windows.map((w) => w.z || 0));
    if (current.z === currentTopZ && state.focusTargetId === id) return;

    const topZ = state.topZ + 1;
    set((state) => ({
      windows: state.windows.map((w) =>
        w.id === id ? { ...w, z: topZ } : w
      ),
      topZ,
      focusTargetId: id,
    }));
    get().saveLayout();
  },

  focusWindow: (id) => {
    const state = get();
    if (state.focusTargetId === id) {
      const current = state.windows.find((w) => w.id === id);
      const currentTopZ = Math.max(0, ...state.windows.map((w) => w.z || 0));
      if (!current || current.z === currentTopZ) return;
    }
    set({ focusTargetId: id });
    get().bringToFront(id);
  },

  clearFocus: () => set({ focusTargetId: null }),

  minimizeWindow: (id) => {
    set((state) => ({
      windows: state.windows.map((w) =>
        w.id === id ? { ...w, minimized: true } : w
      ),
      minimizedWindows: [...state.minimizedWindows, id],
    }));
    get().saveLayout();
  },

  restoreWindow: (id) => {
    set((state) => ({
      windows: state.windows.map((w) =>
        w.id === id ? { ...w, minimized: false } : w
      ),
      minimizedWindows: state.minimizedWindows.filter((wId) => wId !== id),
    }));
    get().saveLayout();
  },

  maximizeWindow: (id) => {
    const win = get().windows.find((w) => w.id === id);
    const isMaximizing = !win?.maximized;
    
    if (isMaximizing) {
      canvasTransform.resetZoom();
    }
    
    set((state) => ({
      windows: state.windows.map((w) => {
        if (w.id !== id) return w;
        if (w.maximized) {
          return { ...w, maximized: false, ...w.prevBounds };
        }
        return {
          ...w,
          maximized: true,
          prevBounds: { x: w.x, y: w.y, width: w.width, height: w.height },
        };
      }),
    }));
    get().saveLayout();
  },

  focusLastWindow: () => {
    const last = get().windows.filter((w) => !w.minimized).at(-1);
    if (last) get().focusWindow(last.id);
  },

  renameWindow: (id, title) => {
    set((state) => ({
      windows: state.windows.map((w) =>
        w.id === id ? { ...w, metadata: { ...w.metadata, title, autoTitle: false } } : w
      ),
    }));
    get().saveLayout();
  },

  setAutoTitle: (id, title) => {
    set((state) => ({
      windows: state.windows.map((w) =>
        w.id === id ? { ...w, metadata: { ...w.metadata, title, autoTitle: true } } : w
      ),
    }));
    get().saveLayout();
  },

  loadLayout: async () => {
    try {
      const { useProjectStore } = await import("@/stores/useProjectStore");
      const { activeProjectId } = useProjectStore.getState();
      if (activeProjectId) {
        await get().loadProjectCanvas(activeProjectId);
        return;
      }
      // Fallback: legacy /api/layout
      const data = await api.get<{ windows?: WindowData[] }>("/api/layout");
      if (data.windows) {
        const normalized: WindowData[] = data.windows
          .filter((w: WindowData) => isAppId(w.appId))
          .map(normalizeWindow);
        const topZ = Math.max(0, ...normalized.map((w) => w.z || 0));
        const topmost = normalized.reduce<WindowData | null>(
          (best, w) => ((w.z || 0) > (best?.z || 0) ? w : best),
          null,
        );
        set({ windows: normalized, topZ, focusTargetId: topmost?.id ?? null });
      }
    } catch (err) {
      console.error("Failed to load layout", err);
    }
  },

  saveLayout: async () => {
    try {
      const { useProjectStore } = await import("@/stores/useProjectStore");
      const { activeProjectId } = useProjectStore.getState();
      if (activeProjectId) {
        await get().saveProjectCanvas(activeProjectId);
        return;
      }
      const { windows } = get();
      await api.post("/api/layout", { windows });
    } catch (err) {
      console.error("Failed to save layout", err);
    }
  },

  loadProjectCanvas: async (projectId) => {
    try {
      const data = await api.get<{ windows?: WindowData[]; canvasTransform?: unknown }>(`/api/projects/${projectId}/canvas`);
      if (data.windows) {
        const normalized: WindowData[] = data.windows
          .filter((w: WindowData) => isAppId(w.appId))
          .map(normalizeWindow);
        const topZ = Math.max(0, ...normalized.map((w) => w.z || 0));
        const topmost = normalized.reduce<WindowData | null>(
          (best, w) => ((w.z || 0) > (best?.z || 0) ? w : best),
          null,
        );
        const visibleTopmost = normalized
          .filter((w: WindowData) => !w.minimized && !w.maximized)
          .reduce((best: WindowData | null, w: WindowData) =>
            (w.z || 0) > (best?.z || 0) ? w : best, null);
        set({
          windows: normalized,
          topZ,
          focusTargetId: topmost?.id ?? null,
          fitViewportKey: Date.now(),
          fitViewportWindows: visibleTopmost ? [visibleTopmost] : normalized,
        });
      }
    } catch (err) {
      console.error("Failed to load project canvas", err);
    }
  },

  saveProjectCanvas: async (projectId) => {
    try {
      const { windows } = get();
      const state = canvasTransform.getState();
      const transform = state
        ? { scale: state.scale, x: state.positionX, y: state.positionY }
        : undefined;
      await api.post(`/api/projects/${projectId}/canvas`, { windows, canvasTransform: transform });
    } catch (err) {
      console.error("Failed to save project canvas", err);
    }
  },

  addTerminalTab: (windowId, tab) => {
    set((state) => ({
      windows: state.windows.map((w) => {
        if (w.id !== windowId || w.appId !== "ssh") return w;
        const tabs = [...((w.metadata?.tabs as TerminalTab[]) ?? []), tab];
        return { ...w, metadata: { ...w.metadata, tabs, activeTabId: tab.id } };
      }),
    }));
    get().saveLayout();
  },

  closeTerminalTab: (windowId, tabId) => {
    triggerTerminalTabCleanup(windowId, tabId);
    set((state) => ({
      windows: state.windows.map((w) => {
        if (w.id !== windowId || w.appId !== "ssh") return w;
        const tabs = ((w.metadata?.tabs as TerminalTab[]) ?? []).filter((t) => t.id !== tabId);
        if (tabs.length === 0) return w;
        const activeTabId =
          w.metadata?.activeTabId === tabId ? tabs[tabs.length - 1].id : w.metadata?.activeTabId;
        return { ...w, metadata: { ...w.metadata, tabs, activeTabId } };
      }),
    }));
    get().saveLayout();
  },

  setActiveTerminalTab: (windowId, tabId) => {
    set((state) => ({
      windows: state.windows.map((w) =>
        w.id === windowId && w.appId === "ssh"
          ? { ...w, metadata: { ...w.metadata, activeTabId: tabId } }
          : w
      ),
    }));
  },

  setActiveTabTitle: (windowId, tabId, title) => {
    set((state) => ({
      windows: state.windows.map((w) => {
        if (w.id !== windowId || w.appId !== "ssh") return w;
        const tabs = ((w.metadata?.tabs as TerminalTab[]) ?? []).map((t) =>
          t.id === tabId ? { ...t, title } : t
        );
        const isActive = w.metadata?.activeTabId === tabId;
        return {
          ...w,
          metadata: {
            ...w.metadata,
            tabs,
            ...(isActive && { title, autoTitle: true }),
          },
        };
      }),
    }));
  },

  markTabNavigated: (windowId, tabId) => {
    set((state) => ({
      windows: state.windows.map((w) => {
        if (w.id !== windowId || w.appId !== "ssh") return w;
        const tabs = ((w.metadata?.tabs as TerminalTab[]) ?? []).map((t) =>
          t.id === tabId ? { ...t, hasNavigated: true } : t
        );
        return { ...w, metadata: { ...w.metadata, tabs } };
      }),
    }));
    get().saveLayout();
  },

  consumeFitViewport: () => {
    const { fitViewportKey, fitViewportWindows } = get();
    if (fitViewportKey > 0) {
      set({ fitViewportKey: 0, fitViewportWindows: [] });
      return fitViewportWindows;
    }
    return [];
  },
}));
