import type { SysStats } from "@infinite/shared";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { sysmonApi } from "@/api/endpoints";
import { useAppStore } from "@/stores/useAppStore";
import { theme } from "@/theme";

export default function MonitorScreen() {
  const connection = useAppStore(
    (s) =>
      s.connections.find((c) => c.id === s.activeConnectionId) ??
      s.connections[0] ??
      null,
  );
  const fetchConnections = useAppStore((s) => s.fetchConnections);
  const [stats, setStats] = useState<SysStats | null>(null);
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
      setStats(await sysmonApi.stats(connection.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [connection]);

  useEffect(() => {
    void load();
  }, [load]);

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
      <Pressable
        onPress={() => void load()}
        disabled={loading}
        accessibilityRole="button"
        accessibilityLabel="Refresh stats"
        style={({ pressed }) => [styles.refresh, pressed && styles.pressed]}
      >
        {loading ? (
          <ActivityIndicator color={theme.accent} size="small" />
        ) : (
          <Text style={styles.link}>Refresh</Text>
        )}
      </Pressable>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {!stats ? (
        loading ? null : <Text style={styles.dim}>No data.</Text>
      ) : (
        <>
          <Meter label="CPU" pct={stats.cpu.total} />
          <Meter
            label="Mem"
            pct={stats.mem.totalKb ? (stats.mem.usedKb / stats.mem.totalKb) * 100 : 0}
          />
          <Text style={styles.mono}>
            load {stats.load.map((n) => n.toFixed(2)).join("   ")}
          </Text>
          <Text style={styles.mono}>
            net ↓{(stats.net.rxBytesPerSec / 1024).toFixed(0)} KB/s ↑
            {(stats.net.txBytesPerSec / 1024).toFixed(0)} KB/s
          </Text>

          <Text style={styles.section}>Top processes</Text>
          {stats.procs.slice(0, 12).map((p) => (
            <View key={p.pid} style={styles.procRow}>
              <Text style={styles.procPid}>{p.pid}</Text>
              <Text style={styles.procCpu}>{p.cpu.toFixed(1)}%</Text>
              <Text style={styles.procCmd} numberOfLines={1}>
                {p.command}
              </Text>
            </View>
          ))}
        </>
      )}
    </ScrollView>
  );
}

function Meter({ label, pct }: { label: string; pct: number }) {
  const clamped = Math.max(0, Math.min(100, pct));
  const color =
    clamped >= 90 ? theme.danger : clamped >= 70 ? theme.warn : theme.ok;
  return (
    <View style={styles.meterRow}>
      <Text style={styles.meterLabel}>{label}</Text>
      <View style={styles.meterTrack}>
        <View
          style={[styles.meterFill, { width: `${clamped}%`, backgroundColor: color }]}
        />
      </View>
      <Text style={styles.meterPct}>{clamped.toFixed(0)}%</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { padding: theme.pad, gap: 10 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6 },
  refresh: {
    alignSelf: "flex-end",
    minHeight: 44,
    minWidth: 72,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
  },
  link: { color: theme.accent, fontWeight: "600" },
  section: { color: theme.fg, fontWeight: "600", marginTop: 10 },
  mono: { color: theme.fg, fontFamily: theme.mono, fontSize: 12 },
  procRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  procPid: {
    color: theme.fgDim,
    fontFamily: theme.mono,
    fontSize: 12,
    width: 52,
    textAlign: "right",
  },
  procCpu: {
    color: theme.fg,
    fontFamily: theme.mono,
    fontSize: 12,
    width: 52,
    textAlign: "right",
  },
  procCmd: { color: theme.fg, flex: 1, fontSize: 12 },
  dim: { color: theme.fgDim, padding: theme.pad },
  hint: { color: theme.fgDim, fontSize: 12 },
  error: { color: theme.danger },
  meterRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  meterLabel: { color: theme.fgDim, width: 40, fontSize: 12 },
  meterTrack: {
    flex: 1,
    height: 8,
    backgroundColor: theme.bgElevated,
    borderRadius: 4,
    overflow: "hidden",
  },
  meterFill: { height: 8, borderRadius: 4 },
  meterPct: { color: theme.fg, width: 40, textAlign: "right", fontSize: 12 },
  pressed: { opacity: 0.7 },
});
