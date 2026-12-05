import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Text } from "@/components/Text";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Sheet } from "@/components/Sheet";
import { DiffView } from "@/git/DiffView";
import { theme } from "@/theme";
import type { SessionFileDiff } from "./opencode";

interface SessionDiffSheetProps {
  visible: boolean;
  onClose: () => void;
  diffs: SessionFileDiff[];
}

function shortPath(file: string): string {
  const parts = file.split("/");
  return parts.length > 2 ? `…/${parts.slice(-2).join("/")}` : file;
}

export function SessionDiffSheet({ visible, onClose, diffs }: SessionDiffSheetProps) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Sheet visible={visible} onClose={onClose} detents={[0.7, 0.95]}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Ionicons name="git-compare" size={16} color={theme.accent} />
          <Text style={styles.title}>Changes</Text>
          <Text style={styles.count}>{diffs.length} file(s)</Text>
          <Pressable onPress={onClose} hitSlop={10} style={styles.close}>
            <Ionicons name="close" size={18} color={theme.fgDim} />
          </Pressable>
        </View>
        <ScrollView style={styles.list} contentContainerStyle={styles.listBody}>
          {diffs.length === 0 ? (
            <Text style={styles.empty}>No file changes in this session yet.</Text>
          ) : (
            diffs.map((d) => {
              const expanded = open === d.file;
              return (
                <View key={d.file} style={styles.file}>
                  <Pressable
                    style={styles.fileHead}
                    onPress={() => setOpen(expanded ? null : d.file)}
                  >
                    <Ionicons
                      name={expanded ? "chevron-down" : "chevron-forward"}
                      size={13}
                      color={theme.fgDim}
                    />
                    <Text style={styles.filePath} numberOfLines={1}>
                      {shortPath(d.file)}
                    </Text>
                    <Text style={styles.add}>+{d.additions}</Text>
                    <Text style={styles.del}>-{d.deletions}</Text>
                  </Pressable>
                  {expanded
                    ? d.edits.map((e, i) => (
                        <View key={`${e.messageID}_${i}`} style={styles.patch}>
                          <DiffView diff={e.patch} />
                        </View>
                      ))
                    : null}
                </View>
              );
            })
          )}
        </ScrollView>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: theme.pad },
  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingBottom: 10 },
  title: { color: theme.fg, fontSize: 16, fontWeight: "700" },
  count: { color: theme.fgDim, fontSize: 12 },
  close: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: "auto",
  },
  list: { flex: 1 },
  listBody: { paddingBottom: 24, gap: 6 },
  empty: { color: theme.fgDim, fontSize: 13, paddingVertical: 24, textAlign: "center" },
  file: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    borderRadius: theme.radius,
    overflow: "hidden",
  },
  fileHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  filePath: { color: theme.fg, fontFamily: theme.mono, fontSize: 12, flex: 1 },
  add: { color: theme.diffAdd, fontFamily: theme.mono, fontSize: 11 },
  del: { color: theme.diffDel, fontFamily: theme.mono, fontSize: 11 },
  patch: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
});