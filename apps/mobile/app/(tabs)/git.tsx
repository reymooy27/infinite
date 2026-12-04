import type { GitStatusPayload } from "@infinite/shared";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { gitApi } from "@/api/endpoints";
import { Screen } from "@/components/Screen";
import { useAppStore } from "@/stores/useAppStore";
import { theme } from "@/theme";

export default function GitScreen() {
  const projectId = useAppStore((s) => s.activeProjectId);
  const [status, setStatus] = useState<GitStatusPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!projectId) return;
    setError(null);
    try {
      setStatus(await gitApi.status(projectId));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Screen
      title="Git"
      subtitle={
        status?.branch ? `${status.branch} (±${status.ahead}/${status.behind})` : "—"
      }
      right={
        <Pressable onPress={() => void load()}>
          <Text style={styles.link}>Refresh</Text>
        </Pressable>
      }
    >
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!status ? (
        <Text style={styles.dim}>Loading…</Text>
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {status.changes.length === 0 ? (
            <Text style={styles.dim}>Working tree clean</Text>
          ) : (
            status.changes.map((c) => (
              <View key={c.path} style={styles.row}>
                <Text style={[styles.code, c.conflicted && styles.conflict]}>
                  {c.label}
                </Text>
                <Text style={styles.path} numberOfLines={1}>
                  {c.path}
                </Text>
              </View>
            ))
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { padding: theme.pad, gap: 6 },
  row: { flexDirection: "row", gap: 8, alignItems: "center" },
  code: { color: theme.warn, fontFamily: theme.mono, width: 32 },
  conflict: { color: theme.danger },
  path: { color: theme.fg, flex: 1 },
  dim: { color: theme.fgDim, padding: theme.pad },
  error: { color: theme.danger, padding: theme.pad },
  link: { color: theme.accent },
});
