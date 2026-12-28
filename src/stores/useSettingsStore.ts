import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DEFAULT_ROUTER_USAGE_BASE_URL } from "@/lib/routerUsage";

export interface QuickBarSlot {
  label: string;
  data: string;
  custom?: boolean;
}

export function decodeShortcutInput(raw: string): string {
  return raw.replace(/\\(x[0-9a-fA-F]{2}|r|n|t|\\)/g, (_, seq: string) => {
    if (seq === "r") return "\r";
    if (seq === "n") return "\n";
    if (seq === "t") return "\t";
    if (seq === "\\") return "\\";
    return String.fromCharCode(parseInt(seq.slice(1), 16));
  });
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
  autoTmux: boolean;
  terminalFontSize: number;
  chatFontSize: number;
  terminalBg: string;
  bgColor: string;
  quickBarSlots: QuickBarSlot[];
  routerUsageBaseUrl: string;
  dailyBudgetLimit: number | null;
  monthlyBudgetLimit: number | null;
  focusMode: boolean;
  focusModeWindowId: string | null;
  splitRatio: number;
  micButtonPos: { x: number; y: number } | null;
  setShowTerminalShortcuts: (value: boolean) => void;
  setAutoTmux: (value: boolean) => void;
  setTerminalFontSize: (value: number) => void;
  setChatFontSize: (value: number) => void;
  setTerminalBg: (color: string) => void;
  setBgColor: (color: string) => void;
  setQuickBarSlots: (slots: QuickBarSlot[]) => void;
  setRouterUsageBaseUrl: (value: string) => void;
  setDailyBudgetLimit: (value: number | null) => void;
  setMonthlyBudgetLimit: (value: number | null) => void;
  setFocusMode: (value: boolean) => void;
  setFocusModeWindowId: (id: string | null) => void;
  setSplitRatio: (value: number) => void;
  setMicButtonPos: (pos: { x: number; y: number } | null) => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      showTerminalShortcuts: true,
      autoTmux: true,
      terminalFontSize: 13,
      chatFontSize: 14,
      terminalBg: "#0a0a0a",
      bgColor: "#171717",
      quickBarSlots: DEFAULT_QUICK_BAR,
      routerUsageBaseUrl: DEFAULT_ROUTER_USAGE_BASE_URL,
      dailyBudgetLimit: null,
      monthlyBudgetLimit: null,
      focusMode: true,
      focusModeWindowId: null,
      splitRatio: 0.55,
      micButtonPos: null,
      setShowTerminalShortcuts: (value) =>
        set({ showTerminalShortcuts: value }),
      setAutoTmux: (value) => set({ autoTmux: value }),
      setTerminalFontSize: (value) => set({ terminalFontSize: value }),
      setChatFontSize: (value) => set({ chatFontSize: value }),
      setTerminalBg: (color) => set({ terminalBg: color }),
      setBgColor: (color) => set({ bgColor: color }),
      setQuickBarSlots: (slots) => set({ quickBarSlots: slots }),
      setRouterUsageBaseUrl: (value) => set({ routerUsageBaseUrl: value }),
      setDailyBudgetLimit: (value) => set({ dailyBudgetLimit: value }),
      setMonthlyBudgetLimit: (value) => set({ monthlyBudgetLimit: value }),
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
      version: 2,
      migrate: (persisted) => {
        const state = persisted as Partial<SettingsState> | undefined;
        if (!state) return persisted as SettingsState;
        const savedSlots = (
          state as {
            quickBarSlots?: Array<QuickBarSlot & { isTmux?: boolean }>;
          }
        ).quickBarSlots;
        const quickBarSlots = Array.isArray(savedSlots)
          ? savedSlots
              .filter((slot) => !slot?.isTmux)
              .map((slot) => ({
                label: slot.label,
                data: slot.data,
                ...(slot.custom ? { custom: true } : {}),
              }))
          : DEFAULT_QUICK_BAR;
        return { ...state, focusMode: true, quickBarSlots } as SettingsState;
      },
    },
  ),
);
