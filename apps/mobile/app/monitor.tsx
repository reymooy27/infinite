import type { SysStats } from "@infinite/shared";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { sysmonApi } from "@/api/endpoints";
import { useAppStore } from "@/stores/useAppStore";
import { theme } from "@/theme";

export default function MonitorScreen() {
  const connection = useAppStore((s) => s.connections[0] ?? null);
  const fetchConnections = useAppStore((s) => s.fetchConnections);
  const [stats, setStats] = useState<SysStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetchConnections();
  }, [fetchConnections]);

  const load = useCallback(async () => {
    if (!connection) return;
    setError(null);
    try {
      setStats(await sysmonApi.stats(connection.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [connection]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!connection) {
    return <Text style={styles.dim}>No SSH connection configured.</Text>;
  }

  return (
    <ScrollView contentContainerStyle={styles.list}>
      <Pressable style={styles.refresh} onPress={() => void load()}>
        <Text style={styles.link}>Refresh</Text>
      </Pressable>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!stats ? (
        <Text style={styles.dim}>Loading…</Text>
      ) : (
        <>
          <Meter label="CPU" pct={stats.cpu.total} />
          <Meter
            label="Mem"
            pct={stats.mem.totalKb ? (stats.mem.usedKb / stats.mem.totalKb) * 100 : 0}
          />
          <Text style={styles.mono}>
            load {stats.load.map((n) => n.toFixed(2)).join("  ")}
          </Text>
          <Text style={styles.mono}>
            net ↓{(stats.net.rxBytesPerSec / 1024).toFixed(0)} KB/s ↑
            {(stats.net.txBytesPerSec / 1024).toFixed(0)} KB/s
          </Text>
          <Text style={styles.section}>Top processes</Text>
          {stats.procs.slice(0, 12).map((p) => (
            <Text key={p.pid} style={styles.mono} numberOfLines={1}>
              {String(p.pid).padStart(6)} {p.cpu.toFixed(1).padStart(5)}%{" "}
              {p.command}
            </Text>
          ))}
        </>
      )}
    </ScrollView>
  );
}

function Meter({ label, pct }: { label: string; pct: number }) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <View style={styles.meterRow}>
      <Text style={styles.meterLabel}>{label}</Text>
      <View style={styles.meterTrack}>
        <View style={[styles.meterFill, { width: `${clamped}%` }]} />
      </View>
      <Text style={styles.meterPct}>{clamped.toFixed(0)}%</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { padding: theme.pad, gap: 8 },
  refresh: { alignSelf: "flex-end" },
  link: { color: theme.accent },
  section: { color: theme.fg, fontWeight: "600", marginTop: 10 },
  mono: { color: theme.fg, fontFamily: theme.mono, fontSize: 12 },
  dim: { color: theme.fgDim, padding: theme.pad },
  error: { color: theme.danger },
  meterRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  meterLabel: { color: theme.fgDim, width: 36 },
  meterTrack: {
    flex: 1,
    height: 8,
    backgroundColor: theme.bgElevated,
    borderRadius: 4,
    overflow: "hidden",
  },
  meterFill: { height: 8, backgroundColor: theme.accent },
  meterPct: { color: theme.fg, width: 40, textAlign: "right" },
});
