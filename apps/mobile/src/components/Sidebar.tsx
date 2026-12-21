import { Ionicons } from "@expo/vector-icons";
import { type Href, useNavigation, usePathname, useRouter } from "expo-router";
import type { DrawerContentComponentProps } from "expo-router/drawer";
import { DrawerActions } from "expo-router/react-navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Text } from "@/components/Text";
import { ProjectAvatar } from "@/components/ProjectAvatar";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formatElapsed, relTime } from "@/agent/opencode";
import { clearBusySince, markBusySince, useBusySince } from "@/agent/busySince";
import { useAttention } from "@/agent/attention";
import { opencodeApi, threadsApi } from "@/api/endpoints";
import { HARNESS_LABELS, type AgentThread } from "@infinite/shared";
import { getApiBase } from "@/config";
import { Spinner } from "@/components/Spinner";
import { useAppStore } from "@/stores/useAppStore";
import { theme } from "@/theme";

type IoniconName = keyof typeof Ionicons.glyphMap;

interface NavItem {
  label: string;
  path: string;
  icon: IoniconName;
}

const SYSTEM: NavItem[] = [
  { label: "System Monitor", path: "/monitor", icon: "speedometer-outline" },
  { label: "Docker", path: "/docker", icon: "cube-outline" },
  { label: "Usage", path: "/usage", icon: "stats-chart-outline" },
  { label: "Files", path: "/files", icon: "swap-vertical-outline" },
  { label: "Connections", path: "/connections", icon: "server-outline" },
];

const SETTINGS: NavItem = {
  label: "Settings",
  path: "/settings",
  icon: "settings-outline",
};

export function MenuButton() {
  const navigation = useNavigation();
  return (
    <Pressable
      onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel="Open navigation menu"
      style={({ pressed }) => [styles.menuBtn, pressed && styles.pressed]}
    >
      <Ionicons name="menu-outline" size={22} color={theme.fg} />
    </Pressable>
  );
}

export function BackButton() {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel="Go back"
      style={({ pressed }) => [styles.menuBtn, pressed && styles.pressed]}
    >
      <Ionicons name="arrow-back" size={22} color={theme.fg} />
    </Pressable>
  );
}

