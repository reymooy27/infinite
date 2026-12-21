import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { Text } from "@/components/Text";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import {
  usageApi,
  type RouterUsagePeriod,
  type RouterUsageStats,
} from "@/api/endpoints";
import { Screen } from "@/components/Screen";
import { getPref } from "@/lib/prefs";
import { theme } from "@/theme";

const PERIODS: Array<{ id: RouterUsagePeriod; label: string }> = [
  { id: "today", label: "Today" },
  { id: "24h", label: "24h" },
  { id: "7d", label: "7D" },
  { id: "30d", label: "30D" },
  { id: "60d", label: "60D" },
];

function fmtCompact(value: number | undefined) {
  const n = value ?? 0;
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`;
  return `${(n / 1_000_000).toFixed(2)}M`;
}

function fmtCost(value: number | undefined) {
  return `$${(value ?? 0).toFixed(4)}`;
}

function modelRows(stats: RouterUsageStats | null) {
  const entries = Object.entries(stats?.byModel ?? {});
  return entries
    .map(([label, e]) => ({ label, ...e }))
    .sort(
      (a, b) =>
        (b.cost ?? 0) - (a.cost ?? 0) ||
        (b.promptTokens ?? 0) + (b.completionTokens ?? 0) -
          ((a.promptTokens ?? 0) + (a.completionTokens ?? 0)),
    );
}

export default function UsageScreen() {
  const [period, setPeriod] = useState<RouterUsagePeriod>("7d");
  const [baseUrl, setBaseUrl] = useState<string | undefined>(undefined);
  const [ready, setReady] = useState(false);
  const [stats, setStats] = useState<RouterUsageStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void getPref<string>("router-usage-base-url", "").then((saved) => {
      setBaseUrl(saved.trim() || undefined);
      setReady(true);
    });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setStats(await usageApi.stats(period, baseUrl));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load usage");
    } finally {
      setLoading(false);
    }
  }, [period, baseUrl]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  const rows = modelRows(stats);
  const recent = (stats?.recentRequests ?? []).slice(0, 10);

  return (
    <Screen title="Usage" back subtitle="9router">
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => void load()}
            tintColor={theme.fgDim}
          />
        }
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.periods}
        >
          {PERIODS.map((p) => {
            const active = p.id === period;
            return (
              <Pressable
                key={p.id}
                onPress={() => setPeriod(p.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.period, active && styles.periodActive]}
              >
                <Text style={[styles.periodText, active && styles.periodTextActive]}>
                  {p.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="warning-outline" size={15} color={theme.danger} />
            <Text style={styles.error}>{error}</Text>
          </View>
        ) : null}

        <View style={styles.cards}>
          <Card label="Requests" value={fmtCompact(stats?.totalRequests)} />
          <Card label="Cost" value={fmtCost(stats?.totalCost)} />
          <Card label="Prompt" value={fmtCompact(stats?.totalPromptTokens)} />
          <Card
            label="Completion"
            value={fmtCompact(stats?.totalCompletionTokens)}
          />
        </View>

        {loading && !stats ? (
          <ActivityIndicator color={theme.accent} style={styles.loading} />
        ) : null}

        <Text style={styles.section}>By model</Text>
        {rows.length === 0 && !loading ? (
          <Text style={styles.dim}>No usage in this period.</Text>
        ) : (
          rows.map((r) => (
            <View key={r.label} style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.rowLabel} numberOfLines={1}>
                  {r.label}
                </Text>
                <Text style={styles.rowMeta} numberOfLines={1}>
                  {fmtCompact(r.requests)} req ·{" "}
                  {fmtCompact((r.promptTokens ?? 0) + (r.completionTokens ?? 0))}{" "}
                  tok
                </Text>
              </View>
              <Text style={styles.rowCost}>{fmtCost(r.cost)}</Text>
            </View>
          ))
        )}

        <Text style={styles.section}>Recent requests</Text>
        {recent.length === 0 && !loading ? (
          <Text style={styles.dim}>Nothing yet.</Text>
        ) : (
          recent.map((r, i) => (
            <View key={`${r.timestamp}-${i}`} style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.rowLabel} numberOfLines={1}>
                  {r.model}
                </Text>
                <Text style={styles.rowMeta} numberOfLines={1}>
                  {r.provider ? `${r.provider} · ` : ""}
                  {new Date(r.timestamp).toLocaleString([], {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </Text>
              </View>
              <View style={styles.reqRight}>
                <Text style={styles.rowMeta}>
                  {fmtCompact(r.promptTokens)}/{fmtCompact(r.completionTokens)}
                </Text>
                {r.status && r.status !== "success" ? (
                  <Text style={styles.rowStatus}>{r.status}</Text>
                ) : null}
              </View>
            </View>
          ))
        )}

        <Text style={styles.hint}>
          Source: {baseUrl ?? "server default (api.9router.com)"}. Change it in
          Settings.
        </Text>
      </ScrollView>
    </Screen>
  );
}

function Card({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardLabel}>{label}</Text>
      <Text style={styles.cardValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: theme.pad, gap: 10, paddingBottom: 32 },
  periods: { gap: 6, paddingBottom: 4 },
  period: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.bgAlt,
    minHeight: 36,
    justifyContent: "center",
  },
  periodActive: { backgroundColor: theme.primary, borderColor: theme.primary },
  periodText: { color: theme.fgDim, fontSize: 12, fontWeight: "600" },
  periodTextActive: { color: theme.onPrimary },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 10,
    borderRadius: theme.radius,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.danger,
  },
  error: { color: theme.danger, fontSize: 12, flex: 1 },
  cards: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  card: {
    flexGrow: 1,
    flexBasis: "47%",
    padding: 12,
    borderRadius: theme.radius,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.bgAlt,
    gap: 4,
  },
  cardLabel: {
    color: theme.fgDim,
    fontSize: 10,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  cardValue: { color: theme.fg, fontSize: 18, fontFamily: theme.mono },
  loading: { marginVertical: 10 },
  section: {
    color: theme.fgDim,
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 1,
    marginTop: 10,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: theme.radius,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.bgAlt,
  },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { color: theme.fg, fontSize: 12 },
  rowMeta: { color: theme.fgDim, fontSize: 10, fontFamily: theme.mono },
  rowCost: { color: theme.accent, fontSize: 12, fontFamily: theme.mono },
  reqRight: { alignItems: "flex-end", gap: 2 },
  rowStatus: { color: theme.danger, fontSize: 10 },
  dim: { color: theme.fgDim, fontSize: 12 },
  hint: { color: theme.fgDim, fontSize: 10, marginTop: 14, lineHeight: 15 },
});
