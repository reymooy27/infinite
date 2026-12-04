import { Ionicons } from "@expo/vector-icons";
import { type Href, usePathname, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  Animated,
  Dimensions,
  Easing,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getApiBase } from "@/config";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore } from "@/stores/useUiStore";
import { theme } from "@/theme";

type IoniconName = keyof typeof Ionicons.glyphMap;

interface NavItem {
  label: string;
  path: string;
  icon: IoniconName;
}

const WORKSPACE: NavItem[] = [
  { label: "Agent", path: "/", icon: "sparkles-outline" },
  { label: "Terminal", path: "/terminal", icon: "terminal-outline" },
  { label: "Git", path: "/git", icon: "git-branch-outline" },
  { label: "Code", path: "/code", icon: "code-slash-outline" },
];

const SYSTEM: NavItem[] = [
  { label: "Projects", path: "/projects", icon: "folder-outline" },
  { label: "System Monitor", path: "/monitor", icon: "speedometer-outline" },
  { label: "Docker", path: "/docker", icon: "cube-outline" },
  { label: "Connections", path: "/connections", icon: "server-outline" },
];

const SETTINGS: NavItem = {
  label: "Settings",
  path: "/settings",
  icon: "settings-outline",
};

export function MenuButton() {
  const openSidebar = useUiStore((s) => s.openSidebar);
  return (
    <Pressable
      onPress={openSidebar}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel="Open navigation menu"
      style={({ pressed }) => [styles.menuBtn, pressed && styles.pressed]}
    >
      <Ionicons name="menu-outline" size={26} color={theme.fg} />
    </Pressable>
  );
}

export function Sidebar() {
  const sidebarOpen = useUiStore((s) => s.sidebarOpen);
  const closeSidebar = useUiStore((s) => s.closeSidebar);
  const activeProject = useAppStore(
    (s) => s.projects.find((p) => p.id === s.activeProjectId) ?? null,
  );
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const [rendered, setRendered] = useState(false);
  const anim = useRef(new Animated.Value(0)).current;
  const width = Math.min(300, Dimensions.get("window").width * 0.82);

  useEffect(() => {
    if (sidebarOpen) {
      setRendered(true);
      Animated.timing(anim, {
        toValue: 1,
        duration: 200,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
      return;
    }
    Animated.timing(anim, {
      toValue: 0,
      duration: 140,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setRendered(false);
    });
  }, [sidebarOpen, anim]);

  if (!rendered) return null;

  const isActive = (path: string) =>
    path === "/" ? pathname === "/" : pathname.startsWith(path);

  const go = (path: string) => {
    closeSidebar();
    if (!isActive(path)) router.navigate(path as Href);
  };

  const translateX = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [-width, 0],
  });

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={closeSidebar}
    >
      <View style={styles.overlay}>
        <Animated.View style={[styles.backdrop, { opacity: anim }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={closeSidebar}
            accessibilityRole="button"
            accessibilityLabel="Close navigation menu"
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.panel,
            {
              width,
              paddingTop: insets.top + theme.pad,
              paddingBottom: insets.bottom + theme.pad,
              transform: [{ translateX }],
            },
          ]}
        >
          <View style={styles.brand}>
            <View style={styles.brandText}>
              <Text style={styles.brandName}>Infinite</Text>
              <Text style={styles.brandSub}>focus mode</Text>
            </View>
            <Pressable
              onPress={closeSidebar}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Close navigation menu"
              style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
            >
              <Ionicons name="close" size={22} color={theme.fgDim} />
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={styles.nav}
            showsVerticalScrollIndicator={false}
          >
            <Section title="Workspace" items={WORKSPACE} isActive={isActive} onPress={go} />
            <Section title="System" items={SYSTEM} isActive={isActive} onPress={go} />
          </ScrollView>

          <View style={styles.footer}>
            <Pressable
              onPress={() => go("/projects")}
              accessibilityRole="button"
              accessibilityLabel="Switch project"
              style={({ pressed }) => [
                styles.projectRow,
                pressed && styles.rowPressed,
              ]}
            >
              <Ionicons
                name="folder-outline"
                size={16}
                color={theme.accent}
              />
              <Text style={styles.projectLabel} numberOfLines={1}>
                {activeProject ? activeProject.name : "No project selected"}
              </Text>
              <Text style={styles.projectSwitch}>Switch</Text>
            </Pressable>
            <Row
              item={SETTINGS}
              active={isActive(SETTINGS.path)}
              onPress={() => go(SETTINGS.path)}
            />
            <Text style={styles.server} numberOfLines={1}>
              {getApiBase()}
            </Text>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

function Section({
  title,
  items,
  isActive,
  onPress,
}: {
  title: string;
  items: NavItem[];
  isActive: (path: string) => boolean;
  onPress: (path: string) => void;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.sectionItems}>
        {items.map((item) => (
          <Row
            key={item.path}
            item={item}
            active={isActive(item.path)}
            onPress={() => onPress(item.path)}
          />
        ))}
      </View>
    </View>
  );
}

function Row({
  item,
  active,
  onPress,
}: {
  item: NavItem;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={item.label}
      style={({ pressed }) => [
        styles.row,
        active && styles.rowActive,
        pressed && styles.rowPressed,
      ]}
    >
      <Ionicons
        name={item.icon}
        size={20}
        color={active ? theme.accent : theme.fgDim}
      />
      <Text style={[styles.rowLabel, active && styles.rowLabelActive]}>
        {item.label}
      </Text>
      {active ? <View style={styles.activeDot} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1 },
  backdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#000000",
  },
  panel: {
    flex: 1,
    maxWidth: 300,
    backgroundColor: theme.bgAlt,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: theme.border,
    paddingHorizontal: theme.pad,
  },
  brand: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 16,
    paddingHorizontal: 4,
  },
  brandText: { flex: 1 },
  brandName: { color: theme.fg, fontSize: 20, fontWeight: "700" },
  brandSub: {
    color: theme.fgDim,
    fontSize: 12,
    marginTop: 2,
    fontFamily: theme.mono,
  },
  closeBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.radius,
  },
  nav: { gap: 20, paddingBottom: 8 },
  section: { gap: 8 },
  sectionTitle: {
    color: theme.fgDim,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1,
    textTransform: "uppercase",
    paddingHorizontal: 4,
  },
  sectionItems: { gap: 4 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: theme.radius,
  },
  rowActive: { backgroundColor: `${theme.accent}1f` },
  rowPressed: { backgroundColor: theme.bgElevated },
  rowLabel: { color: theme.fg, fontSize: 15, flex: 1 },
  rowLabelActive: { color: theme.accent, fontWeight: "600" },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.accent,
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    paddingTop: 10,
    gap: 8,
  },
  projectRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: theme.radius,
    backgroundColor: theme.bgElevated,
  },
  projectLabel: { color: theme.fg, fontSize: 13, flex: 1 },
  projectSwitch: { color: theme.accent, fontSize: 12, fontWeight: "600" },
  server: {
    color: theme.fgDim,
    fontSize: 11,
    fontFamily: theme.mono,
    paddingHorizontal: 12,
  },
  menuBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: -8,
  },
  pressed: { opacity: 0.6 },
});
