import { Ionicons } from "@expo/vector-icons";
import { type Href, usePathname, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Text } from "@/components/Text";
import { ActivityIndicator, Animated, Dimensions, Easing, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formatElapsed, relTime, type OcSession } from "@/agent/opencode";
import { clearBusySince, markBusySince, useBusySince } from "@/agent/busySince";
import { opencodeApi } from "@/api/endpoints";
import { getApiBase } from "@/config";
import { Spinner } from "@/components/Spinner";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore } from "@/stores/useUiStore";
import { theme } from "@/theme";

type IoniconName = keyof typeof Ionicons.glyphMap;

interface NavItem {
  label: string;
  path: string;
  icon: IoniconName;
}

const SESSIONS_PER_PROJECT = 3;

const SYSTEM: NavItem[] = [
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
  const fetchProjects = useAppStore((s) => s.fetchProjects);
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const [rendered, setRendered] = useState(false);
  const anim = useRef(new Animated.Value(0)).current;
  const width = Math.min(300, Dimensions.get("window").width * 0.82);

  useEffect(() => {
    if (sidebarOpen) setRendered(true);
    Animated.timing(anim, {
      toValue: sidebarOpen ? 1 : 0,
      duration: sidebarOpen ? 200 : 140,
      easing: sidebarOpen ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !sidebarOpen) setRendered(false);
    });
  }, [sidebarOpen, anim]);

  useEffect(() => {
    if (sidebarOpen) void fetchProjects();
  }, [sidebarOpen, fetchProjects]);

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
          <View style={styles.header}>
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
            style={styles.scroll}
            contentContainerStyle={styles.nav}
            showsVerticalScrollIndicator={false}
          >
            <ProjectsSection
              onClose={closeSidebar}
              onManage={() => go("/projects")}
            />
          </ScrollView>

          <View style={styles.systemSection}>
            <Section title="System" items={SYSTEM} isActive={isActive} onPress={go} />
          </View>

          <View style={styles.footer}>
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

function ProjectsSection({
  onClose,
  onManage,
}: {
  onClose: () => void;
  onManage: () => void;
}) {
  const projects = useAppStore((s) => s.projects);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const recentProjectIds = useAppStore((s) => s.recentProjectIds);
  const setActiveProject = useAppStore((s) => s.setActiveProject);
  const router = useRouter();

  const ordered = useMemo(() => {
    const rank = new Map<string, number>(
      recentProjectIds.map((id, i): [string, number] => [id, i]),
    );
    const active = projects.find((p) => p.id === activeProjectId);
    const rest = projects
      .filter((p) => p.id !== activeProjectId)
      .sort(
        (a, b) =>
          (rank.get(a.id) ?? Number.POSITIVE_INFINITY) -
          (rank.get(b.id) ?? Number.POSITIVE_INFINITY),
      );
    return active ? [active, ...rest] : rest;
  }, [projects, activeProjectId, recentProjectIds]);

  const openProject = (id: string) => {
    if (id !== activeProjectId) setActiveProject(id);
    onClose();
  };

  const openSession = (id: string) => {
    if (id !== activeProjectId) setActiveProject(id);
    onClose();
    router.navigate("/" as Href);
  };

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Projects</Text>
        <Pressable
          onPress={onManage}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Manage projects"
          style={({ pressed }) => [styles.manageBtn, pressed && styles.pressed]}
        >
          <Ionicons name="add" size={16} color={theme.fgDim} />
        </Pressable>
      </View>
      {ordered.length === 0 ? (
        <Text style={styles.emptyProjects}>No projects yet</Text>
      ) : (
        <View style={styles.sectionItems}>
          {ordered.map((p) => (
            <ProjectRow
              key={p.id}
              project={p}
              active={p.id === activeProjectId}
              onOpenProject={() => openProject(p.id)}
              onOpenSession={() => openSession(p.id)}
            />
          ))}
        </View>
      )}
    </View>
  );
}

