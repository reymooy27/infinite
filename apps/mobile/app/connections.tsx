import { useEffect } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useAppStore } from "@/stores/useAppStore";
import { theme } from "@/theme";

export default function ConnectionsScreen() {
  const connections = useAppStore((s) => s.connections);
  const loading = useAppStore((s) => s.loading);
  const error = useAppStore((s) => s.error);
  const fetchConnections = useAppStore((s) => s.fetchConnections);

  useEffect(() => {
    void fetchConnections();
  }, [fetchConnections]);

  return (
    <ScrollView contentContainerStyle={styles.list}>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading && connections.length === 0 ? (
        <Text style={styles.dim}>Loading…</Text>
      ) : null}
      {connections.map((c) => (
        <View key={c.id} style={styles.card}>
          <Text style={styles.name}>{c.name}</Text>
          <Text style={styles.meta}>
            {c.username}@{c.host}:{c.port} · {c.authType}
          </Text>
        </View>
      ))}
      {!loading && connections.length === 0 ? (
        <Text style={styles.dim}>No connections yet.</Text>
      ) : null}
      <Text style={styles.hint}>
        Create/edit connections on the server or add a form here (connectionsApi.create).
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  list: { padding: theme.pad, gap: 10 },
  card: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    padding: 12,
    gap: 4,
  },
  name: { color: theme.fg, fontWeight: "600" },
  meta: { color: theme.fgDim, fontSize: 12, fontFamily: theme.mono },
  dim: { color: theme.fgDim },
  error: { color: theme.danger },
  hint: { color: theme.fgDim, fontSize: 12, marginTop: 12 },
});
