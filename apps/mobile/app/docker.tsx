import { Ionicons } from "@expo/vector-icons";
import type {
  DockerContainer,
  DockerContainerState,
  DockerImage,
  DockerNetwork,
  DockerVolume,
} from "@infinite/shared";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Text } from "@/components/Text";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { dockerApi } from "@/api/endpoints";
import { Screen } from "@/components/Screen";
import { Sheet } from "@/components/Sheet";
import { useAppStore } from "@/stores/useAppStore";
import { theme } from "@/theme";

type Tab = "containers" | "images" | "volumes" | "networks";

const STATE_COLORS: Record<DockerContainerState, string> = {
  running: theme.ok,
  exited: theme.fgDim,
  paused: theme.warn,
  created: theme.accent,
  restarting: theme.warn,
  dead: theme.danger,
  removing: theme.warn,
  other: theme.fgDim,
};

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "containers", label: "Containers" },
  { id: "images", label: "Images" },
  { id: "volumes", label: "Volumes" },
  { id: "networks", label: "Networks" },
];

function IconBtn({
  icon,
  label,
  onPress,
  danger,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  danger?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      style={({ pressed }) => [
        styles.iconBtn,
        danger && styles.iconBtnDanger,
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={16} color={danger ? theme.danger : theme.fg} />
    </Pressable>
  );
}

export default function DockerScreen() {
  const connection = useAppStore(
    (s) =>
      s.connections.find((c) => c.id === s.activeConnectionId) ??
      s.connections[0] ??
      null,
  );
  const fetchConnections = useAppStore((s) => s.fetchConnections);
  const router = useRouter();

  const [tab, setTab] = useState<Tab>("containers");
  const [containers, setContainers] = useState<DockerContainer[]>([]);
  const [images, setImages] = useState<DockerImage[]>([]);
  const [volumes, setVolumes] = useState<DockerVolume[]>([]);
  const [networks, setNetworks] = useState<DockerNetwork[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<{
    id: string;
    title: string;
    tab: "logs" | "inspect";
    content: string;
  } | null>(null);
  const [pruneResult, setPruneResult] = useState<string | null>(null);

  const connectionId = connection?.id;

  useEffect(() => {
    void fetchConnections();
  }, [fetchConnections]);

  const load = useCallback(async () => {
    if (!connectionId) return;
    setLoading(true);
    setError(null);
    try {
      const [c, i, v, n] = await Promise.all([
        dockerApi.containers(connectionId, true),
        dockerApi.images(connectionId),
        dockerApi.volumes(connectionId),
        dockerApi.networks(connectionId),
      ]);
      setContainers(c);
      setImages(i);
      setVolumes(v);
      setNetworks(n);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load Docker data");
    } finally {
      setLoading(false);
    }
  }, [connectionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = useCallback(
    async (action: string, id: string) => {
      if (!connectionId) return;
      try {
        const res = await dockerApi.action(connectionId, action, id);
        if (!res.ok) setError(res.message ?? `Failed to ${action}`);
        await load();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Action failed");
      }
    },
    [connectionId, load],
  );

  const confirmAction = useCallback(
    (message: string, run: () => Promise<void> | void) => {
      Alert.alert("Confirm", message, [
        { text: "Cancel", style: "cancel" },
        { text: "Confirm", style: "destructive", onPress: () => void run() },
      ]);
    },
    [],
  );

  const removeContainer = useCallback(
    (c: DockerContainer) =>
      confirmAction(`Remove container "${c.names}"?`, () => act("remove", c.id)),
    [act, confirmAction],
  );

  const openDetail = useCallback(
    async (c: DockerContainer) => {
      if (!connectionId) return;
      setDetail({ id: c.id, title: c.names, tab: "logs", content: "Loading…" });
      try {
        const logs = await dockerApi.logs(connectionId, c.id, 500);
        setDetail({ id: c.id, title: c.names, tab: "logs", content: logs || "(no logs)" });
      } catch (e) {
        setDetail({
          id: c.id,
          title: c.names,
          tab: "logs",
          content: e instanceof Error ? e.message : "Failed to load logs",
        });
      }
    },
    [connectionId],
  );

  const switchDetailTab = useCallback(
    async (id: string, title: string, next: "logs" | "inspect") => {
      if (!connectionId) return;
      setDetail({ id, title, tab: next, content: "Loading…" });
      try {
        const content =
          next === "logs"
            ? (await dockerApi.logs(connectionId, id, 500)) || "(no logs)"
            : (await dockerApi.inspect(connectionId, id)) || "(no output)";
        setDetail({ id, title, tab: next, content });
      } catch (e) {
        setDetail({
          id,
          title,
          tab: next,
          content: e instanceof Error ? e.message : "Failed to load",
        });
      }
    },
    [connectionId],
  );

  const removeImage = useCallback(
    (img: DockerImage) =>
      confirmAction(
        `Remove image ${img.repository || "<none>"}${img.tag ? `:${img.tag}` : ""}?`,
        async () => {
          if (!connectionId) return;
          try {
            await dockerApi.removeImage(connectionId, img.id);
            await load();
          } catch (e) {
            setError(e instanceof Error ? e.message : "Remove failed");
          }
        },
      ),
    [connectionId, confirmAction, load],
  );

  const removeVolume = useCallback(
    (vol: DockerVolume) =>
      confirmAction(`Remove volume ${vol.name}?`, async () => {
        if (!connectionId) return;
        try {
          await dockerApi.removeVolume(connectionId, vol.name);
          await load();
        } catch (e) {
          setError(e instanceof Error ? e.message : "Remove failed");
        }
      }),
    [connectionId, confirmAction, load],
  );

  const removeNetwork = useCallback(
    (net: DockerNetwork) =>
      confirmAction(`Remove network ${net.name}?`, async () => {
        if (!connectionId) return;
        try {
          await dockerApi.removeNetwork(connectionId, net.id);
          await load();
        } catch (e) {
          setError(e instanceof Error ? e.message : "Remove failed");
        }
      }),
    [connectionId, confirmAction, load],
  );

  const prune = useCallback(() => {
    if (!connectionId) return;
    confirmAction(
      "Prune unused containers, images, networks and build cache?",
      async () => {
        try {
          const res = await dockerApi.prune(connectionId, false);
          setPruneResult(
            [
              `containers: ${res.containers || "—"}`,
              `images: ${res.images || "—"}`,
              `networks: ${res.networks || "—"}`,
              `build cache: ${res.buildCache || "—"}`,
            ].join("\n"),
          );
          await load();
        } catch (e) {
          setError(e instanceof Error ? e.message : "Prune failed");
        }
      },
    );
  }, [connectionId, confirmAction, load]);

  if (!connection) {
    return (
      <Screen title="Docker" back>
        <View style={styles.center}>
          <Text style={styles.dim}>No SSH connection configured.</Text>
          <Text style={styles.hint}>Add one in Connections.</Text>
        </View>
      </Screen>
    );
  }

  const count =
    tab === "containers"
      ? containers.length
      : tab === "images"
        ? images.length
        : tab === "volumes"
          ? volumes.length
          : networks.length;

  return (
    <Screen
      title="Docker"
      back
      subtitle={`${count} ${tab}`}
      right={
        <View style={styles.headActions}>
          <Pressable onPress={prune} hitSlop={6} accessibilityLabel="Prune unused">
            <Ionicons name="trash-bin-outline" size={18} color={theme.fgDim} />
          </Pressable>
          <Pressable
            onPress={() => void load()}
            disabled={loading}
            hitSlop={6}
            accessibilityLabel="Refresh"
          >
            {loading ? (
              <ActivityIndicator color={theme.accent} size="small" />
            ) : (
              <Ionicons name="refresh" size={20} color={theme.fg} />
            )}
          </Pressable>
        </View>
      }
    >
      <View style={styles.body}>
        <Pressable onPress={() => router.push("/connections")} style={styles.serverRow}>
          <Ionicons name="server-outline" size={14} color={theme.accent} />
          <Text style={styles.serverText} numberOfLines={1}>
            {connection.name} ({connection.username}@{connection.host})
          </Text>
          <Text style={styles.link}>Change</Text>
        </Pressable>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.tabsBar}
          contentContainerStyle={styles.tabs}
        >
          {TABS.map((t) => (
            <Pressable
              key={t.id}
              onPress={() => setTab(t.id)}
              accessibilityRole="button"
              accessibilityState={{ selected: tab === t.id }}
              style={[styles.tab, tab === t.id && styles.tabActive]}
            >
              <Text style={[styles.tabText, tab === t.id && styles.tabTextActive]}>
                {t.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <ScrollView contentContainerStyle={styles.list}>
          {loading && count === 0 ? (
            <Text style={styles.dim}>Loading…</Text>
          ) : tab === "containers" ? (
            containers.length === 0 ? (
              <Text style={styles.dim}>No containers</Text>
            ) : (
              containers.map((c) => {
                const running = c.state === "running";
                const paused = c.state === "paused";
                return (
                  <View key={c.id} style={styles.card}>
                    <Pressable onPress={() => void openDetail(c)} style={styles.cardTop}>
                      <View style={styles.cardHead}>
                        <View
                          style={[styles.dot, { backgroundColor: STATE_COLORS[c.state] }]}
                        />
                        <Text style={styles.name} numberOfLines={1}>
                          {c.names}
                        </Text>
                        <Text style={styles.state}>{c.state}</Text>
                      </View>
                      <Text style={styles.meta} numberOfLines={1}>
                        {c.image}
                      </Text>
                      <Text style={styles.mono} numberOfLines={1}>
                        {c.id.slice(0, 12)}
                        {c.ports ? ` · ${c.ports}` : ""}
                      </Text>
                      {c.cpuPerc || c.memUsage ? (
                        <Text style={styles.statsLine} numberOfLines={2}>
                          CPU {c.cpuPerc || "—"} · MEM {c.memUsage || "—"}
                          {c.memPerc ? ` (${c.memPerc})` : ""}
                          {c.netIO ? ` · NET ${c.netIO}` : ""}
                          {c.pids ? ` · PIDS ${c.pids}` : ""}
                        </Text>
                      ) : null}
                    </Pressable>
                    <View style={styles.actions}>
                      {!running && !paused ? (
                        <IconBtn icon="play" label="Start" onPress={() => void act("start", c.id)} />
                      ) : null}
                      {running ? (
                        <IconBtn icon="stop" label="Stop" onPress={() => void act("stop", c.id)} />
                      ) : null}
                      <IconBtn icon="refresh" label="Restart" onPress={() => void act("restart", c.id)} />
                      {running && !paused ? (
                        <IconBtn icon="pause" label="Pause" onPress={() => void act("pause", c.id)} />
                      ) : null}
                      {paused ? (
                        <IconBtn
                          icon="play"
                          label="Unpause"
                          onPress={() => void act("unpause", c.id)}
                        />
                      ) : null}
                      <View style={styles.spacer} />
                      <IconBtn icon="document-text-outline" label="Logs" onPress={() => void openDetail(c)} />
                      <IconBtn
                        icon="trash-outline"
                        label="Remove"
                        danger
                        onPress={() => removeContainer(c)}
                      />
                    </View>
                  </View>
                );
              })
            )
          ) : tab === "images" ? (
            images.length === 0 ? (
              <Text style={styles.dim}>No images</Text>
            ) : (
              images.map((img) => (
                <View key={img.id} style={styles.row}>
                  <View style={styles.rowMid}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {img.repository || "<none>"}
                      {img.tag ? `:${img.tag}` : ""}
                    </Text>
                    <Text style={styles.mono} numberOfLines={1}>
                      {img.id.slice(0, 20)} · {img.size} · {img.created}
                    </Text>
                  </View>
                  <IconBtn icon="trash-outline" label="Remove" danger onPress={() => removeImage(img)} />
                </View>
              ))
            )
          ) : tab === "volumes" ? (
            volumes.length === 0 ? (
              <Text style={styles.dim}>No volumes</Text>
            ) : (
              volumes.map((vol) => (
                <View key={vol.name} style={styles.row}>
                  <View style={styles.rowMid}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {vol.name}
                    </Text>
                    <Text style={styles.mono} numberOfLines={1}>
                      {vol.driver} · {vol.size || "—"}
                    </Text>
                  </View>
                  <IconBtn icon="trash-outline" label="Remove" danger onPress={() => removeVolume(vol)} />
                </View>
              ))
            )
          ) : networks.length === 0 ? (
            <Text style={styles.dim}>No networks</Text>
          ) : (
            networks.map((net) => (
              <View key={net.id} style={styles.row}>
                <View style={styles.rowMid}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {net.name}
                  </Text>
                  <Text style={styles.mono} numberOfLines={1}>
                    {net.id.slice(0, 20)} · {net.driver} · {net.scope}
                  </Text>
                </View>
                <IconBtn icon="trash-outline" label="Remove" danger onPress={() => removeNetwork(net)} />
              </View>
            ))
          )}
        </ScrollView>
      </View>

      <Sheet
        visible={detail !== null}
        onClose={() => setDetail(null)}
        detents={[0.7, 0.95]}
      >
        <View style={styles.sheet}>
          {detail ? (
            <>
              <View style={styles.sheetHead}>
                <Text style={styles.cardTitle} numberOfLines={1}>
                  {detail.title}
                </Text>
                <Pressable onPress={() => setDetail(null)} hitSlop={10}>
                  <Ionicons name="close" size={18} color={theme.fgDim} />
                </Pressable>
              </View>
              <View style={styles.segment}>
                {(["logs", "inspect"] as const).map((t) => (
                  <Pressable
                    key={t}
                    onPress={() => void switchDetailTab(detail.id, detail.title, t)}
                    style={[styles.segBtn, detail.tab === t && styles.segBtnActive]}
                  >
                    <Text
                      style={[styles.segText, detail.tab === t && styles.segTextActive]}
                    >
                      {t === "logs" ? "Logs" : "Inspect"}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <ScrollView contentContainerStyle={styles.detailBody}>
                <Text selectable style={styles.mono}>
                  {detail.content}
                </Text>
              </ScrollView>
            </>
          ) : null}
        </View>
      </Sheet>

      <Sheet
        visible={pruneResult !== null}
        onClose={() => setPruneResult(null)}
        detents={[0.5]}
      >
        <View style={styles.sheet}>
          {pruneResult ? (
            <>
              <View style={styles.sheetHead}>
                <Text style={styles.cardTitle}>Prune result</Text>
                <Pressable onPress={() => setPruneResult(null)} hitSlop={10}>
                  <Ionicons name="close" size={18} color={theme.fgDim} />
                </Pressable>
              </View>
              <ScrollView contentContainerStyle={styles.detailBody}>
                <Text selectable style={styles.mono}>
                  {pruneResult}
                </Text>
              </ScrollView>
            </>
          ) : null}
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6 },
  headActions: { flexDirection: "row", alignItems: "center", gap: 16 },
  serverRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: theme.pad,
    paddingVertical: 8,
  },
  serverText: { color: theme.fgDim, fontSize: 12, flex: 1 },
  link: { color: theme.accent, fontWeight: "600", fontSize: 12 },
  tabs: { paddingHorizontal: theme.pad, gap: 8, paddingBottom: 8 },
  tabsBar: { flexGrow: 0, flexShrink: 0 },
  tab: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.border,
  },
  tabActive: { backgroundColor: theme.primary, borderColor: theme.primary },
  tabText: { color: theme.fgDim, fontSize: 12, fontWeight: "600" },
  tabTextActive: { color: theme.onPrimary },
  list: { padding: theme.pad, paddingTop: 4, gap: 10 },
  card: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    padding: 12,
    gap: 8,
  },
  cardTop: { gap: 4 },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  name: { color: theme.fg, fontWeight: "600", flex: 1 },
  state: {
    color: theme.fgDim,
    fontSize: 10,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  meta: { color: theme.fgDim, fontSize: 12, fontFamily: theme.mono },
  mono: { color: theme.fgDim, fontSize: 11, fontFamily: theme.mono },
  statsLine: { color: theme.accent, fontSize: 11, fontFamily: theme.mono, marginTop: 2 },
  actions: { flexDirection: "row", gap: 8, alignItems: "center" },
  spacer: { flex: 1 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: "center",
    justifyContent: "center",
  },
  iconBtnDanger: { borderColor: theme.danger },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  rowMid: { flex: 1, gap: 2 },
  rowTitle: { color: theme.fg, fontSize: 13 },
  sheet: { flex: 1 },
  sheetHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: theme.pad,
    paddingBottom: 8,
  },
  cardTitle: { color: theme.fg, fontWeight: "600", fontSize: 13, flexShrink: 1 },
  segment: {
    flexDirection: "row",
    backgroundColor: theme.bgElevated,
    borderRadius: 6,
    marginHorizontal: theme.pad,
    marginBottom: 8,
    alignSelf: "flex-start",
  },
  segBtn: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 6 },
  segBtnActive: { backgroundColor: theme.primary },
  segText: { color: theme.fgDim, fontSize: 11, fontWeight: "600" },
  segTextActive: { color: theme.onPrimary },
  detailBody: { padding: theme.pad, paddingTop: 4 },
  dim: { color: theme.fgDim, fontSize: 12 },
  hint: { color: theme.fgDim, fontSize: 12 },
  error: { color: theme.danger, fontSize: 12, paddingHorizontal: theme.pad, paddingBottom: 6 },
  pressed: { opacity: 0.7 },
});