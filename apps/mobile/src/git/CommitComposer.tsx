import { useEffect, useState } from "react";
import { Text, TextInput } from "@/components/Text";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { theme } from "@/theme";

export interface CommitComposerProps {
  visible: boolean;
  branch: string | null;
  busy: boolean;
  generating: boolean;
  onClose: () => void;
  onCommit: (message: string, stageAllFirst: boolean) => void;
  onGenerate: () => Promise<string | null>;
}

export function CommitComposer({
  visible,
  branch,
  busy,
  generating,
  onClose,
  onCommit,
  onGenerate,
}: CommitComposerProps) {
  const [message, setMessage] = useState("");
  const [stageAllFirst, setStageAllFirst] = useState(false);

  useEffect(() => {
    if (!visible) {
      setMessage("");
      setStageAllFirst(false);
    }
  }, [visible]);

  if (!visible) return null;

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Text style={styles.title}>Commit</Text>
        <Pressable onPress={onClose} hitSlop={8}>
          <Text style={styles.close}>Close</Text>
        </Pressable>
      </View>

      <TextInput
        value={message}
        onChangeText={setMessage}
        placeholder="Write commit message..."
        placeholderTextColor={theme.fgDim}
        multiline
        style={styles.input}
      />

      <Pressable
        onPress={() => setStageAllFirst((v) => !v)}
        accessibilityRole="checkbox"
        accessibilityLabel="Stage all files first"
        accessibilityState={{ checked: stageAllFirst }}
        style={styles.checkRow}
      >
        <View style={[styles.checkbox, stageAllFirst && styles.checkboxOn]} />
        <Text style={styles.checkLabel}>Stage all first</Text>
      </Pressable>

      <View style={styles.actions}>
        <Text style={styles.branch} numberOfLines={1}>
          {branch ? `On ${branch}` : "No branch"}
        </Text>
        <View style={styles.buttons}>
          <Pressable
            onPress={() => void onGenerate().then((m) => m && setMessage(m))}
            disabled={generating || busy}
            accessibilityRole="button"
            accessibilityLabel="Generate commit message with AI"
            accessibilityState={{ disabled: generating || busy }}
            style={({ pressed }) => [
              styles.aiBtn,
              (generating || busy) && styles.disabled,
              pressed && styles.pressed,
            ]}
          >
            {generating ? (
              <ActivityIndicator size="small" color={theme.fg} />
            ) : (
              <Text style={styles.aiText}>AI</Text>
            )}
          </Pressable>
          <Pressable
            onPress={() => onCommit(message.trim(), stageAllFirst)}
            disabled={busy || !message.trim()}
            accessibilityRole="button"
            accessibilityLabel="Commit"
            accessibilityState={{ disabled: busy || !message.trim() }}
            style={({ pressed }) => [
              styles.commitBtn,
              (busy || !message.trim()) && styles.disabled,
              pressed && styles.pressed,
            ]}
          >
            {busy ? (
              <ActivityIndicator size="small" color={theme.onPrimary} />
            ) : (
              <Text style={styles.commitText}>Commit</Text>
            )}
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    backgroundColor: theme.bgAlt,
    padding: theme.pad,
    gap: 8,
  },
  head: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  title: { color: theme.fg, fontSize: 13, fontWeight: "600" },
  close: { color: theme.fgDim, fontSize: 12 },
  input: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 10,
    padding: 10,
    color: theme.fg,
    backgroundColor: theme.bg,
    minHeight: 72,
    textAlignVertical: "top",
    fontSize: 13,
  },
  checkRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 },
  checkbox: {
    width: 16,
    height: 16,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.bg,
  },
  checkboxOn: { backgroundColor: theme.accent, borderColor: theme.accent },
  checkLabel: { color: theme.fgDim, fontSize: 12 },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  branch: { color: theme.fgDim, fontSize: 11, flex: 1 },
  buttons: { flexDirection: "row", gap: 8 },
  aiBtn: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    minWidth: 44,
    minHeight: 38,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  aiText: { color: theme.fg, fontWeight: "600", fontSize: 12 },
  commitBtn: {
    backgroundColor: theme.primary,
    borderRadius: 8,
    minHeight: 44,
    minWidth: 84,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
  },
  commitText: { color: theme.onPrimary, fontWeight: "600", fontSize: 12 },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.7 },
});
