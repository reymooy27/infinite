import { useEffect, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  getApiBase,
  getApiBaseOverride,
  initConfig,
  setApiBaseOverride,
} from "@/config";
import { theme } from "@/theme";

export default function SettingsScreen() {
  const [value, setValue] = useState("");
  const [effective, setEffective] = useState(getApiBase());

  useEffect(() => {
    void (async () => {
      await initConfig();
      setValue((await getApiBaseOverride()) ?? "");
      setEffective(getApiBase());
    })();
  }, []);

  const save = async () => {
    await setApiBaseOverride(value || null);
    setEffective(getApiBase());
    Alert.alert("Saved", `API base: ${getApiBase()}`);
  };

  return (
    <ScrollView
      contentContainerStyle={styles.body}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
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
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: theme.pad, gap: 12 },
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
});
