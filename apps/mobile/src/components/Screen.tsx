import type { ReactNode } from "react";
import { Text } from "@/components/Text";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MenuButton } from "@/components/Sidebar";
import { theme } from "@/theme";

interface ScreenProps {
  title?: string;
  subtitle?: string;
  right?: ReactNode;
  onHeaderHeight?: (height: number) => void;
  children: ReactNode;
}

export function Screen({
  title,
  subtitle,
  right,
  onHeaderHeight,
  children,
}: ScreenProps) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      {title ? (
        <View
          style={styles.header}
          onLayout={(e) =>
            onHeaderHeight?.(insets.top + e.nativeEvent.layout.height)
          }
        >
          <MenuButton />
          <View style={styles.headerText}>
            <Text style={styles.title}>{title}</Text>
            {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
          </View>
          {right}
        </View>
      ) : null}
      <View style={styles.body}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: theme.pad,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border,
  },
  headerText: { flex: 1 },
  title: { color: theme.fg, fontSize: 18, fontWeight: "600" },
  subtitle: { color: theme.fgDim, fontSize: 12, marginTop: 2 },
  body: { flex: 1 },
});