export function SidebarContent({ navigation }: DrawerContentComponentProps) {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const fetchProjects = useAppStore((s) => s.fetchProjects);
  const fetchConnections = useAppStore((s) => s.fetchConnections);

  useEffect(() => {
    void fetchProjects();
    void fetchConnections();
  }, [fetchProjects, fetchConnections]);

  const isActive = (path: string) =>
    path === "/" ? pathname === "/" : pathname.startsWith(path);

  const go = (path: string) => {
    navigation.closeDrawer();
    if (!isActive(path)) router.navigate(path as Href);
  };

  return (
    <View
      style={[
        styles.panel,
        {
          paddingTop: insets.top + theme.pad,
          paddingBottom: insets.bottom + theme.pad,
        },
      ]}
    >
      <View style={styles.header}>
        <Pressable
          onPress={() => navigation.closeDrawer()}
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
          onClose={() => navigation.closeDrawer()}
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
    </View>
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
  const connections = useAppStore((s) => s.connections);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const recentProjectIds = useAppStore((s) => s.recentProjectIds);
  const setActiveProject = useAppStore((s) => s.setActiveProject);
  const requestThread = useAppStore((s) => s.requestThread);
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

  const groups = useMemo(() => {
    const byConnection = new Map<
      string,
      { connectionId: number | null; projects: typeof ordered }
    >();
    for (const project of ordered) {
      const connectionId = project.connectionId ?? null;
      const key = connectionId === null ? "none" : String(connectionId);
      let group = byConnection.get(key);
      if (!group) {
        group = { connectionId, projects: [] };
        byConnection.set(key, group);
      }
      group.projects.push(project);
    }
    return Array.from(byConnection.values());
  }, [ordered]);

  const openProject = (id: string) => {
    if (id !== activeProjectId) setActiveProject(id);
    onClose();
  };

  const openThread = (projectId: string, threadId: string) => {
    if (projectId !== activeProjectId) setActiveProject(projectId);
    requestThread(threadId);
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
        <View style={styles.projectGroups}>
          {groups.map((group) => {
            const conn =
              group.connectionId === null
                ? null
                : connections.find((c) => c.id === group.connectionId) ?? null;
            const label =
              group.connectionId === null
                ? "No machine"
                : conn
                  ? conn.name
                  : `Connection #${group.connectionId}`;
            return (
              <View
                key={`machine-${group.connectionId ?? "none"}`}
                style={styles.machineGroup}
              >
                <View style={styles.machineHeader}>
                  <Ionicons name="server-outline" size={11} color={theme.fgDim} />
                  <Text style={styles.machineName} numberOfLines={1}>
                    {label}
                  </Text>
                  {conn ? (
                    <Text style={styles.machineHost} numberOfLines={1}>
                      {conn.username}@{conn.host}
                    </Text>
                  ) : null}
                </View>
                <View style={[styles.sectionItems, styles.projectList]}>
                  {group.projects.map((p) => (
                    <ProjectRow
                      key={p.id}
                      project={p}
                      active={p.id === activeProjectId}
                      onOpenProject={() => openProject(p.id)}
                      onOpenThread={(threadId) => openThread(p.id, threadId)}
                    />
                  ))}
                </View>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const threadCache = new Map<string, AgentThread[]>();

function threadBusyKey(t: AgentThread): string {
  return t.harnessId === "opencode" && t.providerSessionId
    ? t.providerSessionId
    : t.id;
}

function ProjectRow({
  project,
  active,
  onOpenProject,
  onOpenThread,
}: {
  project: { id: string; name: string; directory?: string | null };
  active: boolean;
  onOpenProject: () => void;
  onOpenThread: (threadId: string) => void;
}) {
  const [threads, setThreads] = useState<AgentThread[] | null>(
    () => threadCache.get(project.id) ?? null,
  );
  const [ocBusy, setOcBusy] = useState<Set<string>>(new Set());
  const [now, setNow] = useState(0);
  const busySince = useBusySince();
  const attention = useAttention();
  const busyRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let live = true;
    const load = () => {
      threadsApi
        .list(project.id)
        .then((data) => {
          if (!live) return;
          const list = Array.isArray(data) ? data : [];
          threadCache.set(project.id, list);
          setThreads(list);
        })
        .catch(() => {
          if (live) setThreads((prev) => prev ?? []);
        });
    };
    load();
    const timer = setInterval(load, 5000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [project.id]);

  useEffect(() => {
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
        for (const sid of busyRef.current) if (!busy.has(sid)) clearBusySince(sid);
        busyRef.current = busy;
        setOcBusy(busy);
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
  }, [project.id]);

  useEffect(() => {
    if (!threads) return;
    for (const t of threads) {
      if (t.harnessId === "opencode") continue;
      if (t.status === "running") markBusySince(t.id);
      else clearBusySince(t.id);
    }
  }, [threads]);

  const isBusy = (t: AgentThread) =>
    t.status === "running" ||
    (t.harnessId === "opencode" &&
      !!t.providerSessionId &&
      ocBusy.has(t.providerSessionId)) ||
    busySince[threadBusyKey(t)] != null;

  const sortedThreads = useMemo(() => {
    const list = threads ?? [];
    return [...list].sort(
      (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
    );
  }, [threads]);

  const anyBusy = sortedThreads.some(isBusy);
  useEffect(() => {
    if (!anyBusy) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [anyBusy]);

  const projectAttention = useMemo(
    () => Object.values(attention).find((a) => a.projectId === project.id),
    [attention, project.id],
  );

  return (
    <View style={[styles.projCard, active && styles.projCardActive]}>
      <Pressable
        onPress={onOpenProject}
        accessibilityRole="button"
        accessibilityLabel={project.name}
        style={({ pressed }) => [styles.projMain, pressed && styles.rowPressed]}
      >
        <ProjectAvatar projectId={project.id} name={project.name} style={styles.projIcon} />
        <View style={styles.projText}>
          <Text
            numberOfLines={1}
            style={[styles.projName, active && styles.projNameActive]}
          >
            {project.name}
          </Text>
        </View>
        {active ? <Text style={styles.activeTag}>active</Text> : null}
        {projectAttention ? (
          <Ionicons
            name={
              projectAttention.kind === "question"
                ? "help-circle"
                : "shield-half-outline"
            }
            size={14}
            color={theme.warn}
          />
        ) : null}
      </Pressable>

      {threads === null ? (
        <View style={styles.sessionList}>
          <ActivityIndicator
            size="small"
            color={theme.fgDim}
            style={styles.sessionLoading}
          />
        </View>
      ) : sortedThreads.length > 0 ? (
        <View style={styles.sessionList}>
          {sortedThreads.map((t) => {
            const key = threadBusyKey(t);
            const since = busySince[key];
            const running = isBusy(t);
            const att = attention[`${project.id}:${key}`];
            return (
              <Pressable
                key={t.id}
                onPress={() => onOpenThread(t.id)}
                accessibilityRole="button"
                accessibilityLabel={t.title || "Session"}
                style={({ pressed }) => [styles.sessionRow, pressed && styles.rowPressed]}
              >
                {att ? (
                  <Ionicons
                    name={att.kind === "question" ? "help-circle" : "shield-half-outline"}
                    size={13}
                    color={theme.warn}
                  />
                ) : running ? (
                  <Spinner size={12} color={theme.accent} />
                ) : (
                  <View style={styles.sessionDot} />
                )}
                <Text numberOfLines={1} style={styles.sessionTitle}>
                  {t.title || "Untitled"}
                </Text>
                <Text style={styles.sessionHarness}>
                  {HARNESS_LABELS[t.harnessId]}
                </Text>
                {since != null && running ? (
                  <Text style={styles.sessionElapsed}>
                    {formatElapsed(now - since)}
                  </Text>
                ) : (
                  <Text style={styles.sessionTime}>
                    {relTime(Date.parse(t.updatedAt))}
                  </Text>
                )}
              </Pressable>
            );
          })}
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
        size={18}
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
  panel: {
    flex: 1,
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
  nav: { gap: 14, paddingBottom: 6 },
  systemSection: { paddingTop: 8, paddingBottom: 4 },
  section: { gap: 6 },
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
  sectionItems: { gap: 2 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: theme.radius,
  },
  rowActive: { backgroundColor: `${theme.accent}1f` },
  rowPressed: { backgroundColor: theme.bgElevated },
  rowLabel: { color: theme.fg, fontSize: 14, flex: 1 },
  rowLabelActive: { color: theme.accent, fontWeight: "600" },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.accent,
  },
  projectGroups: { gap: 10 },
  machineGroup: { gap: 4 },
  machineHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 4,
    paddingTop: 2,
  },
  machineName: {
    color: theme.fgDim,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    flexShrink: 1,
  },
  machineHost: {
    color: theme.fgDim,
    fontSize: 10,
    fontFamily: theme.mono,
    marginLeft: "auto",
    flexShrink: 1,
  },
  projectList: { gap: 6 },
  projCard: {
    borderRadius: theme.radius,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.bgElevated,
    overflow: "hidden",
  },
  projCardActive: {
    borderColor: theme.accent,
    backgroundColor: `${theme.accent}1f`,
  },
  projMain: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  projText: { flex: 1 },
  projName: { color: theme.fg, fontSize: 14 },
  projNameActive: { color: theme.accent, fontWeight: "600" },
  projIcon: { width: 20, height: 20, borderRadius: 4 },
  activeTag: { color: theme.accent, fontSize: 10, fontWeight: "700" },
  sessionList: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    paddingVertical: 4,
  },
  sessionLoading: { alignSelf: "flex-start", marginVertical: 8, marginLeft: 10 },
  sessionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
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
  sessionHarness: {
    color: theme.fgDim,
    fontSize: 9,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  sessionTime: { color: theme.fgDim, fontSize: 10 },
  sessionElapsed: {
    color: theme.accent,
    fontSize: 10,
    fontFamily: theme.mono,
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    paddingTop: 6,
    gap: 4,
  },
  server: {
    color: theme.fgDim,
    fontSize: 11,
    fontFamily: theme.mono,
    paddingHorizontal: 12,
  },
  menuBtn: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: -6,
  },
  pressed: { opacity: 0.6 },
});
