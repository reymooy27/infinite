import { Ionicons } from "@expo/vector-icons";
import { Text } from "@/components/Text";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import type { FileRow } from "@/code/tree";
import { theme } from "@/theme";

interface FileTreeProps {
  rows: FileRow[];
  onPress: (row: FileRow) => void;
  onLongPress?: (row: FileRow) => void;
  refreshing?: boolean;
  onRefresh?: () => void;
  emptyText?: string;
}

export function FileTree({
  rows,
  onPress,
  onLongPress,
  refreshing = false,
  onRefresh,
  emptyText = "Empty",
}: FileTreeProps) {
  return (
    <FlatList
      data={rows}
      keyExtractor={(row) => row.id}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.fgDim}
          />
        ) : undefined
      }
      ListEmptyComponent={
        refreshing ? undefined : <Text style={styles.empty}>{emptyText}</Text>
      }
      renderItem={({ item }) => (
        <Pressable
          onPress={() => onPress(item)}
          onLongPress={onLongPress ? () => onLongPress(item) : undefined}
          style={({ pressed }) => [
            styles.row,
            { paddingLeft: item.depth * 14 + theme.pad },
            pressed && styles.pressed,
          ]}
        >
          {item.kind === "dir" ? (
            <Ionicons
              name={item.expanded ? "chevron-down" : "chevron-forward"}
              size={13}
              color={theme.fgDim}
              style={styles.chevron}
            />
          ) : (
            <View style={styles.chevron} />
          )}
          <Ionicons
            name={
              item.kind === "dir"
                ? item.expanded
                  ? "folder-open-outline"
                  : "folder-outline"
                : "document-outline"
            }
            size={15}
            color={item.ignored ? theme.fgDim : theme.accent}
          />
          <Text
            style={[styles.name, item.ignored && styles.dim]}
            numberOfLines={1}
          >
            {item.name}
          </Text>
          {item.kind === "dir" && item.loading ? (
            <Text style={styles.loading}>…</Text>
          ) : null}
        </Pressable>
      )}
      contentContainerStyle={styles.content}
    />
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 24 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 40,
    paddingRight: theme.pad,
  },
  chevron: { width: 13, alignItems: "center" },
  name: { color: theme.fg, fontSize: 13, flex: 1, fontFamily: theme.mono },
  dim: { color: theme.fgDim },
  loading: { color: theme.fgDim, fontSize: 12 },
  empty: { color: theme.fgDim, fontSize: 12, padding: theme.pad },
  pressed: { backgroundColor: theme.bgElevated },
});
