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

export interface MobileSettings {
  terminalFontSize: number;
  chatFontSize: number;
  terminalBg: string;
  autoTmux: boolean;
  showTerminalShortcuts: boolean;
  notify: boolean;
}

export const DEFAULT_SETTINGS: MobileSettings = {
  terminalFontSize: 13,
  chatFontSize: 15,
  terminalBg: theme.bg,
  autoTmux: true,
  showTerminalShortcuts: true,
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
        notify,
      }),
    );
  },
}));
