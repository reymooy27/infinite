import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import type { GitChange } from "@infinite/shared";
import {
  type FlatRow,
  getStatusText,
  hasDiscardable,
  hasPendingStage,
  hasStagedOnly,
} from "@/git/tree";
import { theme } from "@/theme";

function statusColor(change: GitChange): string {
  if (change.conflicted) return theme.danger;
  if (change.untracked) return theme.ok;
  if (change.indexStatus === "R" || change.workTreeStatus === "R") return "#38bdf8";
  if (change.indexStatus === "D" || change.workTreeStatus === "D") return "#fb7185";
  if (change.staged && change.unstaged) return "#fcd34d";
  if (change.staged) return "#38bdf8";
  if (change.workTreeStatus === "M") return "#facc15";
  return theme.fgDim;
}

export interface GitChangeTreeProps {
  rows: FlatRow[];
  selectedRowId: string | null;
  busyPaths: Set<string>;
  onSelectFile: (row: Extract<FlatRow, { kind: "file" }>) => void;
  onToggleFolder: (row: Extract<FlatRow, { kind: "folder" }>) => void;
  onToggleStage: (row: FlatRow) => void;
  onDiscard: (row: FlatRow) => void;
  onResolve: (row: FlatRow, side: "ours" | "theirs") => void;
}

export function GitChangeTree({
  rows,
  selectedRowId,
  busyPaths,
  onSelectFile,
  onToggleFolder,
  onToggleStage,
  onDiscard,
  onResolve,
}: GitChangeTreeProps) {
  return (
    <View>
      {rows.map((row) => {
        const selected = row.id === selectedRowId;
        const changes = row.kind === "file" ? [row.change] : row.files;
        const canStage = hasPendingStage(changes);
        const canUnstage = hasStagedOnly(changes);
        const canDiscard = hasDiscardable(changes);
        const conflictPaths = changes.filter((c) => c.conflicted).length > 0;
        const busy =
          row.kind === "file"
            ? busyPaths.has(row.change.path)
            : row.folderPaths.some((p) => busyPaths.has(p));

        return (
          <Pressable
            key={row.id}
            onPress={() =>
              row.kind === "file" ? onSelectFile(row) : onToggleFolder(row)
            }
            style={({ pressed }) => [
              styles.row,
              { paddingLeft: row.depth * 14 + 8 },
              selected && styles.rowSelected,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.icon}>
              {row.kind === "folder" ? (row.collapsed ? "▸" : "▾") : " "}
            </Text>
            {row.kind === "folder" ? (
              <Text style={styles.folderIcon}>{row.collapsed ? "📁" : "📂"}</Text>
            ) : null}

            <Text
              style={styles.name}
              numberOfLines={1}
            >
              {row.name}
            </Text>

            {busy ? (
              <ActivityIndicator size="small" color={theme.fgDim} />
            ) : row.kind === "file" ? (
              <Text style={[styles.status, { color: statusColor(row.change) }]}>
                {getStatusText(row.change)}
              </Text>
            ) : null}

            {selected ? (
              <View style={styles.actions}>
                {conflictPaths ? (
                  <>
                    <Action label="ours" color="#38bdf8" onPress={() => onResolve(row, "ours")} />
                    <Action
                      label="theirs"
                      color="#34d399"
                      onPress={() => onResolve(row, "theirs")}
                    />
                  </>
                ) : null}
                {canStage ? (
                  <Action label="＋" color="#38bdf8" onPress={() => onToggleStage(row)} />
                ) : null}
                {canUnstage ? (
                  <Action label="－" color="#fcd34d" onPress={() => onToggleStage(row)} />
                ) : null}
                {canDiscard ? (
                  <Action label="↺" color={theme.danger} onPress={() => onDiscard(row)} />
                ) : null}
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

function Action({
  label,
  color,
  onPress,
}: {
  label: string;
  color: string;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={styles.actionBtn}>
      <Text style={[styles.actionText, { color }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 34,
    paddingRight: 8,
  },
  rowSelected: { backgroundColor: theme.bgElevated },
  icon: { color: theme.fgDim, fontSize: 11, width: 10 },
  folderIcon: { fontSize: 12 },
  name: { color: theme.fg, fontSize: 12, flex: 1 },
  status: { fontSize: 12, fontWeight: "700", width: 16, textAlign: "center" },
  actions: { flexDirection: "row", alignItems: "center", gap: 4, marginLeft: 4 },
  actionBtn: {
    minWidth: 26,
    minHeight: 26,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 6,
    paddingHorizontal: 6,
  },
  actionText: { fontSize: 12, fontWeight: "600" },
  pressed: { opacity: 0.6 },
});
