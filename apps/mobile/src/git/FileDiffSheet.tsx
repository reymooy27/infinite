import { Text } from "@/components/Text";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Sheet } from "@/components/Sheet";
import { DiffView } from "@/git/DiffView";
import { theme } from "@/theme";

export interface FileDiffSheetProps {
  visible: boolean;
  path: string | null;
  diff: string | null;
  loading: boolean;
  onClose: () => void;
}

export function FileDiffSheet({
  visible,
  path,
  diff,
  loading,
  onClose,
}: FileDiffSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} detents={[0.6, 0.9]}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.path} numberOfLines={1}>
            {path ?? "Diff"}
          </Text>
          <Pressable onPress={onClose} hitSlop={10}>
            <Text style={styles.close}>Close</Text>
          </Pressable>
        </View>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.body}>
          {loading ? (
            <ActivityIndicator color={theme.fgDim} style={styles.spinner} />
          ) : (
            <DiffView diff={diff ?? ""} />
          )}
        </ScrollView>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: theme.pad,
    paddingBottom: 10,
  },
  path: { color: theme.fg, fontSize: 12, fontFamily: theme.mono, flex: 1 },
  close: { color: theme.accent, fontSize: 13 },
  scroll: { flex: 1 },
  body: { paddingBottom: 24 },
  spinner: { paddingVertical: 24 },
});