function ProjectRow({
  project,
  active,
  onOpenProject,
  onOpenSession,
}: {
  project: { id: string; name: string; directory?: string | null };
  active: boolean;
  onOpenProject: () => void;
  onOpenSession: () => void;
}) {
  const [open, setOpen] = useState(active);
  const [sessions, setSessions] = useState<OcSession[] | null>(null);
  const [now, setNow] = useState(0);
  const busySince = useBusySince();
  const busyRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!open) return;
    let live = true;
    setSessions(null);
    opencodeApi
      .sessions(project.id)
      .then((data) => {
        if (live) setSessions(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (live) setSessions([]);
      });
    return () => {
      live = false;
    };
  }, [open, project.id]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    const poll = async () => {
      try {
        const data = await opencodeApi.sessionStatus(project.id);
        if (!live) return;
        const busy = new Set<string>();
        for (const [sid, st] of Object.entries(data ?? {})) {
          if (st?.type && st.type !== "idle") busy.add(sid);
        }
        for (const sid of busy) markBusySince(sid);
        for (const s of sessions ?? []) if (!busy.has(s.id)) clearBusySince(s.id);
        for (const sid of busyRef.current) if (!busy.has(sid)) clearBusySince(sid);
        busyRef.current = busy;
      } catch {
        /* best-effort */
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 3000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [open, project.id, sessions]);

  const anyBusy = (sessions ?? []).some((s) => busySince[s.id] != null);
  useEffect(() => {
    if (!open || !anyBusy) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [open, anyBusy]);

  const ordered = useMemo(
    () =>
      [...(sessions ?? [])].sort(
        (a, b) =>
          (b.time?.updated ?? b.time?.created ?? 0) -
          (a.time?.updated ?? a.time?.created ?? 0),
      ),
    [sessions],
  );

  return (
    <View>
      <View style={[styles.projRow, active && styles.projRowActive]}>
        <Pressable
          onPress={() => setOpen((o) => !o)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={open ? "Hide sessions" : "Show sessions"}
          style={({ pressed }) => [styles.projChevron, pressed && styles.pressed]}
        >
          <Ionicons
            name={open ? "chevron-down" : "chevron-forward"}
            size={15}
            color={theme.fgDim}
          />
        </Pressable>
        <Pressable
          onPress={onOpenProject}
          accessibilityRole="button"
          accessibilityLabel={project.name}
          style={({ pressed }) => [styles.projMain, pressed && styles.rowPressed]}
        >
          <View style={styles.projText}>
            <Text
              numberOfLines={1}
              style={[styles.projName, active && styles.projNameActive]}
            >
              {project.name}
            </Text>
            {project.directory ? (
              <Text numberOfLines={1} style={styles.projDir}>
                {project.directory}
              </Text>
            ) : null}
          </View>
          {active ? <Text style={styles.activeTag}>active</Text> : null}
        </Pressable>
      </View>

      {open ? (
        <View style={styles.sessionList}>
          {sessions === null ? (
            <ActivityIndicator
              size="small"
              color={theme.fgDim}
              style={styles.sessionLoading}
            />
          ) : sessions.length === 0 ? (
            <Text style={styles.sessionEmpty}>No sessions</Text>
          ) : (
            ordered.slice(0, SESSIONS_PER_PROJECT).map((s) => {
              const since = busySince[s.id];
              return (
                <Pressable
                  key={s.id}
                  onPress={onOpenSession}
                  accessibilityRole="button"
                  accessibilityLabel={s.title || "Session"}
                  style={({ pressed }) => [
                    styles.sessionRow,
                    pressed && styles.rowPressed,
                  ]}
                >
                  {since ? (
                    <Spinner size={12} color={theme.accent} />
                  ) : (
                    <View style={styles.sessionDot} />
                  )}
                  <Text numberOfLines={1} style={styles.sessionTitle}>
                    {s.title || "Untitled"}
                  </Text>
                  {since ? (
                    <Text style={styles.sessionElapsed}>
                      {formatElapsed(now - since)}
                    </Text>
                  ) : (
                    <Text style={styles.sessionTime}>
                      {relTime(s.time?.updated ?? s.time?.created)}
                    </Text>
                  )}
                </Pressable>
              );
            })
          )}
        </View>
      ) : null}
    </View>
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
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    marginBottom: 8,
  },
  closeBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.radius,
  },
  scroll: { flex: 1 },
  nav: { gap: 20, paddingBottom: 8 },
  systemSection: { paddingTop: 16, paddingBottom: 8 },
  section: { gap: 8 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  sectionTitle: {
    color: theme.fgDim,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1,
    textTransform: "uppercase",
    paddingHorizontal: 4,
  },
  manageBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.radius,
  },
  emptyProjects: {
    color: theme.fgDim,
    fontSize: 13,
    paddingHorizontal: 12,
    paddingVertical: 8,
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
  projRow: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: theme.radius,
  },
  projRowActive: { backgroundColor: `${theme.accent}1f` },
  projChevron: {
    width: 32,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  projMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
    paddingRight: 10,
  },
  projText: { flex: 1 },
  projName: { color: theme.fg, fontSize: 14 },
  projNameActive: { color: theme.accent, fontWeight: "600" },
  projDir: {
    color: theme.fgDim,
    fontSize: 10,
    fontFamily: theme.mono,
    marginTop: 2,
  },
  activeTag: { color: theme.accent, fontSize: 10, fontWeight: "700" },
  sessionList: {
    marginLeft: 16,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: theme.border,
    paddingLeft: 8,
    paddingBottom: 4,
  },
  sessionLoading: { alignSelf: "flex-start", marginVertical: 8, marginLeft: 8 },
  sessionEmpty: {
    color: theme.fgDim,
    fontSize: 11,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  sessionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: theme.radius,
  },
  sessionDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.border,
  },
  sessionTitle: { color: theme.fg, fontSize: 12, flex: 1 },
  sessionTime: { color: theme.fgDim, fontSize: 10 },
  sessionElapsed: {
    color: theme.accent,
    fontSize: 10,
    fontFamily: theme.mono,
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    paddingTop: 10,
    gap: 8,
  },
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
