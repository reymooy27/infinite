import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import { Text } from "@/components/Text";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Screen } from "@/components/Screen";
import { useAppStore } from "@/stores/useAppStore";
import { useSettingsStore } from "@/stores/useSettingsStore";
import { theme } from "@/theme";
import {
  TerminalView,
  type TerminalViewHandle,
} from "@/terminal/TerminalView";

interface TerminalTab {
  id: string;
  label: string;
}

const FIRST_TAB: TerminalTab = { id: "tab-1", label: "Terminal 1" };
const nextTabId = () => `tab-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
const storageKey = (connectionId: number) =>
  `infinite.terminalTabs.${connectionId}`;

export default function TerminalScreen() {
  const project = useAppStore(
    (s) => s.projects.find((p) => p.id === s.activeProjectId) ?? null,
  );
  const connections = useAppStore((s) => s.connections);
  const activeConnectionId = useAppStore((s) => s.activeConnectionId);
  const connection =
    (project?.connectionId != null
      ? connections.find((c) => c.id === project.connectionId)
      : undefined) ??
    connections.find((c) => c.id === activeConnectionId) ??
    connections[0] ??
    null;
  const fetchConnections = useAppStore((s) => s.fetchConnections);
  const fetchProjects = useAppStore((s) => s.fetchProjects);
  const autoTmux = useSettingsStore((s) => s.autoTmux);
  const showShortcuts = useSettingsStore((s) => s.showTerminalShortcuts);

  useEffect(() => {
    void fetchConnections();
    void fetchProjects();
  }, [fetchConnections, fetchProjects]);

  const connectionId = connection?.id ?? null;
  const [tabs, setTabs] = useState<TerminalTab[]>([FIRST_TAB]);
  const [activeId, setActiveId] = useState(FIRST_TAB.id);
  const [hydrated, setHydrated] = useState(false);
  const paneRefs = useRef<Record<string, TerminalViewHandle | null>>({});

  useEffect(() => {
    if (connectionId == null) return;
    let alive = true;
    setHydrated(false);
    setTabs([FIRST_TAB]);
    setActiveId(FIRST_TAB.id);
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(storageKey(connectionId));
        if (!alive || !raw) return;
        const saved = JSON.parse(raw) as {
          tabs?: TerminalTab[];
          activeId?: string;
        };
        if (Array.isArray(saved.tabs) && saved.tabs.length > 0) {
          setTabs(saved.tabs);
          setActiveId(
            saved.tabs.some((t) => t.id === saved.activeId)
              ? (saved.activeId as string)
              : saved.tabs[0].id,
          );
        }
      } catch {}
      if (alive) setHydrated(true);
    })();
    return () => {
      alive = false;
    };
  }, [connectionId]);

  useEffect(() => {
    if (!hydrated || connectionId == null) return;
    void AsyncStorage.setItem(
      storageKey(connectionId),
      JSON.stringify({ tabs, activeId }),
    );
  }, [hydrated, connectionId, tabs, activeId]);

  if (!connection) {
    return (
      <Screen title="Terminal" subtitle="No SSH connection">
        <View style={styles.empty}>
          <Text style={styles.dim}>Add an SSH connection first.</Text>
        </View>
      </Screen>
    );
  }

  const addTab = () => {
    const id = nextTabId();
    setTabs((prev) => [...prev, { id, label: `Terminal ${prev.length + 1}` }]);
    setActiveId(id);
  };

  const send = (data: string) => {
    paneRefs.current[activeId]?.write(data);
  };

  const sendTmux = (key: string) => {
    send("\x02");
    setTimeout(() => send(key), 80);
  };

  const closeTab = (id: string) => {
    if (tabs.length <= 1) return;
    paneRefs.current[id]?.cleanup();
    delete paneRefs.current[id];
    const next = tabs.filter((t) => t.id !== id);
    setTabs(next);
    if (activeId === id) setActiveId(next[next.length - 1].id);
  };

  return (
    <Screen title="Terminal" subtitle={connection.name}>
      <View style={styles.root}>
        <View style={styles.tabBar}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabScroll}
          >
            {tabs.map((tab) => {
              const active = tab.id === activeId;
              return (
                <Pressable
                  key={tab.id}
                  onPress={() => setActiveId(tab.id)}
                  accessibilityRole="tab"
                  accessibilityLabel={tab.label}
                  accessibilityState={{ selected: active }}
                  style={[styles.tab, active && styles.tabActive]}
                >
                  <Text
                    style={[styles.tabText, active && styles.tabTextActive]}
                    numberOfLines={1}
                  >
                    {tab.label}
                  </Text>
                  {tabs.length > 1 ? (
                    <Pressable
                      onPress={() => closeTab(tab.id)}
                      hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel={`Close ${tab.label}`}
                    >
                      <Ionicons name="close" size={14} color={theme.fgDim} />
                    </Pressable>
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>
          <Pressable
            onPress={addTab}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="New terminal tab"
            style={styles.addBtn}
          >
            <Ionicons name="add" size={20} color={theme.accent} />
          </Pressable>
        </View>

        {showShortcuts ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            style={styles.keyBarScroll}
            contentContainerStyle={styles.keyBar}
          >
            {[
              { label: "Esc", data: "\x1b" },
              { label: "Tab", data: "\t" },
              { label: "^C", data: "\x03" },
              { label: "^D", data: "\x04" },
              { label: "←", data: "\x1b[D" },
              { label: "↑", data: "\x1b[A" },
              { label: "↓", data: "\x1b[B" },
              { label: "→", data: "\x1b[C" },
            ].map((k) => (
              <Pressable
                key={k.label}
                onPress={() => send(k.data)}
                accessibilityRole="button"
                accessibilityLabel={`Send ${k.label}`}
                style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}
              >
                <Text style={styles.keyText}>{k.label}</Text>
              </Pressable>
            ))}
            <View style={styles.keyDivider} />
            {[
              { label: "n", key: "n", title: "Next window" },
              { label: "p", key: "p", title: "Previous window" },
              { label: "c", key: "c", title: "New window" },
              { label: "d", key: "d", title: "Detach" },
            ].map((k) => (
              <Pressable
                key={k.key}
                onPress={() => sendTmux(k.key)}
                accessibilityRole="button"
                accessibilityLabel={`tmux ${k.title}`}
                style={({ pressed }) => [
                  styles.key,
                  styles.keyTmux,
                  pressed && styles.keyPressed,
                ]}
              >
                <Text style={styles.keyText}>{k.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}

        <View style={styles.panes}>
          {tabs.map((tab) => (
            <View
              key={tab.id}
              style={[StyleSheet.absoluteFill, tab.id !== activeId && styles.hidden]}
            >
              <TerminalView
                ref={(handle) => {
                  paneRefs.current[tab.id] = handle;
                }}
                connectionId={connection.id}
                tabId={tab.id}
                directory={project?.directory ?? undefined}
                projectId={project?.id}
                useTmux={autoTmux}
              />
            </View>
          ))}
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  tabBar: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border,
    backgroundColor: theme.bgAlt,
  },
  tabScroll: { alignItems: "center", paddingHorizontal: 6, gap: 6 },
  tab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    minHeight: 40,
    borderRadius: 8,
    maxWidth: 160,
  },
  tabActive: { backgroundColor: theme.bgElevated },
  tabText: { color: theme.fgDim, fontSize: 12, flexShrink: 1 },
  tabTextActive: { color: theme.fg, fontWeight: "600" },
  addBtn: {
    paddingHorizontal: 14,
    minHeight: 44,
    justifyContent: "center",
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: theme.border,
  },
  keyBarScroll: { flexGrow: 0, flexShrink: 0, maxHeight: 52 },
  keyBar: {
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border,
    backgroundColor: theme.bgAlt,
  },
  key: {
    minWidth: 38,
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.bgElevated,
    alignItems: "center",
    justifyContent: "center",
  },
  keyTmux: { borderColor: theme.accent },
  keyPressed: { opacity: 0.6 },
  keyText: { color: theme.fg, fontSize: 12, fontFamily: theme.mono },
  keyDivider: {
    width: StyleSheet.hairlineWidth,
    height: 22,
    backgroundColor: theme.border,
    marginHorizontal: 2,
  },
  panes: { flex: 1, position: "relative" },
  hidden: { display: "none" },
  empty: { flex: 1, alignItems: "center", justifyContent: "center" },
  dim: { color: theme.fgDim },
});
