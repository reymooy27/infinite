import { Ionicons } from "@expo/vector-icons";
import { useEffect, useMemo, useState } from "react";
import { Text, TextInput } from "@/components/Text";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Screen } from "@/components/Screen";
import { Sheet } from "@/components/Sheet";
import { DirectoryPickerSheet } from "@/components/DirectoryPickerSheet";
import { useAppStore } from "@/stores/useAppStore";
import { useTransfer, type PickedFile, type TransferProgress } from "@/files/useTransfer";
import { theme } from "@/theme";

type Mode = "upload" | "download";

function formatBytes(bytes: number): string {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const size = bytes / Math.pow(1024, i);
  return `${size.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export default function FilesScreen() {
  const connections = useAppStore((s) => s.connections);
  const activeConnectionId = useAppStore((s) => s.activeConnectionId);
  const setActiveConnection = useAppStore((s) => s.setActiveConnection);
  const fetchConnections = useAppStore((s) => s.fetchConnections);

  const connection = useMemo(
    () =>
      connections.find((c) => c.id === activeConnectionId) ??
      connections[0] ??
      null,
    [connections, activeConnectionId],
  );
  const connectionId = connection?.id ?? null;

  const transfer = useTransfer(connectionId);
  const insets = useSafeAreaInsets();

  const [mode, setMode] = useState<Mode>("upload");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [destPickerOpen, setDestPickerOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [selected, setSelected] = useState<PickedFile[]>([]);
  const [destPath, setDestPath] = useState("./");
  const [pathInput, setPathInput] = useState(".");
  const [queue, setQueue] = useState<string[]>([]);

  useEffect(() => {
    void fetchConnections();
  }, [fetchConnections]);

  useEffect(() => {
    setSelected([]);
    setQueue([]);
    transfer.reset();
    if (connectionId != null) transfer.listDirectory(".");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectionId]);

  useEffect(() => {
    setPathInput(transfer.currentPath);
  }, [transfer.currentPath]);

  const busy =
    transfer.status === "connecting" || transfer.status === "working";

  const onPick = async () => {
    const files = await transfer.pickFiles();
    if (files.length > 0) {
      setSelected((prev) => [...prev, ...files]);
      setMode("upload");
    }
  };

  const addToQueue = (path: string) => {
    setQueue((prev) => (prev.includes(path) ? prev : [...prev, path]));
  };
  const removeFromQueue = (path: string) =>
    setQueue((prev) => prev.filter((p) => p !== path));

  const onConfirmDownload = () => {
    if (queue.length === 0) return;
    Alert.alert(
      "Start download",
      `${queue.length} item${queue.length > 1 ? "s" : ""} → chosen folder.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Download", onPress: () => void transfer.startDownload(queue) },
      ],
    );
  };

  if (!connection) {
    return (
      <Screen title="Files" back subtitle="No SSH connection">
        <View style={styles.empty}>
          <Ionicons name="cloud-offline-outline" size={40} color={theme.fgDim} />
          <Text style={styles.emptyText}>
            Add an SSH connection from the Connections screen first.
          </Text>
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      title="Files"
      back
      subtitle={connection.name}
      right={
        <Pressable
          onPress={() => setPickerOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Choose connection"
          style={({ pressed }) => [styles.connPick, pressed && styles.pressed]}
        >
          <Text style={styles.connPickText} numberOfLines={1}>
            {connection.name}
          </Text>
          <Ionicons name="chevron-down" size={14} color={theme.fgDim} />
        </Pressable>
      }
    >
      <View style={styles.segment}>
        {(["upload", "download"] as Mode[]).map((m) => {
          const active = mode === m;
          return (
            <Pressable
              key={m}
              onPress={() => setMode(m)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              style={[styles.segItem, active && styles.segItemActive]}
            >
              <Ionicons
                name={m === "upload" ? "cloud-upload-outline" : "cloud-download-outline"}
                size={15}
                color={active ? theme.fg : theme.fgDim}
              />
              <Text style={[styles.segText, active && styles.segTextActive]}>
                {m === "upload" ? "Upload" : "Download"}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        {mode === "upload" ? (
          <>
            <Pressable
              onPress={() => void onPick()}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Select files"
              style={({ pressed }) => [styles.selectBtn, pressed && styles.pressed]}
            >
              <Ionicons name="add" size={18} color={theme.accent} />
              <Text style={styles.selectText}>Select files</Text>
            </Pressable>

            <View style={styles.card}>
              {selected.length === 0 ? (
                <Text style={styles.dim}>No files selected.</Text>
              ) : (
                <>
                  <Text style={styles.cardTitle}>
                    {selected.length} item{selected.length > 1 ? "s" : ""} ·{" "}
                    {formatBytes(selected.reduce((s, f) => s + f.size, 0))}
                  </Text>
                  {selected.slice(0, 6).map((f) => (
                    <Text key={f.uri} style={styles.dim} numberOfLines={1}>
                      {f.name}
                    </Text>
                  ))}
                  {selected.length > 6 ? (
                    <Text style={styles.dim}>+{selected.length - 6} more</Text>
                  ) : null}
                  <Pressable
                    onPress={() => setSelected([])}
                    hitSlop={8}
                    accessibilityLabel="Clear selected files"
                    style={styles.clearBtn}
                  >
                    <Text style={styles.clearText}>Clear</Text>
                  </Pressable>
                </>
              )}
            </View>

            <Text style={styles.label}>Destination directory</Text>
            <View style={styles.destRow}>
              <TextInput
                style={[styles.input, styles.destInput]}
                value={destPath}
                onChangeText={setDestPath}
                placeholder="./"
                placeholderTextColor={theme.fgDim}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Pressable
                onPress={() => setDestPickerOpen(true)}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel="Browse destination folder"
                style={({ pressed }) => [
                  styles.browseBtn,
                  busy && styles.disabled,
                  pressed && styles.pressed,
                ]}
              >
                <Ionicons name="folder-outline" size={16} color={theme.accent} />
                <Text style={styles.browseText}>Browse</Text>
              </Pressable>
            </View>
          </>
        ) : (
          <>
            <View style={styles.pathBar}>
              <Pressable
                onPress={() =>
                  transfer.parentPath && transfer.listDirectory(transfer.parentPath)
                }
                disabled={!transfer.parentPath || transfer.browsing}
                accessibilityRole="button"
                accessibilityLabel="Go up"
                style={[styles.iconBtn, (!transfer.parentPath || transfer.browsing) && styles.disabled]}
              >
                <Ionicons name="chevron-back" size={16} color={theme.fg} />
              </Pressable>
              <TextInput
                style={[styles.input, styles.pathInput]}
                value={pathInput}
                onChangeText={setPathInput}
                onSubmitEditing={() => transfer.listDirectory(pathInput)}
                placeholder="."
                placeholderTextColor={theme.fgDim}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Pressable
                onPress={() => transfer.listDirectory(pathInput)}
                accessibilityRole="button"
                accessibilityLabel="Go to path"
                style={styles.goBtn}
              >
                <Text style={styles.goText}>Go</Text>
              </Pressable>
              <Pressable
                onPress={() => transfer.listDirectory(transfer.currentPath)}
                accessibilityRole="button"
                accessibilityLabel="Refresh"
                style={styles.iconBtn}
              >
                <Ionicons name="refresh" size={16} color={theme.fg} />
              </Pressable>
            </View>

            <View style={styles.list}>
              {transfer.browsing ? (
                <ActivityIndicator color={theme.fgDim} style={styles.listCenter} />
              ) : transfer.browseError ? (
                <Text style={styles.error}>{transfer.browseError}</Text>
              ) : transfer.entries.length === 0 ? (
                <Text style={[styles.dim, styles.listCenter]}>Empty directory</Text>
              ) : (
                transfer.entries.map((entry) => {
                  const queued = queue.includes(entry.path);
                  return (
                    <View key={entry.path} style={styles.row}>
                      <Pressable
                        onPress={() =>
                          entry.isDirectory
                            ? transfer.listDirectory(entry.path)
                            : addToQueue(entry.path)
                        }
                        accessibilityRole="button"
                        accessibilityLabel={entry.name}
                        style={styles.rowMain}
                      >
                        <Ionicons
                          name={entry.isDirectory ? "folder-outline" : "document-outline"}
                          size={16}
                          color={entry.isDirectory ? theme.warn : theme.fgDim}
                        />
                        <Text style={styles.rowName} numberOfLines={1}>
                          {entry.name}
                        </Text>
                      </Pressable>
                      <Text style={styles.rowMeta}>
                        {entry.isDirectory ? "Folder" : formatBytes(entry.size)}
                      </Text>
                      <Pressable
                        onPress={() => addToQueue(entry.path)}
                        disabled={queued}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityLabel={`Add ${entry.name} to queue`}
                        style={[styles.addBtn, queued && styles.disabled]}
                      >
                        <Ionicons
                          name={queued ? "checkmark" : "add"}
                          size={15}
                          color={queued ? theme.ok : theme.accent}
                        />
                      </Pressable>
                    </View>
                  );
                })
              )}
            </View>

            <Text style={styles.dim}>
              Saving to: {transfer.downloadDirectory ?? "choose a folder on first download"}
            </Text>
          </>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        {mode === "download" ? (
          <Pressable
            onPress={() => setQueueOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={`Download queue, ${queue.length} items`}
            style={({ pressed }) => [styles.queueBtn, pressed && styles.pressed]}
          >
            <Ionicons name="list-outline" size={16} color={theme.accent} />
            <Text style={styles.queueBtnText}>Queue ({queue.length})</Text>
            <Ionicons name="chevron-up" size={16} color={theme.fgDim} />
          </Pressable>
        ) : null}

        {busy || transfer.progress ? (
          <Progress progress={transfer.progress} />
        ) : null}

        {transfer.status === "error" && transfer.error ? (
          <Text style={styles.error}>{transfer.error}</Text>
        ) : null}

        {transfer.status === "done" ? (
          <View style={styles.doneBox}>
            <Ionicons name="checkmark-circle" size={16} color={theme.ok} />
            <Text style={styles.doneText}>
              {mode === "upload" ? "Upload complete" : "Download complete"}
            </Text>
          </View>
        ) : null}

        {mode === "upload" ? (
          <ActionButton
            label="Start upload"
            color={theme.primary}
            disabled={busy || selected.length === 0}
            onPress={() => transfer.startUpload(selected, destPath)}
          />
        ) : (
          <ActionButton
            label="Start download"
            color={theme.ok}
            disabled={busy || queue.length === 0}
            onPress={onConfirmDownload}
          />
        )}
      </View>

      <DirectoryPickerSheet
        visible={destPickerOpen}
        onClose={() => setDestPickerOpen(false)}
        initialPath={destPath.trim() || "."}
        connectionId={connectionId}
        onPick={(path) => {
          setDestPath(path);
          setDestPickerOpen(false);
        }}
      />

      <Sheet visible={pickerOpen} onClose={() => setPickerOpen(false)} detents={[0.5, 0.9]}>
        <View style={styles.sheetPad}>
          <Text style={styles.cardTitle}>Connection</Text>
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
                style={[styles.sheetRow, active && styles.sheetRowActive]}
              >
                <Text style={[styles.sheetRowText, active && styles.sheetRowTextActive]}>
                  {c.name}
                </Text>
                <Text style={styles.dim}>
                  {c.username}@{c.host}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Sheet>

      <Sheet visible={queueOpen} onClose={() => setQueueOpen(false)} detents={[0.5, 0.9]}>
        <View style={styles.sheetPad}>
          <View style={styles.cardHead}>
            <Text style={styles.cardTitle}>
              Download queue ({queue.length})
            </Text>
            {queue.length > 0 ? (
              <Pressable
                onPress={() => setQueue([])}
                hitSlop={8}
                accessibilityLabel="Clear queue"
                style={styles.clearBtn}
              >
                <Text style={styles.clearText}>Clear</Text>
              </Pressable>
            ) : null}
          </View>
          {queue.length === 0 ? (
            <Text style={styles.dim}>
              No items queued. Select files or folders from the browser.
            </Text>
          ) : (
            <ScrollView
              style={styles.queueList}
              contentContainerStyle={styles.queueListContent}
              nestedScrollEnabled
            >
              {queue.map((p) => (
                <View key={p} style={styles.row}>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {p}
                  </Text>
                  <Pressable
                    onPress={() => removeFromQueue(p)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${p}`}
                    style={styles.addBtn}
                  >
                    <Ionicons name="close" size={15} color={theme.fgDim} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      </Sheet>
    </Screen>
  );
}

function ActionButton({
  label,
  color,
  disabled,
  onPress,
}: {
  label: string;
  color: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.action,
        { backgroundColor: color },
        disabled && styles.disabled,
        pressed && !disabled && styles.pressed,
      ]}
    >
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

function Progress({ progress }: { progress: TransferProgress | null }) {
  const pct =
    progress && progress.total > 0
      ? Math.round((progress.done / progress.total) * 100)
      : 0;
  const indet = !progress || progress.indeterminate || progress.total === 0;
  return (
    <View style={styles.progress}>
      {progress ? (
        <>
          <Text style={styles.dim} numberOfLines={1}>
            {progress.count > 1 ? `${progress.index}/${progress.count} ` : ""}
            {progress.label}
          </Text>
          <View style={styles.track}>
            <View
              style={[
                styles.fill,
                { width: indet ? "100%" : `${pct}%`, opacity: indet ? 0.6 : 1 },
              ]}
            />
          </View>
          <Text style={styles.dim}>
            {indet
              ? formatBytes(progress.done)
              : `${formatBytes(progress.done)} / ${formatBytes(progress.total)}`}
          </Text>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    backgroundColor: theme.bgAlt,
    paddingHorizontal: theme.pad,
    paddingTop: 10,
    gap: 8,
  },
  queueBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.bg,
  },
  queueBtnText: { color: theme.fg, fontWeight: "600", flex: 1 },
  queueList: { flexGrow: 0 },
  queueListContent: { gap: 2 },
  body: { padding: theme.pad, gap: 12, paddingBottom: 40 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 24 },
  emptyText: { color: theme.fgDim, textAlign: "center" },
  connPick: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    minHeight: 36,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.bgAlt,
    maxWidth: 160,
  },
  connPickText: { color: theme.fg, fontSize: 12, flexShrink: 1 },
  segment: {
    flexDirection: "row",
    gap: 4,
    padding: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border,
    backgroundColor: theme.bgAlt,
  },
  segItem: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 40,
    borderRadius: theme.radius,
  },
  segItemActive: { backgroundColor: theme.bgElevated },
  segText: { color: theme.fgDim, fontSize: 13 },
  segTextActive: { color: theme.fg, fontWeight: "600" },
  selectBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 48,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: theme.border,
    backgroundColor: theme.bgAlt,
  },
  selectText: { color: theme.accent, fontWeight: "600" },
  card: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    backgroundColor: theme.bgAlt,
    padding: 12,
    gap: 6,
  },
  cardHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  cardTitle: { color: theme.fg, fontWeight: "600" },
  dim: { color: theme.fgDim, fontSize: 12 },
  label: { color: theme.fgDim, fontSize: 12, marginTop: 4 },
  destRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  destInput: { flex: 1 },
  browseBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    minHeight: 46,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.bgAlt,
  },
  browseText: { color: theme.accent, fontSize: 12, fontWeight: "600" },
  input: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    padding: 12,
    color: theme.fg,
    backgroundColor: theme.bgAlt,
    minHeight: 46,
  },
  pathInput: { flex: 1, minHeight: 44 },
  pathBar: { flexDirection: "row", alignItems: "center", gap: 6 },
  iconBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.bgAlt,
  },
  goBtn: {
    paddingHorizontal: 14,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.bgAlt,
  },
  goText: { color: theme.fg, fontWeight: "600" },
  list: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    backgroundColor: theme.bgAlt,
    padding: 4,
    minHeight: 80,
  },
  listCenter: { textAlign: "center", paddingVertical: 20 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 8,
  },
  rowMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 },
  rowName: { color: theme.fg, fontSize: 13, flexShrink: 1 },
  rowMeta: { color: theme.fgDim, fontSize: 11 },
  addBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  clearBtn: { paddingHorizontal: 6, paddingVertical: 4 },
  clearText: { color: theme.fgDim, fontSize: 12 },
  action: {
    minHeight: 48,
    borderRadius: theme.radius,
    alignItems: "center",
    justifyContent: "center",
  },
  actionText: { color: theme.onPrimary, fontWeight: "700" },
  progress: { gap: 6 },
  track: {
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.bgElevated,
    overflow: "hidden",
  },
  fill: { height: 6, borderRadius: 3, backgroundColor: theme.accent },
  error: { color: theme.danger, fontSize: 12 },
  doneBox: { flexDirection: "row", alignItems: "center", gap: 6 },
  doneText: { color: theme.ok, fontSize: 12 },
  sheetPad: { padding: theme.pad, gap: 8 },
  sheetRow: {
    padding: 12,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.bg,
    gap: 2,
  },
  sheetRowActive: { borderColor: theme.accent },
  sheetRowText: { color: theme.fg, fontWeight: "600" },
  sheetRowTextActive: { color: theme.accent },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.8 },
});
