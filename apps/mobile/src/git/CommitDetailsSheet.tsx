import type { GitCommitDetails } from "@infinite/shared";
import { useRef } from "react";
import { Text } from "@/components/Text";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Sheet } from "@/components/Sheet";
import { DiffView } from "@/git/DiffView";
import { theme } from "@/theme";

export interface CommitDetailsSheetProps {
  visible: boolean;
  details: GitCommitDetails | null;
  loading: boolean;
  error: string | null;
  selectedFile: string | null;
  fileDiff: string | null;
  fileDiffLoading: boolean;
  onSelectFile: (path: string) => void;
  onCherryPick: () => void;
  onRevert: () => void;
  onClose: () => void;
}

const STATUS_COLOR: Record<string, string> = {
  added: theme.diffAdd,
  deleted: theme.diffDel,
  renamed: theme.diffHunk,
  modified: theme.warn,
};

const STATUS_LETTER: Record<string, string> = {
  added: "A",
  deleted: "D",
  renamed: "R",
  modified: "M",
};

export function CommitDetailsSheet({
  visible,
  details,
  loading,
  error,
  selectedFile,
  fileDiff,
  fileDiffLoading,
  onSelectFile,
  onCherryPick,
  onRevert,
  onClose,
}: CommitDetailsSheetProps) {
  const scrollRef = useRef<any>(null);

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      detents={[0.7, 0.95]}
      scrollableRef={scrollRef}
    >
      <View style={styles.root}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title}>Commit details</Text>
            {details ? (
              <Text style={styles.hash} numberOfLines={1}>
                {details.hash.slice(0, 8)} · {details.subject}
              </Text>
            ) : null}
          </View>
          <Pressable onPress={onClose} hitSlop={10}>
            <Text style={styles.close}>Close</Text>
          </Pressable>
        </View>

        {loading && !details ? (
          <View style={styles.center}>
            <ActivityIndicator color={theme.accent} />
          </View>
        ) : error || !details ? (
          <View style={styles.center}>
            <Text style={styles.error}>{error ?? "Failed to load commit"}</Text>
          </View>
        ) : (
          <ScrollView
            ref={scrollRef}
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
          >
            <View style={styles.meta}>
              <Text style={styles.subject}>{details.subject}</Text>
              <Text style={styles.metaLine}>
                {details.authorName} · {details.relativeDate}
              </Text>
              {details.body.trim() ? (
                <Text style={styles.body} numberOfLines={4}>
                  {details.body.trim()}
                </Text>
              ) : null}
              <View style={styles.actions}>
                <Pressable onPress={onCherryPick} style={styles.actionBtn}>
                  <Text style={styles.actionText}>Cherry-pick</Text>
                </Pressable>
                <Pressable onPress={onRevert} style={styles.actionBtn}>
                  <Text style={styles.actionText}>Revert</Text>
                </Pressable>
              </View>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.files}
              contentContainerStyle={styles.filesContent}
            >
              {details.files.map((file, index) => {
                const selected = selectedFile === file.path;
                return (
                  <Pressable
                    key={`${index}-${file.path}`}
                    onPress={() => onSelectFile(file.path)}
                    style={[styles.fileChip, selected && styles.fileChipOn]}
                  >
                    <Text
                      style={[
                        styles.fileStatus,
                        { color: STATUS_COLOR[file.status] ?? theme.fgDim },
                      ]}
                    >
                      {STATUS_LETTER[file.status] ?? "M"}
                    </Text>
                    <Text
                      style={styles.filePath}
                      numberOfLines={1}
                    >
                      {file.path}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={styles.diffArea}>
              {fileDiffLoading ? (
                <View style={styles.center}>
                  <ActivityIndicator color={theme.accent} />
                </View>
              ) : (
                <DiffView diff={selectedFile ? (fileDiff ?? "") : details.diff} />
              )}
            </View>
          </ScrollView>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: theme.pad,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border,
  },
  headerText: { flex: 1 },
  title: { color: theme.fg, fontSize: 15, fontWeight: "600" },
  hash: { color: theme.fgDim, fontSize: 11, fontFamily: theme.mono, marginTop: 2 },
  close: { color: theme.accent, fontSize: 13 },
  scroll: { flex: 1 },
  scrollContent: { paddingBottom: 24 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: theme.pad },
  error: { color: theme.danger, fontSize: 13 },
  meta: {
    padding: theme.pad,
    gap: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border,
  },
  subject: { color: theme.fg, fontSize: 14, fontWeight: "600" },
  metaLine: { color: theme.fgDim, fontSize: 11 },
  body: { color: theme.fgDim, fontSize: 12, lineHeight: 18 },
  actions: { flexDirection: "row", gap: 8, marginTop: 4 },
  actionBtn: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  actionText: { color: theme.fg, fontSize: 12 },
  files: { maxHeight: 52, flexGrow: 0 },
  filesContent: { padding: 8, gap: 8 },
  fileChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    maxWidth: 240,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  fileChipOn: { borderColor: theme.accent, backgroundColor: theme.bgElevated },
  fileStatus: { fontWeight: "700", fontSize: 11 },
  filePath: { color: theme.fg, fontFamily: theme.mono, fontSize: 11, flexShrink: 1 },
  diffArea: { paddingTop: 4 },
});
