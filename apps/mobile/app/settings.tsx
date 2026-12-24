import { Ionicons } from "@expo/vector-icons";
import { type ReactNode, useEffect, useState } from "react";
import { Text, TextInput } from "@/components/Text";
import { Alert, Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import {
  getApiBase,
  getApiBaseOverride,
  initConfig,
  setApiBaseOverride,
} from "@/config";
import { ensureNotifications } from "@/agent/notify";
import { getPref, setPref } from "@/lib/prefs";
import { startKeepAlive, stopKeepAlive } from "@/agent/keepAlive";
import {
  AVAILABLE_SHORTCUTS,
  TERMINAL_BG_PRESETS,
  decodeShortcutInput,
  useSettingsStore,
  type QuickBarSlot,
} from "@/stores/useSettingsStore";
import { theme } from "@/theme";

export default function SettingsScreen() {
  const [value, setValue] = useState("");
  const [effective, setEffective] = useState(getApiBase());
  const [usageUrl, setUsageUrl] = useState("");
  const [customLabel, setCustomLabel] = useState("");
  const [customData, setCustomData] = useState("");

  const terminalFontSize = useSettingsStore((s) => s.terminalFontSize);
  const chatFontSize = useSettingsStore((s) => s.chatFontSize);
  const terminalBg = useSettingsStore((s) => s.terminalBg);
  const autoTmux = useSettingsStore((s) => s.autoTmux);
  const showShortcuts = useSettingsStore((s) => s.showTerminalShortcuts);
  const quickBarSlots = useSettingsStore((s) => s.quickBarSlots);
  const notify = useSettingsStore((s) => s.notify);
  const setSetting = useSettingsStore((s) => s.set);

  const toggleSlot = (slot: QuickBarSlot) => {
    const active = quickBarSlots.some(
      (q) => !q.custom && q.data === slot.data,
    );
    setSetting(
      "quickBarSlots",
      active
        ? quickBarSlots.filter((q) => q.custom || q.data !== slot.data)
        : [...quickBarSlots, slot],
    );
  };

  const customSlots = quickBarSlots
    .map((slot, index) => ({ slot, index }))
    .filter(({ slot }) => slot.custom);

  const addCustomSlot = () => {
    const label = customLabel.trim();
    const data = decodeShortcutInput(customData);
    if (!label || !data) return;
    setSetting("quickBarSlots", [
      ...quickBarSlots,
      { label, data, custom: true },
    ]);
    setCustomLabel("");
    setCustomData("");
  };

  const removeCustomSlot = (index: number) => {
    setSetting(
      "quickBarSlots",
      quickBarSlots.filter((_, i) => i !== index),
    );
  };

  useEffect(() => {
    void (async () => {
      await initConfig();
      setValue((await getApiBaseOverride()) ?? "");
      setEffective(getApiBase());
      setUsageUrl(await getPref<string>("router-usage-base-url", ""));
    })();
  }, []);

  const save = async () => {
    await setApiBaseOverride(value || null);
    setEffective(getApiBase());
    Alert.alert("Saved", `API base: ${getApiBase()}`);
  };

  const saveUsageUrl = async () => {
    const trimmed = usageUrl.trim();
    await setPref("router-usage-base-url", trimmed);
    Alert.alert(
      "Saved",
      trimmed ? `Usage source: ${trimmed}` : "Usage source: server default",
    );
  };

  const toggleNotify = async (on: boolean) => {
    if (on && !(await ensureNotifications())) {
      Alert.alert(
        "Izin ditolak",
        "Aktifkan notifikasi untuk Infinite di pengaturan sistem, lalu coba lagi.",
      );
      return;
    }
    setSetting("notify", on);
    if (on) void startKeepAlive();
    else void stopKeepAlive();
  };

  return (
    <ScrollView
      contentContainerStyle={styles.body}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <Text style={styles.section}>Server</Text>
      <Text style={styles.label}>Server API URL</Text>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={setValue}
        placeholder="http://192.168.1.20:7891"
        placeholderTextColor={theme.fgDim}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        accessibilityLabel="Server API URL"
      />
      <View style={styles.effectiveRow}>
        <Text style={styles.eyebrow}>Effective now</Text>
        <Text style={styles.effective} numberOfLines={1}>
          {effective}
        </Text>
      </View>

      <Pressable
        onPress={() => void save()}
        accessibilityRole="button"
        accessibilityLabel="Save server URL"
        style={({ pressed }) => [styles.save, pressed && styles.pressed]}
      >
        <Text style={styles.saveText}>Save</Text>
      </Pressable>

      <Text style={styles.hint}>
        Leave empty on the same LAN (auto-uses the Metro host). For remote
        access — Tailscale, VPN, or a public server — enter its address:
        http://100.x.x.x:7891 or a MagicDNS name. http:// is added if omitted.
      </Text>

      <Text style={styles.section}>Terminal</Text>

      <Row label="Font size">
        <Stepper
          value={terminalFontSize}
          min={10}
          max={24}
          unit="px"
          onChange={(v) => setSetting("terminalFontSize", v)}
        />
      </Row>

      <View style={styles.field}>
        <Text style={styles.label}>Background</Text>
        <View style={styles.swatches}>
          {TERMINAL_BG_PRESETS.map((color) => {
            const active = color === terminalBg;
            return (
              <Pressable
                key={color}
                onPress={() => setSetting("terminalBg", color)}
                accessibilityRole="button"
                accessibilityLabel={`Terminal background ${color}`}
                accessibilityState={{ selected: active }}
                style={[
                  styles.swatch,
                  { backgroundColor: color },
                  active && styles.swatchActive,
                ]}
              />
            );
          })}
        </View>
      </View>

      <Row label="Auto-attach tmux">
        <Switch
          value={autoTmux}
          onValueChange={(v) => setSetting("autoTmux", v)}
          trackColor={{ false: theme.bgElevated, true: theme.primary }}
          thumbColor={theme.fg}
          accessibilityLabel="Auto-attach tmux session"
        />
      </Row>
      <Text style={styles.hint}>
        Keep a persistent tmux session so reconnecting a terminal doesn't lose
        running processes.
      </Text>

      <Row label="Shortcut bar">
        <Switch
          value={showShortcuts}
          onValueChange={(v) => setSetting("showTerminalShortcuts", v)}
          trackColor={{ false: theme.bgElevated, true: theme.primary }}
          thumbColor={theme.fg}
          accessibilityLabel="Terminal shortcut bar"
        />
      </Row>
      <Text style={styles.hint}>
        Row of Esc, Tab, and Ctrl keys above the terminal.
      </Text>

      <View style={styles.field}>
        <Text style={styles.label}>Quick bar buttons</Text>
        <Text style={styles.hint}>
          Choose which terminal shortcuts appear in the quick bar.
        </Text>
        <View style={styles.chips}>
          {AVAILABLE_SHORTCUTS.map((slot) => {
            const active = quickBarSlots.some(
              (q) => !q.custom && q.data === slot.data,
            );
            return (
              <Pressable
                key={slot.label}
                onPress={() => toggleSlot(slot)}
                accessibilityRole="button"
                accessibilityLabel={`Shortcut ${slot.label}`}
                accessibilityState={{ selected: active }}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {slot.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={styles.subLabel}>Custom shortcuts</Text>
        <Text style={styles.hint}>
          {"Add your own. Use \\r for Enter, \\t for Tab, \\x03 for Ctrl+C."}
        </Text>
        <TextInput
          style={styles.input}
          value={customLabel}
          onChangeText={setCustomLabel}
          placeholder="Label"
          placeholderTextColor={theme.fgDim}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Custom shortcut label"
        />
        <TextInput
          style={[styles.input, styles.monoInput]}
          value={customData}
          onChangeText={setCustomData}
          placeholder={"Text or keys (e.g. git status\\r)"}
          placeholderTextColor={theme.fgDim}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Custom shortcut keys"
        />
        <Pressable
          onPress={addCustomSlot}
          disabled={!customLabel.trim() || !customData}
          accessibilityRole="button"
          accessibilityLabel="Add custom shortcut"
          style={({ pressed }) => [
            styles.customAdd,
            (!customLabel.trim() || !customData) && styles.disabled,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.saveText}>Add shortcut</Text>
        </Pressable>
        {customSlots.length > 0 ? (
          <View style={styles.chips}>
            {customSlots.map(({ slot, index }) => (
              <Pressable
                key={`${slot.label}-${index}`}
                onPress={() => removeCustomSlot(index)}
                accessibilityRole="button"
                accessibilityLabel={`Remove custom shortcut ${slot.label}`}
                style={styles.customChip}
              >
                <Text style={styles.chipText}>{slot.label}</Text>
                <Ionicons name="close" size={13} color={theme.fgDim} />
              </Pressable>
            ))}
          </View>
        ) : null}
        <Text style={styles.hint}>{quickBarSlots.length} selected</Text>
      </View>

      <Text style={styles.section}>Chat</Text>

      <Row label="Font size">
        <Stepper
          value={chatFontSize}
          min={12}
          max={22}
          unit="px"
          onChange={(v) => setSetting("chatFontSize", v)}
        />
      </Row>

      <Text style={styles.section}>Usage</Text>
      <Text style={styles.label}>9router base URL</Text>
      <TextInput
        style={styles.input}
        value={usageUrl}
        onChangeText={setUsageUrl}
        placeholder="https://api.9router.com"
        placeholderTextColor={theme.fgDim}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        accessibilityLabel="9router base URL"
      />
      <Pressable
        onPress={() => void saveUsageUrl()}
        accessibilityRole="button"
        accessibilityLabel="Save usage URL"
        style={({ pressed }) => [styles.save, pressed && styles.pressed]}
      >
        <Text style={styles.saveText}>Save usage URL</Text>
      </Pressable>
      <Text style={styles.hint}>
        Leave empty to use the server default. The Usage screen reads token and
        cost stats from this 9router instance.
      </Text>

      <Text style={styles.section}>Notifications</Text>

      <Row label="Session selesai & agent bertanya">
        <Switch
          value={notify}
          onValueChange={(v) => void toggleNotify(v)}
          trackColor={{ false: theme.bgElevated, true: theme.primary }}
          thumbColor={theme.fg}
          accessibilityLabel="Agent notifications"
        />
      </Row>
      <Text style={styles.hint}>
        Kirim notifikasi saat sesi selesai, atau saat agent bertanya / minta
        izin.
      </Text>
    </ScrollView>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      {children}
    </View>
  );
}

function Stepper({
  value,
  min,
  max,
  unit,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  unit?: string;
  onChange: (value: number) => void;
}) {
  return (
    <View style={styles.stepper}>
      <Pressable
        onPress={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
        accessibilityRole="button"
        accessibilityLabel="Decrease"
        style={[styles.stepBtn, value <= min && styles.disabled]}
      >
        <Ionicons name="remove" size={18} color={theme.fg} />
      </Pressable>
      <Text style={styles.stepValue}>
        {value}
        {unit ? <Text style={styles.stepUnit}>{unit}</Text> : null}
      </Text>
      <Pressable
        onPress={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
        accessibilityRole="button"
        accessibilityLabel="Increase"
        style={[styles.stepBtn, value >= max && styles.disabled]}
      >
        <Ionicons name="add" size={18} color={theme.fg} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: theme.pad, gap: 12, paddingBottom: 32 },
  section: {
    color: theme.accent,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1,
    textTransform: "uppercase",
    marginTop: 8,
  },
  label: { color: theme.fg, fontWeight: "600" },
  input: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    padding: 12,
    color: theme.fg,
    backgroundColor: theme.bgAlt,
    minHeight: 46,
  },
  effectiveRow: { gap: 4 },
  eyebrow: {
    color: theme.fgDim,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  effective: { color: theme.fg, fontFamily: theme.mono, fontSize: 13 },
  hint: { color: theme.fgDim, fontSize: 12, lineHeight: 18 },
  save: {
    backgroundColor: theme.primary,
    borderRadius: theme.radius,
    padding: 14,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
  },
  saveText: { color: theme.onPrimary, fontWeight: "600" },
  pressed: { opacity: 0.8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: 48,
  },
  rowLabel: { color: theme.fg, fontWeight: "600", flex: 1 },
  field: { gap: 8 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.bgAlt,
    minHeight: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  chipActive: {
    backgroundColor: theme.primary,
    borderColor: theme.primary,
  },
  chipText: { color: theme.fgDim, fontSize: 12 },
  chipTextActive: { color: theme.onPrimary, fontWeight: "600" },
  subLabel: { color: theme.fg, fontWeight: "600", marginTop: 4 },
  monoInput: { fontFamily: theme.mono, fontSize: 12 },
  customAdd: {
    backgroundColor: theme.primary,
    borderRadius: theme.radius,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  customChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: theme.bgElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
  },
  swatches: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  swatch: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: theme.border,
  },
  swatchActive: { borderColor: theme.accent },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    backgroundColor: theme.bgAlt,
    padding: 2,
  },
  stepBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
  },
  stepValue: {
    color: theme.fg,
    fontSize: 14,
    fontWeight: "600",
    minWidth: 44,
    textAlign: "center",
  },
  stepUnit: { color: theme.fgDim, fontSize: 11 },
  disabled: { opacity: 0.3 },
});
