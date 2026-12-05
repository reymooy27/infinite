import type { GitBranchEntry } from "@infinite/shared";
import { useMemo, useRef, useState } from "react";
import { Text, TextInput } from "@/components/Text";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { Sheet } from "@/components/Sheet";
import { formatBranchDate } from "@/git/tree";
import { theme } from "@/theme";

export interface BranchPickerModalProps {
  visible: boolean;
  branches: GitBranchEntry[];
  current: string | null;
  onClose: () => void;
  onCheckout: (branch: string) => void;
  onMerge: (branch: string) => void;
  onCreate: (branch: string) => void;
}

export function BranchPickerModal({
  visible,
  branches,
  current,
  onClose,
  onCheckout,
  onMerge,
  onCreate,
}: BranchPickerModalProps) {
  const listRef = useRef<any>(null);
  const [search, setSearch] = useState("");
  const [newBranch, setNewBranch] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q
      ? branches.filter((b) => b.name.toLowerCase().includes(q))
      : branches;
  }, [branches, search]);

  const close = () => {
    setSearch("");
    setNewBranch("");
    onClose();
  };

  return (
    <Sheet
      visible={visible}
      onClose={close}
      detents={[0.7, 0.9]}
      scrollableRef={listRef}
    >
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title}>Branches</Text>
          <Pressable onPress={close} hitSlop={10}>
            <Text style={styles.close}>Close</Text>
          </Pressable>
        </View>

        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search branches"
          placeholderTextColor={theme.fgDim}
          autoCapitalize="none"
          style={styles.input}
        />

        <FlatList
          ref={listRef}
          data={filtered}
          keyExtractor={(b) => b.name}
          keyboardShouldPersistTaps="handled"
          style={styles.list}
          ListEmptyComponent={<Text style={styles.dim}>No matching branch</Text>}
          renderItem={({ item }) => {
            const isCurrent = item.name === current;
            return (
              <Pressable
                onPress={() => {
                  close();
                  onCheckout(item.name);
                }}
                style={({ pressed }) => [
                  styles.row,
                  isCurrent && styles.rowCurrent,
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[styles.name, isCurrent && styles.nameCurrent]}
                  numberOfLines={1}
                >
                  {item.name}
                </Text>
                <View style={styles.rowMeta}>
                  {item.committedAt != null ? (
                    <Text style={styles.date}>
                      {formatBranchDate(item.committedAt)}
                    </Text>
                  ) : null}
                  {isCurrent ? (
                    <Text style={styles.current}>current</Text>
                  ) : (
                    <Pressable
                      onPress={() => {
                        close();
                        onMerge(item.name);
                      }}
                      hitSlop={8}
                      style={styles.mergeBtn}
                    >
                      <Text style={styles.merge}>merge</Text>
                    </Pressable>
                  )}
                </View>
              </Pressable>
            );
          }}
        />

        <View style={styles.createRow}>
          <TextInput
            value={newBranch}
            onChangeText={setNewBranch}
            placeholder="new-branch-name"
            placeholderTextColor={theme.fgDim}
            autoCapitalize="none"
            style={[styles.input, styles.createInput]}
          />
          <Pressable
            onPress={() => {
              const name = newBranch.trim();
              if (!name) return;
              close();
              onCreate(name);
            }}
            disabled={!newBranch.trim()}
            style={({ pressed }) => [
              styles.createBtn,
              !newBranch.trim() && styles.disabled,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.createText}>Create</Text>
          </Pressable>
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: theme.pad, paddingBottom: 24 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  title: { color: theme.fg, fontSize: 16, fontWeight: "600" },
  close: { color: theme.accent, fontSize: 13 },
  input: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    padding: 10,
    color: theme.fg,
    backgroundColor: theme.bg,
    minHeight: 42,
  },
  list: { flex: 1, marginTop: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    minHeight: 46,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  rowCurrent: { backgroundColor: theme.bgElevated },
  rowMeta: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: { color: theme.fg, flex: 1, fontSize: 14 },
  nameCurrent: { color: theme.accent, fontWeight: "600" },
  date: { color: theme.fgDim, fontSize: 11 },
  current: { color: theme.accent, fontSize: 10, textTransform: "uppercase" },
  mergeBtn: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  merge: { color: theme.diffHunk, fontSize: 11 },
  createRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  createInput: { flex: 1 },
  createBtn: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 16,
    justifyContent: "center",
    minHeight: 42,
  },
  createText: { color: theme.fg, fontWeight: "600" },
  dim: { color: theme.fgDim, padding: theme.pad },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.7 },
});
