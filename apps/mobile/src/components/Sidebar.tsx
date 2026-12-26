import { Ionicons } from "@expo/vector-icons";
import { type Href, useNavigation, usePathname, useRouter } from "expo-router";
import type { DrawerContentComponentProps } from "expo-router/drawer";
import { DrawerActions } from "expo-router/react-navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Text, TextInput } from "@/components/Text";
import { ProjectAvatar } from "@/components/ProjectAvatar";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formatElapsed, relTime } from "@/agent/opencode";
import { clearBusySince, markBusySince, useBusySince } from "@/agent/busySince";
import { useAttention } from "@/agent/attention";
import { opencodeApi, threadsApi } from "@/api/endpoints";
import { HARNESS_LABELS, HARNESS_PROTOCOLS, type AgentThread } from "@infinite/shared";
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

const PROJECTS: NavItem = {
  label: "Projects",
  path: "/projects",
  icon: "folder-outline",
};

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
  const [sessionQuery, setSessionQuery] = useState("");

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

      <View style={styles.projectsRow}>
        <Row
          item={PROJECTS}
          active={isActive(PROJECTS.path)}
          onPress={() => go(PROJECTS.path)}
        />
      </View>

      <View style={styles.sessionsHeader}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Sessions</Text>
        </View>

        <View style={styles.search}>
          <Ionicons name="search" size={13} color={theme.fgDim} />
          <TextInput
            value={sessionQuery}
            onChangeText={setSessionQuery}
            placeholder="Search sessions"
            placeholderTextColor={theme.fgDim}
            style={styles.searchInput}
            autoCapitalize="none"
          />
          {sessionQuery ? (
            <Pressable
              onPress={() => setSessionQuery("")}
              hitSlop={8}
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close" size={14} color={theme.fgDim} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.nav}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <SessionsSection
          query={sessionQuery}
          onClose={() => navigation.closeDrawer()}
        />
      </ScrollView>

      <View style={styles.systemSection}>
        <Section
          title="System"
          items={SYSTEM}
          isActive={isActive}
          onPress={go}
          collapsible
        />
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

interface SessionEntry {
  project: { id: string; name: string; connectionId?: number | null };
  thread: AgentThread;
  machine: string;
}

const threadCache = new Map<string, AgentThread[]>();

function threadBusyKey(t: AgentThread): string {
  return HARNESS_PROTOCOLS[t.harnessId] === "proxy" && t.providerSessionId
    ? t.providerSessionId
    : t.id;
}

function SessionsSection({
  query,
  onClose,
}: {
  query: string;
  onClose: () => void;
}) {
  const projects = useAppStore((s) => s.projects);
  const connections = useAppStore((s) => s.connections);
  const activeAgentKey = useAppStore((s) => s.activeAgentKey);
  const setActiveProject = useAppStore((s) => s.setActiveProject);
  const setActiveTask = useAppStore((s) => s.setActiveTask);
  const requestThread = useAppStore((s) => s.requestThread);
  const router = useRouter();
  const busySince = useBusySince();
  const attention = useAttention();

  const [threadsByProject, setThreadsByProject] = useState<
    Record<string, AgentThread[]>
  >(() => Object.fromEntries(threadCache));
  const [ocBusy, setOcBusy] = useState<Record<string, Record<string, boolean>>>({});
  const [visibleCount, setVisibleCount] = useState(20);
  const [now, setNow] = useState(0);
  const prevBusyRef = useRef<Record<string, Set<string>>>({});

  const searchActive = query.trim().length > 0;

  useEffect(() => {
    if (projects.length === 0) return;
    let live = true;
    const threadLimit = searchActive ? 200 : visibleCount;
    const poll = async () => {
      const nextThreads: Record<string, AgentThread[]> = {};
      const nextBusy: Record<string, Record<string, boolean>> = {};
      await Promise.all(
        projects.map(async (project) => {
          try {
            const list = await threadsApi.list(project.id, threadLimit, true);
            if (Array.isArray(list)) {
              nextThreads[project.id] = list;
              threadCache.set(project.id, list);
              for (const t of list) {
                if (HARNESS_PROTOCOLS[t.harnessId] === "proxy") continue;
                if (t.status === "running") markBusySince(t.id);
                else clearBusySince(t.id);
              }
            }
          } catch {
            /* best-effort */
          }
          try {
            const status = await opencodeApi.sessionStatus(project.id);
            const busy: Record<string, boolean> = {};
            for (const [sid, st] of Object.entries(status ?? {})) {
              if (st?.type && st.type !== "idle") busy[sid] = true;
            }
            nextBusy[project.id] = busy;
            const prev = prevBusyRef.current[project.id] ?? new Set<string>();
            for (const sid of Object.keys(busy)) markBusySince(sid);
            for (const sid of prev) if (!busy[sid]) clearBusySince(sid);
            prevBusyRef.current[project.id] = new Set(Object.keys(busy));
          } catch {
            /* serve not running */
          }
        }),
      );
      if (!live) return;
      setThreadsByProject((prev) => ({ ...prev, ...nextThreads }));
      setOcBusy(nextBusy);
    };
    void poll();
    const timer = setInterval(() => void poll(), 5000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [projects, visibleCount, searchActive]);

  const machineName = (connectionId?: number | null) => {
    if (connectionId == null) return "No machine";
    const conn = connections.find((c) => c.id === connectionId);
    return conn ? conn.name : `Connection #${connectionId}`;
  };

  const isRunning = (entry: SessionEntry) =>
    entry.thread.status === "running" ||
    (HARNESS_PROTOCOLS[entry.thread.harnessId] === "proxy" &&
      !!entry.thread.providerSessionId &&
      !!ocBusy[entry.project.id]?.[entry.thread.providerSessionId]) ||
    busySince[threadBusyKey(entry.thread)] != null;

  const entries = useMemo(() => {
    const out: SessionEntry[] = [];
    for (const project of projects) {
      const threads = threadsByProject[project.id];
      if (!threads) continue;
      const machine = machineName(project.connectionId);
      for (const thread of threads) {
        out.push({ project, thread, machine });
      }
    }
    const isActive = (e: SessionEntry) =>
      activeAgentKey === `${e.project.id}:${e.thread.id}`;
    out.sort((a, b) => {
      const aActive = isActive(a);
      const bActive = isActive(b);
      if (aActive !== bActive) return aActive ? -1 : 1;
      const aRunning = isRunning(a);
      const bRunning = isRunning(b);
      if (aRunning !== bRunning) return aRunning ? -1 : 1;
      return Date.parse(b.thread.updatedAt) - Date.parse(a.thread.updatedAt);
    });
    return out;
  }, [projects, threadsByProject, connections, activeAgentKey, ocBusy, busySince]);

  const anyRunning = entries.some(isRunning);
  useEffect(() => {
    if (!anyRunning) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [anyRunning]);

  const normalized = query.trim().toLowerCase();
  const filtered = normalized
    ? entries.filter(({ project, thread, machine }) =>
        `${thread.title} ${HARNESS_LABELS[thread.harnessId]} ${project.name} ${machine}`
          .toLowerCase()
          .includes(normalized),
      )
    : entries;
  const visible = normalized ? filtered : filtered.slice(0, visibleCount);
  const hasMore = !normalized && filtered.length >= visibleCount;

  const openThread = (projectId: string, threadId: string, taskId?: string | null) => {
    if (projectId !== useAppStore.getState().activeProjectId) {
      setActiveProject(projectId);
    }
    setActiveTask(taskId ?? null);
    requestThread(threadId);
    onClose();
    router.navigate("/" as Href);
  };

  return (
    <View style={styles.section}>
      {entries.length === 0 ? (
        <Text style={styles.emptyProjects}>No sessions yet</Text>
      ) : visible.length === 0 ? (
        <Text style={styles.emptyProjects}>No match</Text>
      ) : (
        <View style={styles.sectionItems}>
          {visible.map((entry) => {
            const { project, thread, machine } = entry;
            const key = threadBusyKey(thread);
            const running = isRunning(entry);
            const since = busySince[key] ?? (running ? Date.parse(thread.updatedAt) : undefined);
            const att = attention[`${project.id}:${key}`];
            const active = activeAgentKey === `${project.id}:${thread.id}`;
            return (
              <Pressable
                key={`${project.id}:${thread.id}`}
                onPress={() => openThread(project.id, thread.id, thread.taskId)}
                accessibilityRole="button"
                accessibilityLabel={thread.title || "Session"}
                accessibilityState={{ selected: active }}
                style={({ pressed }) => [
                  styles.sessionCard,
                  active && styles.sessionCardActive,
                  pressed && styles.rowPressed,
                ]}
              >
                <ProjectAvatar
                  projectId={project.id}
                  name={project.name}
                  style={styles.projIcon}
                />
                <View style={styles.sessionText}>
                  <View style={styles.sessionTop}>
                    {att ? (
                      <Ionicons
                        name={
                          att.kind === "question"
                            ? "help-circle"
                            : "shield-half-outline"
                        }
                        size={13}
                        color={theme.warn}
                      />
                    ) : running ? (
                      <Spinner size={12} color={theme.accent} />
                    ) : null}
                    <Text numberOfLines={1} style={styles.sessionTitle}>
                      {thread.title || "Untitled"}
                    </Text>
                    <Text style={running ? styles.sessionElapsed : styles.sessionTime}>
                      {running && since != null
                        ? formatElapsed(now - since)
                        : relTime(Date.parse(thread.updatedAt))}
                    </Text>
                  </View>
                  <View style={styles.sessionSub}>
                    <Text style={styles.harnessTag}>
                      {HARNESS_LABELS[thread.harnessId]}
                    </Text>
                    <Text numberOfLines={1} style={styles.sessionMeta}>
                      {project.name} · {machine}
                    </Text>
                  </View>
                </View>
              </Pressable>
            );
          })}
          {hasMore ? (
            <Pressable
              onPress={() =>
                setVisibleCount((v) => Math.min(v + 20, 200))
              }
              accessibilityRole="button"
              accessibilityLabel="Load more sessions"
              style={({ pressed }) => [
                styles.loadMore,
                pressed && styles.rowPressed,
              ]}
            >
              <Text style={styles.loadMoreText}>Load more</Text>
            </Pressable>
          ) : null}
        </View>
      )}
    </View>
  );
}

function Section({
  title,
  items,
  isActive,
  onPress,
  collapsible,
}: {
  title: string;
  items: NavItem[];
  isActive: (path: string) => boolean;
  onPress: (path: string) => void;
  collapsible?: boolean;
}) {
  const [open, setOpen] = useState(!collapsible);
  return (
    <View style={styles.section}>
      {collapsible ? (
        <Pressable
          onPress={() => setOpen((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={`${title} section`}
          accessibilityState={{ expanded: open }}
          style={({ pressed }) => [
            styles.sectionHeader,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.sectionTitle}>{title}</Text>
          <Ionicons
            name={open ? "chevron-up" : "chevron-down"}
            size={14}
            color={theme.fgDim}
          />
        </Pressable>
      ) : (
        <Text style={styles.sectionTitle}>{title}</Text>
      )}
      {open ? (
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
      ) : null}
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
  projectsRow: { paddingBottom: 8 },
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
  sessionsHeader: { gap: 8, paddingBottom: 8 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.bg,
    minHeight: 38,
    marginHorizontal: 2,
  },
  searchInput: { flex: 1, color: theme.fg, fontSize: 12, paddingVertical: 8 },
  projIcon: { width: 26, height: 26, borderRadius: 6 },
  sessionCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: theme.radius,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.bgElevated,
  },
  sessionCardActive: {
    borderColor: theme.accent,
    backgroundColor: `${theme.accent}1f`,
  },
  sessionText: { flex: 1, gap: 3 },
  sessionTop: { flexDirection: "row", alignItems: "center", gap: 6 },
  sessionTitle: { color: theme.fg, fontSize: 13, flex: 1 },
  sessionSub: { flexDirection: "row", alignItems: "center", gap: 5 },
  harnessTag: {
    color: theme.fgDim,
    fontSize: 9,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.4,
    borderRadius: 3,
    paddingHorizontal: 4,
    paddingVertical: 1,
    backgroundColor: theme.bg,
    overflow: "hidden",
  },
  sessionMeta: { color: theme.fgDim, fontSize: 10, flex: 1 },
  sessionTime: { color: theme.fgDim, fontSize: 10 },
  sessionElapsed: {
    color: theme.accent,
    fontSize: 10,
    fontFamily: theme.mono,
  },
  loadMore: {
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.radius,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
  },
  loadMoreText: { color: theme.fgDim, fontSize: 12, fontWeight: "600" },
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
