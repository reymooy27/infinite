import type { DockerContainer } from "@infinite/shared";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { dockerApi } from "@/api/endpoints";
import { useAppStore } from "@/stores/useAppStore";
import { theme } from "@/theme";

export default function DockerScreen() {
  const connection = useAppStore(
    (s) =>
      s.connections.find((c) => c.id === s.activeConnectionId) ??
      s.connections[0] ??
      null,
  );
  const fetchConnections = useAppStore((s) => s.fetchConnections);
  const [containers, setContainers] = useState<DockerContainer[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetchConnections();
  }, [fetchConnections]);

  const load = useCallback(async () => {
    if (!connection) return;
    setLoading(true);
    setError(null);
    try {
      setContainers(await dockerApi.containers(connection.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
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

  const removeContainer = useCallback(
    (id: string, name: string) => {
      Alert.alert(
        "Remove container",
        `Remove "${name}"? This cannot be undone.`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Remove",
            style: "destructive",
            onPress: () => void act("remove", id),
          },
        ],
      );
    },
    [act],
  );

  if (!connection) {
    return (
      <View style={styles.center}>
        <Text style={styles.dim}>No SSH connection configured.</Text>
        <Text style={styles.hint}>Add one in Connections.</Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.list}>
      <View style={styles.head}>
        <Text style={styles.count}>
          {containers.length} container{containers.length === 1 ? "" : "s"}
        </Text>
        <Pressable
          onPress={() => void load()}
          disabled={loading}
          accessibilityRole="button"
          accessibilityLabel="Refresh containers"
          style={({ pressed }) => [styles.refresh, pressed && styles.pressed]}
        >
          {loading ? (
            <ActivityIndicator color={theme.accent} size="small" />
          ) : (
            <Text style={styles.link}>Refresh</Text>
          )}
        </Pressable>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {containers.map((c) => (
        <View key={c.id} style={styles.card}>
          <View style={styles.cardHead}>
            <Text style={styles.name} numberOfLines={1}>
              {c.names}
            </Text>
            <Text
              style={[
                styles.state,
                c.state === "running" ? styles.stateUp : styles.stateDown,
              ]}
            >
              {c.state}
            </Text>
          </View>
          <Text style={styles.meta} numberOfLines={1}>
            {c.image}
          </Text>
          <View style={styles.actions}>
            {c.state === "running" ? (
              <Btn label="Stop" onPress={() => void act("stop", c.id)} />
            ) : (
              <Btn label="Start" primary onPress={() => void act("start", c.id)} />
            )}
            <Btn label="Restart" onPress={() => void act("restart", c.id)} />
            <Btn label="Remove" danger onPress={() => removeContainer(c.id, c.names)} />
          </View>
        </View>
      ))}

      {!loading && containers.length === 0 && !error ? (
        <Text style={styles.dim}>No containers found.</Text>
      ) : null}
    </ScrollView>
  );
}

function Btn({
  label,
  onPress,
  primary,
  danger,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  danger?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.btn,
        primary && styles.btnPrimary,
        danger && styles.btnDanger,
        pressed && styles.pressed,
      ]}
    >
      <Text
        style={[
          styles.btnText,
          primary && styles.btnTextPrimary,
          danger && styles.btnTextDanger,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  list: { padding: theme.pad, gap: 12 },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  count: { color: theme.fgDim, fontSize: 12, fontWeight: "600" },
  refresh: {
    minHeight: 44,
    minWidth: 72,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
  },
  link: { color: theme.accent, fontWeight: "600" },
  card: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    padding: 12,
    gap: 6,
  },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: { color: theme.fg, fontWeight: "600", flex: 1 },
  state: { fontSize: 11, fontWeight: "700", textTransform: "uppercase" },
  stateUp: { color: theme.ok },
  stateDown: { color: theme.fgDim },
  meta: { color: theme.fgDim, fontSize: 12, fontFamily: theme.mono },
  actions: { flexDirection: "row", gap: 8, marginTop: 4, flexWrap: "wrap" },
  btn: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: "center",
  },
  btnPrimary: { backgroundColor: theme.primary, borderColor: theme.primary },
  btnDanger: { borderColor: theme.danger },
  btnText: { color: theme.fg, fontSize: 13, fontWeight: "600" },
  btnTextPrimary: { color: theme.onPrimary },
  btnTextDanger: { color: theme.danger },
  dim: { color: theme.fgDim },
  hint: { color: theme.fgDim, fontSize: 12 },
  error: { color: theme.danger },
  pressed: { opacity: 0.7 },
});
