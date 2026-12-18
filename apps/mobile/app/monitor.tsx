import { Ionicons } from "@expo/vector-icons";
import type {
  DiskCleanupResultEntry,
  DiskCleanupScanEntry,
  SysStats,
  VpnProfileEntry,
} from "@infinite/shared";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Text, TextInput } from "@/components/Text";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { sysmonApi, vpnApi } from "@/api/endpoints";
import { CopyButton } from "@/components/CopyButton";
import { Screen } from "@/components/Screen";
import { Sheet } from "@/components/Sheet";
import { useAppStore } from "@/stores/useAppStore";
import { theme } from "@/theme";

const POLL_MS = 3000;

const CLEANUP_LABELS: Record<string, string> = {
  trash: "Trash",
  tmp: "Temp files",
  pkgcache: "Package cache",
  logs: "Logs & journal",
};

function fmtKb(kb: number): string {
  if (kb >= 1024 * 1024) return `${(kb / 1024 / 1024).toFixed(1)}G`;
  if (kb >= 1024) return `${(kb / 1024).toFixed(0)}M`;
  return `${kb}K`;
}

function fmtBytesPerSec(b: number): string {
  if (b >= 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB/s`;
  if (b >= 1024) return `${(b / 1024).toFixed(0)} KB/s`;
  return `${Math.round(b)} B/s`;
}

function fmtUptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return [d ? `${d}d` : "", h ? `${h}h` : "", `${m}m`].filter(Boolean).join(" ");
}

function meterColor(pct: number): string {
  if (pct >= 85) return theme.danger;
  if (pct >= 60) return theme.warn;
  return theme.ok;
}

function Meter({ pct, height = 7 }: { pct: number; height?: number }) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <View style={[styles.meterTrack, { height }]}>
      <View
        style={[
          styles.meterFill,
          { width: `${clamped}%`, backgroundColor: meterColor(clamped), height },
        ]}
      />
    </View>
  );
}

function Card({
  title,
  right,
  children,
}: {
  title: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <Text style={styles.cardTitle}>{title}</Text>
        {right ? <View style={styles.cardRight}>{right}</View> : null}
      </View>
      {children}
    </View>
  );
}

function Segment({
  value,
  options,
  onChange,
}: {
  value: string;
  options: Array<{ id: string; label: string }>;
  onChange: (id: string) => void;
}) {
  return (
    <View style={styles.segment}>
      {options.map((o) => (
        <Pressable
          key={o.id}
          onPress={() => onChange(o.id)}
          accessibilityRole="button"
          accessibilityState={{ selected: value === o.id }}
          style={[styles.segBtn, value === o.id && styles.segBtnActive]}
        >
          <Text style={[styles.segText, value === o.id && styles.segTextActive]}>
            {o.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

function DiskCleanupCard({
  connectionId,
  onCleaned,
}: {
  connectionId: number;
  onCleaned: () => void;
}) {
  const [rows, setRows] = useState<DiskCleanupScanEntry[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<DiskCleanupResultEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  const scan = useCallback(async () => {
    setBusy(true);
    setError(null);
    setResults([]);
    try {
      setRows(await sysmonApi.diskCleanupScan(connectionId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Scan failed");
    } finally {
      setBusy(false);
    }
  }, [connectionId]);

  useEffect(() => {
    void scan();
  }, [scan]);

  const toggle = (id: string) =>
    setPicked((cur) =>
      cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id],
    );

  const selectedKb = (rows ?? [])
    .filter((r) => picked.includes(r.id))
    .reduce((a, r) => a + r.sizeKb, 0);
  const totalFreed = results.reduce((a, r) => a + r.reclaimedKb, 0);

  const run = useCallback(() => {
    Alert.alert(
      "Disk cleanup",
      `Delete ${picked.length} target(s)? ${fmtKb(selectedKb)} estimated.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setBusy(true);
            setError(null);
            try {
              const res = await sysmonApi.diskCleanupRun(connectionId, picked);
              setRows(res.scan);
              setResults(res.results);
              setPicked([]);
              onCleaned();
            } catch (e) {
              setError(e instanceof Error ? e.message : "Cleanup failed");
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  }, [connectionId, picked, selectedKb, onCleaned]);

  return (
    <Card
      title="Disk cleanup"
      right={
        <Pressable onPress={() => void scan()} disabled={busy} hitSlop={8}>
          {busy ? (
            <ActivityIndicator color={theme.accent} size="small" />
          ) : (
            <Text style={styles.link}>Scan</Text>
          )}
        </Pressable>
      }
    >
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!rows ? (
        <Text style={styles.dim}>Scanning…</Text>
      ) : rows.every((r) => r.sizeKb === 0) ? (
        <Text style={styles.dim}>Nothing to reclaim on this host.</Text>
      ) : (
        <>
          {rows.map((r) => (
            <Pressable
              key={r.id}
              onPress={() => toggle(r.id)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: picked.includes(r.id) }}
              style={styles.cleanRow}
            >
              <Ionicons
                name={picked.includes(r.id) ? "checkbox" : "square-outline"}
                size={16}
                color={picked.includes(r.id) ? theme.accent : theme.fgDim}
              />
              <View style={styles.cleanMid}>
                <Text style={styles.cleanLabel}>
                  {CLEANUP_LABELS[r.id] ?? r.id}
                </Text>
                {r.detail ? (
                  <Text style={styles.dim} numberOfLines={1}>
                    {r.detail}
                  </Text>
                ) : null}
              </View>
              <Text style={styles.cleanSize}>{fmtKb(r.sizeKb)}</Text>
            </Pressable>
          ))}
          <View style={styles.cleanFoot}>
            <Text style={styles.dim}>
              {picked.length} selected · {fmtKb(selectedKb)}
            </Text>
            <Pressable
              onPress={run}
              disabled={picked.length === 0 || busy}
              style={({ pressed }) => [
                styles.cleanBtn,
                (picked.length === 0 || busy) && styles.disabled,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.cleanBtnText}>Clean</Text>
            </Pressable>
          </View>
        </>
      )}

      {results.length > 0 ? (
        <View style={styles.results}>
          <View style={styles.cleanFoot}>
            <Text style={styles.dim}>After cleanup</Text>
            <Text style={totalFreed > 0 ? styles.okText : styles.warnText}>
              {totalFreed > 0 ? `Freed ${fmtKb(totalFreed)}` : "Nothing reclaimed"}
            </Text>
          </View>
          {results.map((r) => (
            <View key={r.id} style={styles.cleanRow}>
              <Text style={[styles.cleanLabel, styles.resultLabel]}>
                {CLEANUP_LABELS[r.id] ?? r.id}
              </Text>
              <Text
                style={[
                  styles.cleanSize,
                  r.reclaimedKb > 0 ? styles.okText : styles.dim,
                ]}
              >
                {r.reclaimedKb > 0 ? `-${fmtKb(r.reclaimedKb)}` : "—"}
              </Text>
              <Text style={[styles.cleanSize, styles.dim]}>
                {fmtKb(r.beforeKb)} → {fmtKb(r.afterKb)}
              </Text>
            </View>
          ))}
          {results
            .filter((r) => !r.ok)
            .map((r) => (
              <Text key={`${r.id}-err`} style={styles.warnText} numberOfLines={2}>
                {CLEANUP_LABELS[r.id] ?? r.id}: {r.message}
              </Text>
            ))}
        </View>
      ) : null}
    </Card>
  );
}

