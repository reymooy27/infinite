import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { HARNESS_IDS, type HarnessId } from "@infinite/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Text } from "@/components/Text";
import { ActivityIndicator, FlatList, KeyboardAvoidingView, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { ChatMessage } from "@/agent/ChatMessage";
import { Composer } from "@/agent/Composer";
import { FilePreviewSheet } from "@/agent/FilePreviewSheet";
import { HarnessChat } from "@/agent/HarnessChat";
import { ModelSheet } from "@/agent/ModelSheet";
import { markModelUsed } from "@/agent/modelPrefs";
import {
  collectSessionDiffs,
  formatElapsed,
  lastTurnDuration,
  turnStart,
  type OcMessageEntry,
  type OcModel,
  type OcTodo,
} from "@/agent/opencode";
import { clearBusySince, markBusySince, useBusySince } from "@/agent/busySince";
import { PermissionBar, QuestionBar } from "@/agent/Panels";
import { SessionDiffSheet } from "@/agent/SessionDiffSheet";
import { SessionSheet } from "@/agent/SessionSheet";
import { useAgent } from "@/agent/useAgent";
import { Screen } from "@/components/Screen";
import { ProjectAvatar } from "@/components/ProjectAvatar";
import { Spinner } from "@/components/Spinner";
import { useAppStore } from "@/stores/useAppStore";
import { theme } from "@/theme";

function PlanBar({ todos }: { todos: OcTodo[] }) {
  const [open, setOpen] = useState(false);
  const done = todos.filter((t) => t.status === "completed").length;
  return (
    <View style={styles.plan}>
      <Pressable style={styles.planHead} onPress={() => setOpen((o) => !o)}>
        <Ionicons name="list" size={14} color={theme.accent} />
        <Text style={styles.planTitle}>Plan</Text>
        <Text style={styles.planCount}>
          {done}/{todos.length}
        </Text>
        <Ionicons
          name={open ? "chevron-down" : "chevron-up"}
          size={14}
          color={theme.fgDim}
        />
      </Pressable>
      {open ? (
        <ScrollView style={styles.planList}>
          {todos.map((t, i) => (
            <View key={i} style={styles.planRow}>
              {t.status === "completed" ? (
                <Ionicons name="checkmark-circle" size={13} color={theme.ok} />
              ) : t.status === "in_progress" ? (
                <ActivityIndicator size="small" color={theme.accent} />
              ) : (
                <Ionicons name="ellipse-outline" size={13} color={theme.fgDim} />
              )}
              <Text
                style={[
                  styles.planItem,
                  t.status === "completed" && styles.planItemDone,
                ]}
              >
                {t.content}
              </Text>
            </View>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

function HarnessTabs({
  value,
  onChange,
}: {
  value: HarnessId;
  onChange: (h: HarnessId) => void;
}) {
  return (
    <View style={styles.harnessBar}>
      {HARNESS_IDS.map((h) => (
        <Pressable
          key={h}
          onPress={() => onChange(h)}
          style={[styles.harnessTab, value === h && styles.harnessTabActive]}
          accessibilityRole="button"
          accessibilityState={{ selected: value === h }}
        >
          <Text
            style={[styles.harnessTabText, value === h && styles.harnessTabTextActive]}
          >
            {h}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export default function AgentScreen() {
  const router = useRouter();
  const [harness, setHarness] = useState<HarnessId>("opencode");
  const [headerHeight, setHeaderHeight] = useState(0);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const project = useAppStore(
    (s) => s.projects.find((p) => p.id === s.activeProjectId) ?? null,
  );
  const activeConnectionId = useAppStore((s) => s.activeConnectionId);
  const fetchProjects = useAppStore((s) => s.fetchProjects);
  const requestedSessionId = useAppStore((s) => s.requestedSessionId);
  const clearRequestedSession = useAppStore((s) => s.clearRequestedSession);
  const connectionId = project?.connectionId ?? activeConnectionId ?? null;

  useEffect(() => {
    void fetchProjects();
  }, [fetchProjects]);

  const agent = useAgent(activeProjectId);
  const busySince = useBusySince();
  const [now, setNow] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const [filePath, setFilePath] = useState<string | null>(null);
  const [snack, setSnack] = useState<string | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const listRef = useRef<FlatList<OcMessageEntry>>(null);
  const atBottomRef = useRef(true);
  const snackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const threadData = useMemo(() => [...agent.messages].reverse(), [agent.messages]);

  const flash = (message: string) => {
    setSnack(message);
    if (snackTimer.current) clearTimeout(snackTimer.current);
    snackTimer.current = setTimeout(() => setSnack(null), 1800);
  };

  useEffect(() => {
    return () => {
      if (snackTimer.current) clearTimeout(snackTimer.current);
    };
  }, []);

  const activeTurnStart = useMemo(
    () => (agent.activeBusy ? turnStart(agent.messages) : undefined),
    [agent.activeBusy, agent.messages],
  );

  const lastDuration = useMemo(
    () => (agent.activeBusy ? undefined : lastTurnDuration(agent.messages)),
    [agent.activeBusy, agent.messages],
  );

  useEffect(() => {
    const sid = agent.activeSessionId;
    if (!sid) return;
    if (agent.activeBusy) markBusySince(sid, activeTurnStart);
    else clearBusySince(sid);
  }, [agent.activeSessionId, agent.activeBusy, activeTurnStart]);

  useEffect(() => {
    if (!requestedSessionId || !agent.running) return;
    if (agent.sessions.some((s) => s.id === requestedSessionId)) {
      agent.selectSession(requestedSessionId);
      clearRequestedSession();
    } else if (agent.sessions.length > 0) {
      clearRequestedSession();
    }
  }, [
    requestedSessionId,
    agent.running,
    agent.sessions,
    agent.selectSession,
    clearRequestedSession,
  ]);

  useEffect(() => {
    if (!agent.activeBusy) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [agent.activeBusy]);

  const since = agent.activeSessionId ? busySince[agent.activeSessionId] : undefined;
  const busyElapsed = now && since ? Math.max(0, now - since) : 0;

  const activeSession = agent.sessions.find((s) => s.id === agent.activeSessionId);
  const sessionDiffs = useMemo(
    () => collectSessionDiffs(agent.messages),
    [agent.messages],
  );

  const scrollToLatest = (animated = true) => {
    atBottomRef.current = true;
    setAtBottom(true);
    listRef.current?.scrollToOffset({ offset: 0, animated });
  };

  const onThreadScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const near = e.nativeEvent.contentOffset.y < 80;
    if (near !== atBottomRef.current) {
      atBottomRef.current = near;
      setAtBottom(near);
    }
  };

  useEffect(() => {
    atBottomRef.current = true;
    setAtBottom(true);
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [agent.activeSessionId]);

  const modelLabel =
    agent.selectedModel?.name ||
    agent.selectedModel?.modelID ||
    (agent.modelsLoading ? "loading…" : "model");

  const openFile = useCallback(
    (raw: string) => {
      let p = raw.trim();
      if (p.startsWith("file://")) p = decodeURIComponent(p.slice("file://".length));
      const root = project?.directory?.replace(/\/+$/, "") ?? "";
      if (root && p.startsWith(`${root}/`)) p = p.slice(root.length + 1);
      p = p.replace(/^\.\//, "");
      if (p) setFilePath(p);
    },
    [project?.directory],
  );

  const renderMessage = useCallback(
    ({ item }: { item: OcMessageEntry }) => (
      <ChatMessage entry={item} onOpenFile={openFile} />
    ),
    [openFile],
  );

  const toggleMode = () => {
    const next = agent.mode === "plan" ? "build" : "plan";
    agent.setMode(next);
    flash(`Mode: ${next}`);
  };

  const chooseModel = (m: OcModel) => {
    agent.chooseModel(m);
    void markModelUsed(m.label);
    flash(`Model: ${m.name || m.modelID}`);
  };

  const headerRight = (
    <View style={styles.headerActions}>
      <Pressable
        onPress={() => setDiffOpen(true)}
        hitSlop={10}
        accessibilityLabel="Changes"
        style={styles.iconBtn}
      >
        <Ionicons name="git-compare-outline" size={22} color={theme.fg} />
        {sessionDiffs.length > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>
              {sessionDiffs.length > 99 ? "99+" : sessionDiffs.length}
            </Text>
          </View>
        ) : null}
      </Pressable>
      <Pressable
        onPress={() => setSheetOpen(true)}
        hitSlop={10}
        accessibilityLabel="Sessions"
      >
        <Ionicons name="chatbubbles-outline" size={22} color={theme.fg} />
      </Pressable>
      <Pressable
        onPress={() => agent.newSession()}
        hitSlop={10}
        disabled={!agent.running}
        accessibilityLabel="New session"
      >
        <Ionicons
          name="add"
          size={25}
          color={agent.running ? theme.fg : theme.fgDim}
        />
      </Pressable>
    </View>
  );

  if (!activeProjectId) {
    return (
      <Screen title="Agent" subtitle="No project selected" right={headerRight}>
        <View style={styles.center}>
          <Text style={styles.dim}>Create or select a project first.</Text>
          <Pressable style={styles.outlineBtn} onPress={() => router.navigate("/projects")}>
            <Text style={styles.outlineText}>Open projects</Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  const booting = (agent.statusLoading || agent.starting) && !agent.running;

  return (
    <Screen
      title="Agent"
      subtitle={
        harness === "opencode"
          ? activeSession?.title || project?.name || "OpenCode"
          : harness
      }
      icon={
        project ? (
          <ProjectAvatar projectId={project.id} name={project.name} style={{ width: 22, height: 22, borderRadius: 6 }} />
        ) : undefined
      }
      right={harness === "opencode" ? headerRight : undefined}
      onHeaderHeight={setHeaderHeight}
    >
      <HarnessTabs value={harness} onChange={setHarness} />
      {harness === "opencode" ? (
        <KeyboardAvoidingView
          style={styles.root}
          behavior="padding"
          keyboardVerticalOffset={headerHeight}
        >
        {booting ? (
          <View style={styles.center}>
            <ActivityIndicator color={theme.accent} />
            <Text style={styles.dim}>Loading…</Text>
          </View>
        ) : !agent.running && !agent.activeSessionId ? (
          <View style={styles.center}>
            <Text style={styles.dim}>
              {agent.error || "OpenCode is not running."}
            </Text>
            <Pressable style={styles.outlineBtn} onPress={() => void agent.startServer()}>
              <Text style={styles.outlineText}>Start server</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.threadWrap}>
            <FlatList
              ref={listRef}
              style={styles.threadList}
              inverted
              data={threadData}
              keyExtractor={(m) => m.info.id}
              renderItem={renderMessage}
              contentContainerStyle={styles.thread}
              keyboardShouldPersistTaps="handled"
              scrollEventThrottle={16}
              onScroll={onThreadScroll}
              initialNumToRender={8}
              maxToRenderPerBatch={8}
              windowSize={11}
              updateCellsBatchingPeriod={50}
              removeClippedSubviews
              ListEmptyComponent={
                <View style={styles.center}>
                  {agent.loadingHistory ? (
                    <ActivityIndicator color={theme.fgDim} />
                  ) : (
                    <Text style={styles.dim}>
                      {agent.activeSessionId
                        ? "New session — type a message below to start."
                        : "No session yet — send a message to create one."}
                    </Text>
                  )}
                </View>
              }
              ListHeaderComponent={
                agent.activeBusy ? (
                  <View style={styles.working}>
                    <Spinner size={13} color={theme.fgDim} />
                    <Text style={styles.workingText}>
                      {agent.aborting ? "stopping…" : agent.sending ? "thinking…" : "working…"}
                    </Text>
                    <Text style={styles.workingElapsed}>
                      {formatElapsed(busyElapsed)}
                    </Text>
                  </View>
                ) : lastDuration != null ? (
                  <View style={styles.working}>
                    <Text style={styles.workingDone}>
                      done in {formatElapsed(lastDuration)}
                    </Text>
                  </View>
                ) : undefined
              }
            />
            {!atBottom ? (
              <Pressable
                style={styles.jump}
                onPress={() => scrollToLatest()}
                accessibilityLabel="Scroll to latest"
              >
                <Ionicons name="arrow-down" size={18} color={theme.fg} />
              </Pressable>
            ) : null}
          </View>
        )}

        {agent.question ? (
          <QuestionBar
            key={agent.question.requestID}
            question={agent.question}
            onAnswer={(answers) => void agent.replyQuestion(answers)}
            onClose={agent.dismissQuestion}
          />
        ) : null}

        {agent.todos.length > 0 ? <PlanBar todos={agent.todos} /> : null}

        {agent.error && agent.running ? (
          <View style={styles.errorRow}>
            <Text style={styles.error}>{agent.error}</Text>
            <Pressable
              onPress={() => void agent.refresh()}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Refresh"
              style={styles.refreshBtn}
            >
              <Ionicons name="refresh" size={14} color={theme.fg} />
            </Pressable>
          </View>
        ) : null}

        {agent.permission ? (
          <PermissionBar
            permission={agent.permission}
            onReply={(reply) => void agent.replyPermission(reply)}
          />
        ) : null}

        <Composer
          mode={agent.mode}
          onToggleMode={toggleMode}
          modelLabel={modelLabel}
          modelsLoading={agent.modelsLoading}
          running={agent.running}
          onOpenModel={() => setModelOpen(true)}
          busy={agent.activeBusy}
          sending={agent.sending}
          aborting={agent.aborting}
          compacting={agent.activeCompacting}
          context={agent.context}
          onCompact={() => void agent.compact()}
          onSend={(text, parts) => {
            scrollToLatest();
            void agent.send(text, parts);
          }}
          onStop={() => void agent.stop()}
          findFiles={agent.findFiles}
          directory={project?.directory ?? null}
          commands={agent.commands}
          snack={snack}
        />
      </KeyboardAvoidingView>
      ) : (
        <HarnessChat key={harness} projectId={activeProjectId} harnessId={harness} />
      )}

      <SessionSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        sessions={agent.sessions}
        busy={agent.sessionBusy}
        activeId={agent.activeSessionId}
        loading={agent.sessionsLoading}
        hits={agent.searchHits}
        searching={agent.searchLoading}
        onSearch={agent.searchSessions}
        onSelect={(id) => {
          setSheetOpen(false);
          agent.selectSession(id);
        }}
        onNew={() => {
          setSheetOpen(false);
          agent.newSession();
        }}
        onDelete={(id) => void agent.deleteSession(id)}
      />

      <ModelSheet
        visible={modelOpen}
        onClose={() => setModelOpen(false)}
        models={agent.models}
        loading={agent.modelsLoading}
        selected={agent.selectedModel}
        selectedVariant={agent.selectedVariant}
        onSelect={chooseModel}
        onSelectVariant={(variant) => {
          agent.chooseVariant(variant);
          flash(variant ? `Variant: ${variant}` : "Variant: default");
        }}
      />

      <SessionDiffSheet
        visible={diffOpen}
        onClose={() => setDiffOpen(false)}
        diffs={sessionDiffs}
      />

      <FilePreviewSheet
        visible={filePath !== null}
        onClose={() => setFilePath(null)}
        projectId={activeProjectId}
        connectionId={connectionId}
        path={filePath}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  harnessBar: {
    flexDirection: "row",
    gap: 4,
    paddingHorizontal: theme.pad,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border,
  },
  harnessTab: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  harnessTabActive: { backgroundColor: theme.bgElevated },
  harnessTabText: { color: theme.fgDim, fontSize: 11 },
  harnessTabTextActive: { color: theme.fg },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 15 },
  iconBtn: { position: "relative" },
  badge: {
    position: "absolute",
    top: -5,
    right: -7,
    minWidth: 15,
    height: 15,
    borderRadius: 8,
    paddingHorizontal: 3,
    backgroundColor: theme.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { color: theme.onPrimary, fontSize: 9, fontWeight: "700" },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    padding: 24,
  },
  dim: { color: theme.fgDim, fontSize: 13, textAlign: "center" },
  threadWrap: { flex: 1 },
  threadList: { flex: 1 },
  thread: { paddingHorizontal: theme.pad, paddingVertical: 12, gap: 14, flexGrow: 1 },
  jump: {
    position: "absolute",
    right: theme.pad,
    bottom: 12,
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.bgElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
  },
  working: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 },
  workingText: { color: theme.fgDim, fontSize: 12 },
  workingElapsed: { color: theme.accent, fontSize: 11, fontFamily: theme.mono },
  workingDone: { color: theme.fgDim, fontSize: 11 },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: theme.pad,
    paddingBottom: 6,
  },
  error: { color: theme.danger, fontSize: 12, flex: 1 },
  refreshBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.radius,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.bgElevated,
  },
  plan: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    backgroundColor: theme.bgAlt,
  },
  planHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: theme.pad,
    paddingVertical: 8,
  },
  planTitle: {
    color: theme.fgDim,
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  planCount: { color: theme.fgDim, fontSize: 11, marginLeft: "auto" },
  planList: { maxHeight: 160, paddingHorizontal: theme.pad, paddingBottom: 8 },
  planRow: { flexDirection: "row", alignItems: "flex-start", gap: 8, paddingVertical: 3 },
  planItem: { color: theme.fg, fontSize: 12, flex: 1, lineHeight: 17 },
  planItemDone: { color: theme.fgDim, textDecorationLine: "line-through" },
  outlineBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: theme.radius,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
  },
  outlineText: { color: theme.fg, fontSize: 13 },
});