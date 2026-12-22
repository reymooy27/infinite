import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { theme } from "@/theme";

const STORAGE_KEY = "infinite.settings";

export const TERMINAL_BG_PRESETS = [
  "#0a0a0a",
  "#000000",
  "#101418",
  "#1a1024",
  "#0f1a12",
  "#1a0f0f",
] as const;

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

export interface MobileSettings {
  terminalFontSize: number;
  chatFontSize: number;
  terminalBg: string;
  autoTmux: boolean;
  showTerminalShortcuts: boolean;
  quickBarSlots: QuickBarSlot[];
  notify: boolean;
}

export const DEFAULT_SETTINGS: MobileSettings = {
  terminalFontSize: 13,
  chatFontSize: 15,
  terminalBg: theme.bg,
  autoTmux: true,
  showTerminalShortcuts: true,
  quickBarSlots: DEFAULT_QUICK_BAR,
  notify: true,
};

interface SettingsState extends MobileSettings {
  hydrated: boolean;
  load: () => Promise<void>;
  set: <K extends keyof MobileSettings>(key: K, value: MobileSettings[K]) => void;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  ...DEFAULT_SETTINGS,
  hydrated: false,

  load: async () => {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<MobileSettings>;
        set({ ...DEFAULT_SETTINGS, ...saved, hydrated: true });
        return;
      }
    } catch {}
    set({ hydrated: true });
  },

  set: (key, value) => {
    set({ [key]: value } as Pick<SettingsState, typeof key>);
    const {
      terminalFontSize,
      chatFontSize,
      terminalBg,
      autoTmux,
      showTerminalShortcuts,
      quickBarSlots,
      notify,
    } = get();
    void AsyncStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        terminalFontSize,
        chatFontSize,
        terminalBg,
        autoTmux,
        showTerminalShortcuts,
        quickBarSlots,
        notify,
      }),
    );
  },
}));
