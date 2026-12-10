import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DEFAULT_ROUTER_USAGE_BASE_URL } from "@/lib/routerUsage";

export interface QuickBarSlot {
  label: string;
  data: string;
  isTmux?: boolean;
}

export const AVAILABLE_SHORTCUTS: QuickBarSlot[] = [
  { label: "C-c", data: "\x03" },
  { label: "C-d", data: "\x04" },
  { label: "C-u", data: "\x15" },
  { label: "C-w", data: "\x17" },
  { label: "C-l", data: "\x0c" },
  { label: "C-a", data: "\x01" },
  { label: "C-e", data: "\x05" },
  { label: "C-r", data: "\x12" },
  { label: "C-z", data: "\x1a" },
  { label: "C-k", data: "\x0b" },
  { label: "Tab", data: "\x09" },
  { label: "↑", data: "\x1b[A" },
  { label: "↓", data: "\x1b[B" },
  { label: "←", data: "\x1b[D" },
  { label: "→", data: "\x1b[C" },
  { label: "Esc", data: "\x1b" },
  { label: "Enter", data: "\r" },
];

export const AVAILABLE_TMUX_SHORTCUTS: QuickBarSlot[] = [
  { label: "next", data: "n", isTmux: true },
  { label: "prev", data: "p", isTmux: true },
  { label: "new", data: "c", isTmux: true },
  { label: "vsplt", data: "%", isTmux: true },
  { label: "hsplt", data: '"', isTmux: true },
  { label: "zoom", data: "z", isTmux: true },
  { label: "kill", data: "x", isTmux: true },
  { label: "win", data: "w", isTmux: true },
  { label: "detach", data: "d", isTmux: true },
  { label: "rename", data: ",", isTmux: true },
  { label: "scroll", data: "[", isTmux: true },
  { label: "paste", data: "]", isTmux: true },
];

const DEFAULT_QUICK_BAR: QuickBarSlot[] = [
  { label: "C-c", data: "\x03" },
  { label: "C-d", data: "\x04" },
  { label: "Tab", data: "\x09" },
  { label: "Esc", data: "\x1b" },
  { label: "↑", data: "\x1b[A" },
  { label: "↓", data: "\x1b[B" },
  { label: "C-u", data: "\x15" },
  { label: "C-w", data: "\x17" },
  { label: "C-r", data: "\x12" },
  { label: "Enter", data: "\r" },
];

interface SettingsState {
  showTerminalShortcuts: boolean;
  showTmuxShortcuts: boolean;
  autoTmux: boolean;
  terminalFontSize: number;
  chatFontSize: number;
  bgColor: string;
  quickBarSlots: QuickBarSlot[];
  routerUsageBaseUrl: string;
  ninerouterApiKey: string;
  ninerouterModel: string;
  focusMode: boolean;
  focusModeWindowId: string | null;
  splitRatio: number;
  micButtonPos: { x: number; y: number } | null;
  setShowTerminalShortcuts: (value: boolean) => void;
  setShowTmuxShortcuts: (value: boolean) => void;
  setAutoTmux: (value: boolean) => void;
  setTerminalFontSize: (value: number) => void;
  setChatFontSize: (value: number) => void;
  setBgColor: (color: string) => void;
  setQuickBarSlots: (slots: QuickBarSlot[]) => void;
  setRouterUsageBaseUrl: (value: string) => void;
  setNinerouterApiKey: (value: string) => void;
  setNinerouterModel: (value: string) => void;
  setFocusMode: (value: boolean) => void;
  setFocusModeWindowId: (id: string | null) => void;
  setSplitRatio: (value: number) => void;
  setMicButtonPos: (pos: { x: number; y: number } | null) => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      showTerminalShortcuts: true,
      showTmuxShortcuts: true,
      autoTmux: true,
      terminalFontSize: 13,
      chatFontSize: 14,
      bgColor: "#171717",
      quickBarSlots: DEFAULT_QUICK_BAR,
      routerUsageBaseUrl: DEFAULT_ROUTER_USAGE_BASE_URL,
      ninerouterApiKey: "",
      ninerouterModel: "gpt-4o-mini",
      focusMode: true,
      focusModeWindowId: null,
      splitRatio: 0.55,
      micButtonPos: null,
      setShowTerminalShortcuts: (value) =>
        set({ showTerminalShortcuts: value }),
      setShowTmuxShortcuts: (value) => set({ showTmuxShortcuts: value }),
      setAutoTmux: (value) => set({ autoTmux: value }),
      setTerminalFontSize: (value) => set({ terminalFontSize: value }),
      setChatFontSize: (value) => set({ chatFontSize: value }),
      setBgColor: (color) => set({ bgColor: color }),
      setQuickBarSlots: (slots) => set({ quickBarSlots: slots }),
      setRouterUsageBaseUrl: (value) => set({ routerUsageBaseUrl: value }),
      setNinerouterApiKey: (value) => set({ ninerouterApiKey: value }),
      setNinerouterModel: (value) => set({ ninerouterModel: value }),
      setFocusMode: (value) =>
        set((state) => (state.focusMode === value ? state : { focusMode: value })),
      setFocusModeWindowId: (id) =>
        set((state) =>
          state.focusModeWindowId === id ? state : { focusModeWindowId: id },
        ),
      setSplitRatio: (value) =>
        set((state) =>
          state.splitRatio === value ? state : { splitRatio: value },
        ),
      setMicButtonPos: (pos) => set({ micButtonPos: pos }),
    }),
    {
      name: "infinite-settings",
      version: 1,
      migrate: (persisted) => {
        const state = persisted as Partial<SettingsState> | undefined;
        if (state && typeof state.focusMode === "boolean") {
          return { ...state, focusMode: true };
        }
        return state as SettingsState;
      },
    },
  ),
);