function VpnSheet({
  visible,
  onClose,
  connectionId,
  vpn,
  onChanged,
}: {
  visible: boolean;
  onClose: () => void;
  connectionId: number;
  vpn: SysStats["vpn"];
  onChanged: () => void;
}) {
  const [profiles, setProfiles] = useState<VpnProfileEntry[]>([]);
  const [dir, setDir] = useState("");
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState<"connect" | "disconnect" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [log, setLog] = useState<string | null>(null);
  const [showAuth, setShowAuth] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [uploading, setUploading] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await vpnApi.profiles(connectionId);
      setProfiles(res.profiles);
      setDir(res.dir);
      setSelected((cur) =>
        res.profiles.some((p) => p.name === cur)
          ? cur
          : (res.profiles[0]?.name ?? ""),
      );
    } catch {
      // host may not expose profiles; keep the sheet usable
    }
  }, [connectionId]);

  const upload = useCallback(async () => {
    setError(null);
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: "*/*",
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (res.canceled) return;
      const asset = res.assets?.[0];
      if (!asset) return;
      setUploading(true);
      const content = await new File(asset.uri).text();
      const saved = await vpnApi.saveProfile(connectionId, asset.name, content);
      if (!saved.ok) {
        setError(saved.message);
        return;
      }
      await refresh();
      if (saved.name) setSelected(saved.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }, [connectionId, refresh]);

  useEffect(() => {
    if (visible) void refresh();
  }, [visible, refresh]);

  const toggle = useCallback(
    async (action: "connect" | "disconnect") => {
      setBusy(action);
      setError(null);
      setLog(null);
      try {
        const profile =
          action === "connect" ? selected : (vpn.profile ?? "");
        const res =
          action === "connect"
            ? await vpnApi.connect(connectionId, profile)
            : await vpnApi.disconnect(connectionId, profile);
        if (!res.ok) {
          setError(res.setupHint ? `${res.message}\n\n${res.setupHint}` : res.message);
          if (res.authHint) setShowAuth(true);
          return;
        }
        onChanged();
      } catch (e) {
        setError(e instanceof Error ? e.message : `Failed to ${action}`);
      } finally {
        setBusy(null);
      }
    },
    [connectionId, selected, vpn.profile, onChanged],
  );

  const saveAuth = useCallback(async () => {
    if (!selected) return;
    setError(null);
    try {
      const res = await vpnApi.saveAuth(connectionId, selected, username, password);
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setShowAuth(false);
      setPassword("");
      await refresh();
      await toggle("connect");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save credentials");
    }
  }, [connectionId, selected, username, password, refresh, toggle]);

  const showLog = useCallback(async () => {
    try {
      setLog(await vpnApi.log(connectionId, vpn.profile ?? selected));
    } catch {
      setLog("(failed to fetch log)");
    }
  }, [connectionId, vpn.profile, selected]);

  const removeProfile = useCallback(() => {
    if (!selected) return;
    Alert.alert("Remove profile", `Delete ${selected}?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: async () => {
          try {
            const res = await vpnApi.removeProfile(connectionId, selected);
            if (!res.ok) setError(res.message);
            await refresh();
          } catch (e) {
            setError(e instanceof Error ? e.message : "Failed to remove profile");
          }
        },
      },
    ]);
  }, [connectionId, selected, refresh]);

  const selectedEntry = profiles.find((p) => p.name === selected);

  return (
    <Sheet visible={visible} onClose={onClose} detents={[0.6, 0.95]}>
      <View style={styles.sheet}>
        <View style={styles.sheetHead}>
          <Text style={styles.cardTitle}>VPN</Text>
          <Pressable onPress={onClose} hitSlop={10}>
            <Ionicons name="close" size={18} color={theme.fgDim} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.sheetBody}>
          {!vpn.installed ? (
            <Text style={styles.dim}>OpenVPN is not installed on this host.</Text>
          ) : vpn.running ? (
            <>
              <Text style={vpn.tunIp ? styles.okText : styles.warnText}>
                {vpn.tunIp
                  ? `${vpn.tunName} ${vpn.tunIp} · ${fmtUptime(vpn.connectedSec)}`
                  : "connecting…"}
              </Text>
              {vpn.profile ? <Text style={styles.dim}>{vpn.profile}</Text> : null}
              <View style={styles.rowBtns}>
                <Pressable style={styles.btn} onPress={() => void showLog()}>
                  <Text style={styles.btnText}>Log</Text>
                </Pressable>
                <Pressable
                  style={styles.btn}
                  disabled={busy !== null}
                  onPress={() => void toggle("disconnect")}
                >
                  <Text style={styles.btnText}>
                    {busy === "disconnect" ? "Stopping…" : "Disconnect"}
                  </Text>
                </Pressable>
              </View>
            </>
          ) : (
            <>
              {profiles.length === 0 ? (
                <Text style={styles.dim}>
                  No profiles found in {dir || "/etc/openvpn/client"}.
                </Text>
              ) : (
                <>
                  {profiles.map((p) => (
                    <Pressable
                      key={p.name}
                      onPress={() => setSelected(p.name)}
                      style={[styles.profileRow, selected === p.name && styles.profileActive]}
                    >
                      <Ionicons
                        name={selected === p.name ? "radio-button-on" : "radio-button-off"}
                        size={16}
                        color={selected === p.name ? theme.accent : theme.fgDim}
                      />
                      <Text style={styles.profileName} numberOfLines={1}>
                        {p.name}
                        {p.managed ? " (saved)" : p.fromDir ? " (dir)" : ""}
                      </Text>
                    </Pressable>
                  ))}
                  <View style={styles.rowBtns}>
                    <Pressable
                      style={[styles.btn, styles.btnPrimary]}
                      disabled={busy !== null || !selected}
                      onPress={() => void toggle("connect")}
                    >
                      <Text style={[styles.btnText, styles.btnTextPrimary]}>
                        {busy === "connect" ? "Connecting…" : "Connect"}
                      </Text>
                    </Pressable>
                    {selectedEntry?.managed ? (
                      <Pressable style={styles.btn} onPress={removeProfile}>
                        <Text style={[styles.btnText, styles.errText]}>Remove</Text>
                      </Pressable>
                    ) : null}
                    {selectedEntry?.managed || selectedEntry?.fromDir ? (
                      <Pressable
                        style={styles.btn}
                        onPress={() => setShowAuth((s) => !s)}
                      >
                        <Text style={styles.btnText}>Credentials</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </>
              )}

              <Pressable
                style={styles.btn}
                disabled={uploading}
                onPress={() => void upload()}
              >
                <Text style={styles.btnText}>
                  {uploading ? "Uploading…" : "Upload .ovpn"}
                </Text>
              </Pressable>

              {showAuth && selected ? (
                <View style={styles.authBox}>
                  <Text style={styles.dim}>
                    {selected} needs a username/password (auth-user-pass).
                  </Text>
                  <TextInput
                    value={username}
                    onChangeText={setUsername}
                    placeholder="username"
                    placeholderTextColor={theme.fgDim}
                    autoCapitalize="none"
                    style={styles.input}
                  />
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    placeholder="password"
                    placeholderTextColor={theme.fgDim}
                    secureTextEntry
                    autoCapitalize="none"
                    style={styles.input}
                  />
                  <Pressable
                    style={[styles.btn, styles.btnPrimary]}
                    onPress={() => void saveAuth()}
                  >
                    <Text style={[styles.btnText, styles.btnTextPrimary]}>
                      Save & connect
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </>
          )}

          {error ? (
            <View style={styles.errorBox}>
              <Text selectable style={styles.error}>
                {error}
              </Text>
              <CopyButton text={error} />
            </View>
          ) : null}
          {log ? (
            <View style={styles.logBox}>
              <View style={styles.logHead}>
                <Text style={styles.dim}>Log</Text>
                <CopyButton text={log} />
              </View>
              <Text selectable style={styles.mono}>
                {log}
              </Text>
            </View>
          ) : null}
        </ScrollView>
      </View>
    </Sheet>
  );
}

export default function MonitorScreen() {
  const connection = useAppStore(
    (s) =>
      s.connections.find((c) => c.id === s.activeConnectionId) ??
      s.connections[0] ??
      null,
  );
  const connections = useAppStore((s) => s.connections);
  const setActiveConnection = useAppStore((s) => s.setActiveConnection);
  const fetchConnections = useAppStore((s) => s.fetchConnections);
  const [stats, setStats] = useState<SysStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sort, setSort] = useState<"cpu" | "mem">("mem");
  const [vpnOpen, setVpnOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const inFlight = useRef(0);
  const requestSeq = useRef(0);

  const connectionId = connection?.id;

  useEffect(() => {
    void fetchConnections();
  }, [fetchConnections]);

  useEffect(() => {
    requestSeq.current++;
    inFlight.current = 0;
    setStats(null);
    setError(null);
  }, [connectionId]);

  const load = useCallback(
    async (spinner = false) => {
      if (!connectionId || inFlight.current) return;
      const seq = ++requestSeq.current;
      inFlight.current = seq;
      if (spinner) setLoading(true);
      try {
        const s = await sysmonApi.stats(connectionId, sort);
        if (requestSeq.current !== seq) return;
        setStats(s);
        setError(null);
      } catch (e) {
        if (requestSeq.current !== seq) return;
        setError(e instanceof Error ? e.message : "Failed to load stats");
      } finally {
        if (inFlight.current === seq) inFlight.current = 0;
        if (requestSeq.current === seq && spinner) setLoading(false);
      }
    },
    [connectionId, sort],
  );

  useFocusEffect(
    useCallback(() => {
      if (!connectionId) return;
      void load(true);
      const id = setInterval(() => void load(), POLL_MS);
      return () => clearInterval(id);
    }, [connectionId, load]),
  );

  const doKill = useCallback(
    async (pid: number, signal: "TERM" | "KILL") => {
      if (!connectionId) return;
      try {
        await sysmonApi.kill(connectionId, pid, signal);
        await load();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Kill failed");
      }
    },
    [connectionId, load],
  );

  const confirmKill = useCallback(
    (pid: number, name: string) => {
      Alert.alert("Kill process", `${name} (pid ${pid})?`, [
        { text: "Cancel", style: "cancel" },
        { text: "Term", onPress: () => void doKill(pid, "TERM") },
        {
          text: "Kill -9",
          style: "destructive",
          onPress: () => void doKill(pid, "KILL"),
        },
      ]);
    },
    [doKill],
  );

  if (!connection) {
    return (
      <Screen title="System Monitor" back>
        <View style={styles.center}>
          <Text style={styles.dim}>No SSH connection configured.</Text>
          <Text style={styles.hint}>Add one in Connections.</Text>
        </View>
      </Screen>
    );
  }

  const memPct = stats?.mem.totalKb
    ? (stats.mem.usedKb / stats.mem.totalKb) * 100
    : 0;
  const swapPct = stats?.mem.swapTotalKb
    ? (stats.mem.swapUsedKb / stats.mem.swapTotalKb) * 100
    : 0;

  return (
    <Screen
      title="System Monitor"
      back
      subtitle={stats ? `up ${fmtUptime(stats.uptimeSec)}` : undefined}
      right={
        <Pressable
          onPress={() => void load(true)}
          disabled={loading}
          hitSlop={8}
          accessibilityLabel="Refresh stats"
        >
          {loading ? (
            <ActivityIndicator color={theme.accent} size="small" />
          ) : (
            <Ionicons name="refresh" size={20} color={theme.fg} />
          )}
        </Pressable>
      }
    >
      <ScrollView contentContainerStyle={styles.list}>
        <Pressable onPress={() => setPickerOpen(true)} style={styles.serverRow}>
          <Ionicons name="server-outline" size={14} color={theme.accent} />
          <Text style={styles.serverText} numberOfLines={1}>
            {connection.name} ({connection.username}@{connection.host})
          </Text>
          <Text style={styles.link}>Change</Text>
        </Pressable>

        {error && !stats ? <Text style={styles.error}>{error}</Text> : null}

        {!stats ? (
          loading ? (
            <Text style={styles.dim}>Loading…</Text>
          ) : (
            <Text style={styles.dim}>No data.</Text>
          )
        ) : (
          <>
            <Card
              title="CPU"
              right={
                <Text style={styles.rightText}>
                  {stats.cpu.total.toFixed(0)}%
                  {stats.os === "windows"
                    ? ""
                    : ` · load ${stats.load.map((n) => n.toFixed(2)).join(" ")}`}
                </Text>
              }
            >
              <Meter pct={stats.cpu.total} height={9} />
              <View style={styles.cores}>
                {stats.cpu.cores.map((c, i) => (
                  <View key={i} style={styles.core}>
                    <Text style={styles.coreLabel}>c{i}</Text>
                    <View style={styles.coreMeter}>
                      <Meter pct={c} />
                    </View>
                    <Text style={styles.corePct}>{c.toFixed(0)}%</Text>
                  </View>
                ))}
              </View>
            </Card>

            <Card
              title="Memory"
              right={
                <Text style={styles.rightText}>
                  {fmtKb(stats.mem.usedKb)} / {fmtKb(stats.mem.totalKb)}
                </Text>
              }
            >
              <Meter pct={memPct} height={9} />
              {stats.mem.swapTotalKb > 0 ? (
                <View style={styles.swap}>
                  <Text style={styles.dim}>
                    swap {fmtKb(stats.mem.swapUsedKb)} / {fmtKb(stats.mem.swapTotalKb)}
                  </Text>
                  <Meter pct={swapPct} />
                </View>
              ) : null}
            </Card>

            <Card
              title="Network"
              right={
                <Text style={styles.rightText}>
                  ↓ {fmtBytesPerSec(stats.net.rxBytesPerSec)} · ↑{" "}
                  {fmtBytesPerSec(stats.net.txBytesPerSec)}
                </Text>
              }
            >
              <View style={styles.rowBtns}>
                <View style={styles.netPill}>
                  <Text style={styles.dim}>
                    ↓ {fmtBytesPerSec(stats.net.rxBytesPerSec)}
                  </Text>
                </View>
                <View style={styles.netPill}>
                  <Text style={styles.dim}>
                    ↑ {fmtBytesPerSec(stats.net.txBytesPerSec)}
                  </Text>
                </View>
              </View>
              {stats.os === "windows" ? null : (
              <View style={styles.vpnRow}>
                <Ionicons
                  name="shield-outline"
                  size={14}
                  color={
                    stats.vpn?.running && stats.vpn.tunIp ? theme.ok : theme.fgDim
                  }
                />
                <Text style={styles.vpnText} numberOfLines={1}>
                  {stats.vpn?.installed
                    ? stats.vpn.running
                      ? stats.vpn.tunIp
                        ? `VPN ${stats.vpn.tunName} ${stats.vpn.tunIp}`
                        : "VPN connecting…"
                      : "VPN off"
                    : "OpenVPN not installed"}
                </Text>
                <Pressable
                  style={styles.vpnManage}
                  onPress={() => setVpnOpen(true)}
                >
                  <Text style={styles.link}>Manage</Text>
                </Pressable>
              </View>
              )}
            </Card>

            {stats.disks.length > 0 ? (
              <Card title="Disks">
                {stats.disks.map((d) => (
                  <View key={d.mount} style={styles.diskRow}>
                    <Text style={styles.diskMount} numberOfLines={1}>
                      {d.mount}
                    </Text>
                    <View style={styles.diskMid}>
                      <Meter pct={d.usePct} />
                    </View>
                    <Text style={styles.diskSize}>
                      {fmtKb(d.usedKb)}/{fmtKb(d.sizeKb)}
                    </Text>
                  </View>
                ))}
              </Card>
            ) : null}

            {stats.os === "windows" ? null : (
              <DiskCleanupCard connectionId={connection.id} onCleaned={() => void load()} />
            )}

            <Card
              title="Top processes"
              right={
                <Segment
                  value={sort}
                  options={[
                    { id: "cpu", label: "CPU" },
                    { id: "mem", label: "MEM" },
                  ]}
                  onChange={(id) => setSort(id as "cpu" | "mem")}
                />
              }
            >
              {stats.procs.map((p) => (
                <View key={p.pid} style={styles.procRow}>
                  <Text style={styles.procPid}>{p.pid}</Text>
                  <Text style={styles.procCmd} numberOfLines={1}>
                    {p.command}
                  </Text>
                  <Text style={styles.procCpu}>{p.cpu.toFixed(1)}</Text>
                  <Text style={styles.procMem}>{fmtKb(p.rssKb)}</Text>
                  <Pressable
                    onPress={() => confirmKill(p.pid, p.command)}
                    hitSlop={6}
                    accessibilityLabel={`Kill ${p.command}`}
                    style={styles.killBtn}
                  >
                    <Ionicons name="skull-outline" size={14} color={theme.fgDim} />
                  </Pressable>
                </View>
              ))}
            </Card>

            <Card
              title="Listening ports"
              right={<Text style={styles.rightText}>{stats.ports.length}</Text>}
            >
              {stats.ports.length === 0 ? (
                <Text style={styles.dim}>
                  No listening ports (or insufficient privileges)
                </Text>
              ) : (
                stats.ports.map((p) => (
                  <View
                    key={`${p.proto}-${p.address}-${p.port}-${p.pid}`}
                    style={styles.procRow}
                  >
                    <Text style={styles.portNum}>{p.port}</Text>
                    <Text style={styles.portProto}>{p.proto}</Text>
                    <Text style={styles.procCmd} numberOfLines={1}>
                      {p.process || "—"}
                      {p.pid ? ` (${p.pid})` : ""}
                    </Text>
                    {p.pid ? (
                      <Pressable
                        onPress={() =>
                          confirmKill(p.pid as number, p.process || "process")
                        }
                        hitSlop={6}
                        accessibilityLabel={`Kill process on port ${p.port}`}
                        style={styles.killBtn}
                      >
                        <Ionicons name="skull-outline" size={14} color={theme.fgDim} />
                      </Pressable>
                    ) : (
                      <View style={styles.killBtn} />
                    )}
                  </View>
                ))
              )}
            </Card>
          </>
        )}
      </ScrollView>

      <Sheet visible={pickerOpen} onClose={() => setPickerOpen(false)} detents={[0.5, 0.9]}>
        <View style={styles.sheet}>
          <View style={styles.sheetHead}>
            <Text style={styles.cardTitle}>Change server</Text>
            <Pressable onPress={() => setPickerOpen(false)} hitSlop={10}>
              <Ionicons name="close" size={18} color={theme.fgDim} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.sheetBody}>
            {connections.map((c) => {
              const active = c.id === connection.id;
              return (
                <Pressable
                  key={c.id}
                  onPress={() => {
                    setActiveConnection(c.id);
                    setPickerOpen(false);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[styles.profileRow, active && styles.profileActive]}
                >
                  <Ionicons
                    name={active ? "radio-button-on" : "radio-button-off"}
                    size={16}
                    color={active ? theme.accent : theme.fgDim}
                  />
                  <View style={styles.connText}>
                    <Text style={styles.connName} numberOfLines={1}>
                      {c.name}
                    </Text>
                    <Text style={styles.dim} numberOfLines={1}>
                      {c.username}@{c.host}:{c.port}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </Sheet>

      {stats && connectionId && stats.os !== "windows" ? (
        <VpnSheet
          visible={vpnOpen}
          onClose={() => setVpnOpen(false)}
          connectionId={connectionId}
          vpn={stats.vpn}
          onChanged={() => void load()}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { padding: theme.pad, gap: 12 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6 },
  serverRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 4,
  },
  serverText: { color: theme.fgDim, fontSize: 12, flex: 1 },
  card: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    padding: 12,
    gap: 8,
  },
  cardHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  cardTitle: { color: theme.fg, fontWeight: "600", fontSize: 13 },
  cardRight: { flexShrink: 1 },
  rightText: { color: theme.fgDim, fontSize: 11, fontFamily: theme.mono },
  meterTrack: {
    width: "100%",
    backgroundColor: theme.bgElevated,
    borderRadius: 4,
    overflow: "hidden",
  },
  meterFill: { borderRadius: 4 },
  cores: { flexDirection: "row", flexWrap: "wrap", marginTop: 4 },
  core: { flexDirection: "row", alignItems: "center", gap: 6, width: "50%", paddingVertical: 2 },
  coreMeter: { flex: 1 },
  coreLabel: { color: theme.fgDim, fontFamily: theme.mono, fontSize: 10, width: 22 },
  corePct: {
    color: theme.fgDim,
    fontFamily: theme.mono,
    fontSize: 10,
    width: 32,
    textAlign: "right",
  },
  swap: { marginTop: 8, gap: 4 },
  rowBtns: { flexDirection: "row", gap: 8, flexWrap: "wrap", alignItems: "center" },
  netPill: {
    flex: 1,
    backgroundColor: theme.bgElevated,
    borderRadius: 6,
    paddingVertical: 6,
    alignItems: "center",
  },
  vpnRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    paddingTop: 8,
    marginTop: 4,
  },
  vpnText: { color: theme.fgDim, fontSize: 12, flex: 1 },
  vpnManage: { paddingVertical: 2, paddingHorizontal: 4 },
  link: { color: theme.accent, fontWeight: "600", fontSize: 12 },
  diskRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  diskMount: {
    color: theme.fgDim,
    fontFamily: theme.mono,
    fontSize: 10,
    width: 96,
  },
  diskMid: { flex: 1 },
  diskSize: {
    color: theme.fgDim,
    fontFamily: theme.mono,
    fontSize: 10,
    width: 92,
    textAlign: "right",
  },
  procRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 2 },
  procPid: {
    color: theme.fgDim,
    fontFamily: theme.mono,
    fontSize: 11,
    width: 48,
    textAlign: "right",
  },
  procCmd: { color: theme.fg, flex: 1, fontSize: 11 },
  procCpu: {
    color: theme.ok,
    fontFamily: theme.mono,
    fontSize: 11,
    width: 44,
    textAlign: "right",
  },
  procMem: {
    color: theme.accent,
    fontFamily: theme.mono,
    fontSize: 11,
    width: 56,
    textAlign: "right",
  },
  killBtn: { width: 30, alignItems: "center", paddingVertical: 2 },
  portNum: {
    color: theme.warn,
    fontFamily: theme.mono,
    fontSize: 11,
    width: 52,
  },
  portProto: {
    color: theme.fgDim,
    fontFamily: theme.mono,
    fontSize: 11,
    width: 34,
  },
  segment: { flexDirection: "row", backgroundColor: theme.bgElevated, borderRadius: 6 },
  segBtn: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 },
  segBtnActive: { backgroundColor: theme.primary },
  segText: { color: theme.fgDim, fontSize: 11, fontWeight: "600" },
  segTextActive: { color: theme.onPrimary },
  cleanRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 },
  cleanMid: { flex: 1 },
  cleanLabel: { color: theme.fg, fontSize: 12 },
  cleanSize: {
    color: theme.fgDim,
    fontFamily: theme.mono,
    fontSize: 11,
    textAlign: "right",
    minWidth: 52,
  },
  cleanFoot: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    paddingTop: 8,
    marginTop: 4,
  },
  cleanBtn: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  cleanBtnText: { color: theme.fg, fontSize: 12, fontWeight: "600" },
  results: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border, paddingTop: 8, gap: 4 },
  resultLabel: { flex: 1 },
  sheet: { flex: 1 },
  sheetHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: theme.pad,
    paddingBottom: 8,
  },
  sheetBody: { paddingHorizontal: theme.pad, paddingBottom: 24, gap: 10 },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.border,
  },
  profileActive: { borderColor: theme.accent },
  profileName: { color: theme.fg, fontSize: 12, flex: 1, fontFamily: theme.mono },
  connText: { flex: 1, gap: 2 },
  connName: { color: theme.fg, fontSize: 13, fontWeight: "600" },
  btn: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    minHeight: 40,
    justifyContent: "center",
  },
  btnPrimary: { backgroundColor: theme.primary, borderColor: theme.primary },
  btnText: { color: theme.fg, fontSize: 12, fontWeight: "600" },
  btnTextPrimary: { color: theme.onPrimary },
  authBox: { gap: 8, borderWidth: 1, borderColor: theme.border, borderRadius: 8, padding: 10 },
  input: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: theme.fg,
    fontSize: 13,
    backgroundColor: theme.bg,
  },
  mono: {
    color: theme.fgDim,
    fontFamily: theme.mono,
    fontSize: 10,
    lineHeight: 14,
  },
  dim: { color: theme.fgDim, fontSize: 12 },
  hint: { color: theme.fgDim, fontSize: 12 },
  error: { color: theme.danger, fontSize: 12 },
  errorBox: {
    gap: 6,
    borderWidth: 1,
    borderColor: theme.danger,
    borderRadius: 8,
    padding: 10,
  },
  logBox: {
    gap: 6,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    padding: 10,
  },
  logHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  warnText: { color: theme.warn, fontSize: 11 },
  okText: { color: theme.ok, fontSize: 11 },
  errText: { color: theme.danger },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.7 },
});
