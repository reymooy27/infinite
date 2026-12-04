import { useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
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
    <View style={styles.body}>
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
      />
      <Text style={styles.hint}>Effective now: {effective}</Text>
      <Pressable style={styles.save} onPress={() => void save()}>
        <Text style={styles.saveText}>Save</Text>
      </Pressable>
      <Text style={styles.hint}>
        Leave empty to auto-use the Metro packager host on port 7891.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, padding: theme.pad, gap: 10 },
  label: { color: theme.fg, fontWeight: "600" },
  input: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    padding: 12,
    color: theme.fg,
    backgroundColor: theme.bgAlt,
  },
  hint: { color: theme.fgDim, fontSize: 12 },
  save: {
    backgroundColor: theme.accent,
    borderRadius: theme.radius,
    padding: 14,
    alignItems: "center",
  },
  saveText: { color: "#fff", fontWeight: "600" },
});
