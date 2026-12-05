import { useEffect, useState } from "react";
import { Text, TextInput } from "@/components/Text";
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View } from "react-native";
import { theme } from "@/theme";

interface PromptModalProps {
  visible: boolean;
  title: string;
  placeholder?: string;
  initialValue?: string;
  confirmLabel?: string;
  onCancel: () => void;
  onSubmit: (value: string) => void;
}

export function PromptModal({
  visible,
  title,
  placeholder,
  initialValue = "",
  confirmLabel = "OK",
  onCancel,
  onSubmit,
}: PromptModalProps) {
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    if (visible) setValue(initialValue);
  }, [visible, initialValue]);

  const submit = () => {
    const trimmed = value.trim();
    if (!trimmed) return;
    onSubmit(trimmed);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={styles.card}>
          <Text style={styles.title}>{title}</Text>
          <TextInput
            value={value}
            onChangeText={setValue}
            placeholder={placeholder}
            placeholderTextColor={theme.fgDim}
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.input}
            onSubmitEditing={submit}
            returnKeyType="done"
          />
          <View style={styles.actions}>
            <Pressable onPress={onCancel} style={styles.btn}>
              <Text style={styles.btnText}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={submit}
              disabled={!value.trim()}
              style={[styles.btn, styles.confirm, !value.trim() && styles.disabled]}
            >
              <Text style={[styles.btnText, styles.confirmText]}>{confirmLabel}</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "#000000aa",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  card: {
    width: "100%",
    maxWidth: 380,
    backgroundColor: theme.bgAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    padding: theme.pad,
    gap: 12,
  },
  title: { color: theme.fg, fontSize: 14, fontWeight: "600" },
  input: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    minHeight: 42,
    color: theme.fg,
    fontFamily: theme.mono,
    fontSize: 13,
  },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  btn: {
    paddingHorizontal: 14,
    minHeight: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
  },
  confirm: { backgroundColor: theme.primary },
  confirmText: { color: theme.onPrimary, fontWeight: "600" },
  btnText: { color: theme.fg, fontSize: 13 },
  disabled: { opacity: 0.4 },
});
