import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useCallback, useEffect, useRef, useState } from "react";
import { Text } from "@/components/Text";
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { theme } from "@/theme";

export function CopyButton({
  text,
  label = "Copy",
  style,
}: {
  text: string;
  label?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const onPress = useCallback(() => {
    if (!text) return;
    Clipboard.setStringAsync(text)
      .then(() => {
        setCopied(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 1200);
      })
      .catch(() => {});
  }, [text]);

  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={copied ? "Copied" : label}
      style={[styles.btn, style]}
    >
      <Ionicons
        name={copied ? "checkmark" : "copy-outline"}
        size={12}
        color={copied ? theme.ok : theme.fgDim}
      />
      <Text style={[styles.text, copied && styles.textCopied]}>
        {copied ? "Copied" : label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { flexDirection: "row", alignItems: "center", gap: 4 },
  text: { color: theme.fgDim, fontSize: 11 },
  textCopied: { color: theme.ok },
});
