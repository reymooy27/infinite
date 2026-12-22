import type { ReactNode } from "react";
import { Text } from "@/components/Text";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BackButton, MenuButton } from "@/components/Sidebar";
import { theme } from "@/theme";

interface ScreenProps {
  title?: string;
  subtitle?: string;
  icon?: ReactNode;
  right?: ReactNode;
  back?: boolean;
  onHeaderHeight?: (height: number) => void;
  children: ReactNode;
}

export function Screen({
  title,
  subtitle,
  icon,
  right,
  back,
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
          {back ? <BackButton /> : <MenuButton />}
          {icon ? <View style={styles.headerIcon}>{icon}</View> : null}
          <View style={styles.headerText}>
            <Text style={styles.title} numberOfLines={1} ellipsizeMode="tail">
              {title}
            </Text>
            {subtitle ? (
              <Text style={styles.subtitle} numberOfLines={1} ellipsizeMode="tail">
                {subtitle}
              </Text>
            ) : null}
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
    paddingVertical: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border,
  },
  headerText: { flex: 1, minWidth: 0 },
  headerIcon: { marginLeft: 10 },
  title: { color: theme.fg, fontSize: 15, fontWeight: "600" },
  subtitle: { color: theme.fgDim, fontSize: 11, marginTop: 1 },
  body: { flex: 1 },
});
