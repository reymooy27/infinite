import type { DockerContainer } from "@infinite/shared";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { dockerApi } from "@/api/endpoints";
import { useAppStore } from "@/stores/useAppStore";
import { theme } from "@/theme";

export default function DockerScreen() {
  const connection = useAppStore((s) => s.connections[0] ?? null);
  const fetchConnections = useAppStore((s) => s.fetchConnections);
  const [containers, setContainers] = useState<DockerContainer[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetchConnections();
  }, [fetchConnections]);

  const load = useCallback(async () => {
    if (!connection) return;
    setError(null);
    try {
      setContainers(await dockerApi.containers(connection.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [connection]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = useCallback(
    async (action: string, id: string) => {
      if (!connection) return;
      try {
        await dockerApi.action(connection.id, action, id);
        await load();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    },
    [connection, load],
  );

  if (!connection) {
    return <Text style={styles.dim}>No SSH connection configured.</Text>;
  }

  return (
    <ScrollView contentContainerStyle={styles.list}>
      <Pressable style={styles.refresh} onPress={() => void load()}>
        <Text style={styles.link}>Refresh</Text>
      </Pressable>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {containers.map((c) => (
        <View key={c.id} style={styles.card}>
          <Text style={styles.name} numberOfLines={1}>
            {c.names}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {c.image} · {c.state}
          </Text>
          <View style={styles.actions}>
            {c.state === "running" ? (
              <Btn label="Stop" onPress={() => void act("stop", c.id)} />
            ) : (
              <Btn label="Start" onPress={() => void act("start", c.id)} />
            )}
            <Btn label="Restart" onPress={() => void act("restart", c.id)} />
            <Btn label="Remove" onPress={() => void act("remove", c.id)} />
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

function Btn({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable style={styles.btn} onPress={onPress}>
      <Text style={styles.btnText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  list: { padding: theme.pad, gap: 10 },
  refresh: { alignSelf: "flex-end" },
  link: { color: theme.accent },
  card: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    padding: 12,
    gap: 4,
  },
  name: { color: theme.fg, fontWeight: "600" },
  meta: { color: theme.fgDim, fontSize: 12 },
  actions: { flexDirection: "row", gap: 8, marginTop: 6 },
  btn: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  btnText: { color: theme.fg, fontSize: 12 },
  dim: { color: theme.fgDim, padding: theme.pad },
  error: { color: theme.danger },
});
