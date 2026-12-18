import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { Text, TextInput } from "@/components/Text";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Sheet } from "@/components/Sheet";
import { useTransfer } from "@/files/useTransfer";
import { theme } from "@/theme";

export function DirectoryPickerSheet({
  visible,
  onClose,
  initialPath,
  connectionId,
  onPick,
}: {
  visible: boolean;
  onClose: () => void;
  initialPath: string;
  connectionId: number | null;
  onPick: (path: string, connectionId: number | null) => void;
}) {
  const transfer = useTransfer(connectionId);
  const [pathInput, setPathInput] = useState(initialPath);

  useEffect(() => {
    if (visible && connectionId != null) {
      const start = initialPath.trim() || ".";
      setPathInput(start);
      transfer.listDirectory(start);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, connectionId]);

  useEffect(() => {
    setPathInput(transfer.currentPath);
  }, [transfer.currentPath]);

  const dirs = transfer.entries.filter((e) => e.isDirectory);

  return (
    <Sheet visible={visible} onClose={onClose} detents={[0.7, 0.95]}>
      <View style={styles.sheet}>
        <View style={styles.sheetHead}>
          <Text style={styles.cardTitle}>Select server folder</Text>
          <Pressable
            onPress={onClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={18} color={theme.fgDim} />
          </Pressable>
        </View>

        {connectionId == null ? (
          <Text style={[styles.dim, styles.sheetPad]}>
            Add an SSH connection first to browse the server.
          </Text>
        ) : (
          <>
            <View style={[styles.pathBar, styles.sheetPad]}>
              <Pressable
                onPress={() =>
                  transfer.parentPath && transfer.listDirectory(transfer.parentPath)
                }
                disabled={!transfer.parentPath || transfer.browsing}
                accessibilityRole="button"
                accessibilityLabel="Go up"
                style={[
                  styles.iconBtn,
                  (!transfer.parentPath || transfer.browsing) && styles.disabled,
                ]}
              >
                <Ionicons name="chevron-back" size={16} color={theme.fg} />
              </Pressable>
              <TextInput
                style={styles.pathInput}
                value={pathInput}
                onChangeText={setPathInput}
                onSubmitEditing={() => transfer.listDirectory(pathInput)}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="."
                placeholderTextColor={theme.fgDim}
              />
              <Pressable
                onPress={() => transfer.listDirectory(pathInput)}
                accessibilityRole="button"
                accessibilityLabel="Go to path"
                style={styles.goBtn}
              >
                <Text style={styles.goText}>Go</Text>
              </Pressable>
            </View>

            <Text style={[styles.pathLabel, styles.sheetPad]} numberOfLines={1}>
              {transfer.currentPath}
            </Text>

            <ScrollView
              style={styles.browseList}
              contentContainerStyle={styles.browseListContent}
              keyboardShouldPersistTaps="handled"
            >
              {transfer.browsing ? (
                <ActivityIndicator color={theme.fgDim} style={styles.listCenter} />
              ) : transfer.browseError ? (
                <Text style={[styles.error, styles.sheetPad]}>
                  {transfer.browseError}
                </Text>
              ) : dirs.length === 0 ? (
                <Text style={[styles.dim, styles.listCenter]}>
                  No subfolders here
                </Text>
              ) : (
                dirs.map((e) => (
                  <Pressable
                    key={e.path}
                    onPress={() => transfer.listDirectory(e.path)}
                    accessibilityRole="button"
                    accessibilityLabel={e.name}
                    style={({ pressed }) => [
                      styles.browseRow,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons name="folder-outline" size={16} color={theme.warn} />
                    <Text style={styles.browseName} numberOfLines={1}>
                      {e.name}
                    </Text>
                  </Pressable>
                ))
              )}
            </ScrollView>

            <View style={[styles.sheetFooter, styles.sheetPad]}>
              <Pressable
                onPress={() => onPick(transfer.currentPath, connectionId)}
                accessibilityRole="button"
                accessibilityLabel="Use this folder"
                style={({ pressed }) => [styles.save, pressed && styles.pressed]}
              >
                <Text style={styles.saveText}>Use this folder</Text>
              </Pressable>
            </View>
          </>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1 },
  sheetHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: theme.pad,
    paddingBottom: 8,
  },
  sheetPad: { paddingHorizontal: theme.pad },
  cardTitle: { color: theme.fg, fontWeight: "600", fontSize: 14 },
  pathBar: { flexDirection: "row", alignItems: "center", gap: 6 },
  pathInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    color: theme.fg,
    backgroundColor: theme.bg,
    fontFamily: theme.mono,
    fontSize: 12,
  },
  iconBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
  },
  goBtn: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    minHeight: 40,
    justifyContent: "center",
  },
  goText: { color: theme.fg, fontWeight: "600", fontSize: 12 },
  pathLabel: {
    color: theme.fgDim,
    fontFamily: theme.mono,
    fontSize: 11,
    paddingVertical: 6,
  },
  browseList: { flex: 1 },
  browseListContent: { gap: 2, paddingBottom: 8 },
  browseRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: theme.pad,
    minHeight: 44,
  },
  browseName: { color: theme.fg, flex: 1, fontSize: 13 },
  listCenter: { marginTop: 24, alignSelf: "center" },
  sheetFooter: { paddingTop: 8, paddingBottom: 24 },
  save: {
    backgroundColor: theme.primary,
    borderRadius: theme.radius,
    padding: 14,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
  },
  saveText: { color: theme.onPrimary, fontWeight: "600" },
  dim: { color: theme.fgDim },
  error: { color: theme.danger },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.7 },
});
