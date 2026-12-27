import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import {
  HARNESS_CAPABILITIES,
  HARNESS_IDS,
  HARNESS_LABELS,
  HARNESS_PROTOCOLS,
  HARNESS_STATIC_MODELS,
  type AgentThread,
  type HarnessId,
  type HarnessModel,
} from "@infinite/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Text } from "@/components/Text";
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { ChatMessage } from "@/agent/ChatMessage";
import { Composer } from "@/agent/Composer";
import {
  attachmentParts,
  MAX_ATTACH,
  pickAttachments,
  type DraftAttachment,
} from "@/agent/attachments";
import { FilePreviewSheet } from "@/agent/FilePreviewSheet";
import { ModelSheet } from "@/agent/ModelSheet";
import { getHarnessModel, markModelUsed, setHarnessModel } from "@/agent/modelPrefs";
import {
  collectSessionDiffs,
  formatElapsed,
  lastTurnDuration,
  relTime,
  turnStart,
  type OcMessageEntry,
  type OcModel,
  type OcPart,
  type OcTodo,
  type OcFilePart,
} from "@/agent/opencode";
import { clearBusySince, markBusySince, useBusySince } from "@/agent/busySince";
import { PermissionBar, QuestionBar } from "@/agent/Panels";
import { SessionDiffSheet } from "@/agent/SessionDiffSheet";
import { SessionSheet } from "@/agent/SessionSheet";
import { useAgent } from "@/agent/useAgent";
import { useThreads } from "@/agent/useThreads";
import { Screen } from "@/components/Screen";
import { Sheet } from "@/components/Sheet";
import { ProjectAvatar } from "@/components/ProjectAvatar";
import { TaskSwitcher } from "@/components/TaskSwitcher";
import { Spinner } from "@/components/Spinner";
import { selectProjectConnectionId, useAppStore } from "@/stores/useAppStore";
import { threadsApi } from "@/api/endpoints";
import { getPref, setPref } from "@/lib/prefs";
import { theme } from "@/theme";

const noFindFiles = async () => [];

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

export default function AgentScreen() {
  const router = useRouter();
  const [harness, setHarness] = useState<HarnessId>("opencode");
  const [draftHarness, setDraftHarness] = useState<HarnessId>("opencode");
  const [draftModel, setDraftModel] = useState<HarnessModel | null>(null);
  const [headerHeight, setHeaderHeight] = useState(0);
  const harnessReadyRef = useRef(false);
  const openingHarnessRef = useRef(false);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const project = useAppStore(
    (s) => s.projects.find((p) => p.id === s.activeProjectId) ?? null,
  );
  const activeTask = useAppStore(
    (s) => s.tasks.find((t) => t.id === s.activeTaskId) ?? null,
  );
  const scopeId = activeTask?.id ?? activeProjectId;
  const directory = activeTask?.directory ?? project?.directory ?? null;
  const connections = useAppStore((s) => s.connections);
  const fetchProjects = useAppStore((s) => s.fetchProjects);
  const requestedSessionId = useAppStore((s) => s.requestedSessionId);
  const clearRequestedSession = useAppStore((s) => s.clearRequestedSession);
  const requestedThreadId = useAppStore((s) => s.requestedThreadId);
  const clearRequestedThread = useAppStore((s) => s.clearRequestedThread);
  const setActiveAgentKey = useAppStore((s) => s.setActiveAgentKey);
  const connectionId = useMemo(
    () => selectProjectConnectionId(project, connections),
    [project, connections],
  );

  useEffect(() => {
    void fetchProjects();
  }, [fetchProjects]);

  useEffect(() => {
    let live = true;
    void getPref<HarnessId>("agent-harness", "opencode").then((saved) => {
      if (!live) return;
      harnessReadyRef.current = true;
      if (HARNESS_IDS.includes(saved)) {
        setHarness(saved);
        setDraftHarness(saved);
      }
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!harnessReadyRef.current) return;
    void setPref("agent-harness", harness);
  }, [harness]);

  const agent = useAgent(scopeId);
  const isProxy = HARNESS_PROTOCOLS[harness] === "proxy";
  const caps = HARNESS_CAPABILITIES[harness];
  const [harnessModel, setHarnessModelState] = useState<HarnessModel | null>(null);
  const threadsState = useThreads(scopeId);

  const openThreadEntry = (thread: AgentThread) => {
    if (HARNESS_PROTOCOLS[thread.harnessId] === "proxy" && thread.providerSessionId) {
      setHarness(thread.harnessId);
      setDraftHarness(thread.harnessId);
      setDraftModel(null);
      agent.selectSession(thread.providerSessionId);
      return;
    }
    openingHarnessRef.current = thread.harnessId !== harness;
    setHarness(thread.harnessId);
    setDraftHarness(thread.harnessId);
    setDraftModel(null);
    const list = HARNESS_STATIC_MODELS[thread.harnessId];
    const match = thread.modelLabel
      ? list.find(
          (m) =>
            m.label === thread.modelLabel ||
            m.modelID === thread.modelLabel ||
            m.name === thread.modelLabel,
        )
      : undefined;
    setHarnessModelState(match ?? list.find((m) => m.isDefault) ?? list[0] ?? null);
    void threadsState.open(thread.id);
  };

  useEffect(() => {
    if (!harnessReadyRef.current) return;
    if (openingHarnessRef.current) {
      openingHarnessRef.current = false;
      return;
    }
    threadsState.clear();
  }, [harness, threadsState.clear]);

  useEffect(() => {
    if (isProxy) {
      setHarnessModelState(null);
      return;
    }
    if (draftModel && draftModel.harnessId === harness) {
      setHarnessModelState(draftModel);
      return;
    }
    let live = true;
    const list = HARNESS_STATIC_MODELS[harness];
    void getHarnessModel(harness).then((saved) => {
      if (!live) return;
      setHarnessModelState(
        (saved && list.find((m) => m.label === saved.label)) ||
          list.find((m) => m.isDefault) ||
          list[0] ||
          null,
      );
    });
    return () => {
      live = false;
    };
  }, [harness, isProxy, draftModel]);

  useEffect(() => {
    if (!isProxy) return;
    void threadsState.refresh();
  }, [isProxy, agent.activeSessionId, agent.activeBusy, threadsState.refresh]);

  const busySince = useBusySince();
  const [now, setNow] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [checkpointOpen, setCheckpointOpen] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const [filePath, setFilePath] = useState<string | null>(null);
  const [snack, setSnack] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const [atBottom, setAtBottom] = useState(true);
  const listRef = useRef<FlatList<OcMessageEntry>>(null);
  const atBottomRef = useRef(true);
  const snackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSendRef = useRef<{
    text: string;
    parts: OcFilePart[];
    attachments: DraftAttachment[];
  } | null>(null);
  const activeThread = threadsState.threads.find((t) => t.id === threadsState.activeId) ?? null;
  const shownMessages = useMemo(
    () =>
      isProxy
        ? agent.pending
          ? [...agent.messages, agent.pending]
          : agent.messages
        : threadsState.messages,
    [isProxy, agent.messages, agent.pending, threadsState.messages],
  );
  const turnActivity = useMemo(() => {
    const map = new Map<string, OcPart[]>();
    let lastAssistant: OcMessageEntry | null = null;
    let parts: OcPart[] = [];
    const flush = () => {
      if (lastAssistant && parts.length > 0) map.set(lastAssistant.info.id, parts);
      lastAssistant = null;
      parts = [];
    };
    for (const m of shownMessages) {
      if (m.info.role === "user") {
        flush();
        continue;
      }
      lastAssistant = m;
      for (const p of m.parts) {
        if (p.type === "reasoning" || p.type === "tool") parts.push(p);
      }
    }
    flush();
    return map;
  }, [shownMessages]);
  const shownBusy = isProxy
    ? agent.activeBusy || agent.pending !== null
    : threadsState.busy;
  const shownError = isProxy ? agent.error : threadsState.error;
  const shownPermission = isProxy ? agent.permission : threadsState.permission;
  const activeQuestion = isProxy ? agent.question : threadsState.question;
  const shownModelLabel =
    draftHarness !== harness
      ? `${HARNESS_LABELS[draftHarness]} →`
      : isProxy
        ? agent.selectedModel?.name ||
          agent.selectedModel?.modelID ||
          (agent.modelsLoading ? "loading…" : "model")
        : harnessModel?.name || harnessModel?.modelID || "model";
  const threadData = useMemo(() => [...shownMessages].reverse(), [shownMessages]);

  const flash = useCallback((message: string) => {
    setSnack(message);
    if (snackTimer.current) clearTimeout(snackTimer.current);
    snackTimer.current = setTimeout(() => setSnack(null), 1800);
  }, []);

  useEffect(() => {
    return () => {
      if (snackTimer.current) clearTimeout(snackTimer.current);
    };
  }, []);

  const activeTurnStart = useMemo(
    () => (shownBusy ? turnStart(shownMessages) : undefined),
    [shownBusy, shownMessages],
  );

  const lastDuration = useMemo(
    () => (shownBusy ? undefined : lastTurnDuration(agent.messages)),
    [shownBusy, agent.messages],
  );

  useEffect(() => {
    if (!activeProjectId) {
      setActiveAgentKey(null);
      return;
    }
    const sessionThread =
      isProxy && agent.activeSessionId
        ? threadsState.threads.find(
            (t) =>
              HARNESS_PROTOCOLS[t.harnessId] === "proxy" &&
              t.providerSessionId === agent.activeSessionId,
          )
        : undefined;
    const threadId = activeThread?.id ?? sessionThread?.id ?? null;
    setActiveAgentKey(
      threadId ? `${activeProjectId}:${threadId}` : null,
    );
  }, [
    activeProjectId,
    activeThread?.id,
    isProxy,
    agent.activeSessionId,
    threadsState.threads,
    setActiveAgentKey,
  ]);

  useEffect(() => {
    const sid = agent.activeSessionId;
    if (!sid) return;
    if (shownBusy) markBusySince(sid, activeTurnStart);
    else clearBusySince(sid);
  }, [agent.activeSessionId, shownBusy, activeTurnStart]);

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
    if (!requestedThreadId) return;
    const existing = threadsState.threads.find((t) => t.id === requestedThreadId);
    if (existing) {
      clearRequestedThread();
      openThreadEntry(existing);
      return;
    }
    threadsApi
      .get(requestedThreadId)
      .then((thread) => {
        if (useAppStore.getState().requestedThreadId !== requestedThreadId) return;
        clearRequestedThread();
        openThreadEntry(thread);
      })
      .catch(() => {
        if (useAppStore.getState().requestedThreadId === requestedThreadId) {
          clearRequestedThread();
        }
      });
  }, [requestedThreadId, threadsState.threads]);

  useEffect(() => {
    if (!shownBusy) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [shownBusy]);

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

  const openFile = useCallback(
    (raw: string) => {
      let p = raw.trim();
      if (p.startsWith("file://")) p = decodeURIComponent(p.slice("file://".length));
      const root = directory?.replace(/\/+$/, "") ?? "";
      if (root && p.startsWith(`${root}/`)) p = p.slice(root.length + 1);
      p = p.replace(/^\.\//, "");
      if (p) setFilePath(p);
    },
    [directory],
  );

  const renderMessage = useCallback(
    ({ item }: { item: OcMessageEntry }) => {
      const isAssistant = item.info.role !== "user";
      const activityParts = turnActivity.get(item.info.id);
      const hasContent = item.parts.some(
        (p) =>
          (p.type === "text" && p.text) ||
          p.type === "file" ||
          p.type === "compaction",
      );
      if (isAssistant && !activityParts && !hasContent && !item.info.error) {
        return null;
      }
      return (
        <ChatMessage
          entry={item}
          onOpenFile={openFile}
          activityParts={activityParts}
          hideActivity={isAssistant && !activityParts}
        />
      );
    },
    [openFile, turnActivity],
  );

  const toggleMode = useCallback(() => {
    const next = agent.mode === "plan" ? "build" : "plan";
    agent.setMode(next);
    flash(`Mode: ${next}`);
  }, [agent.mode, agent.setMode, flash]);

  const chooseModel = (m: OcModel) => {
    agent.chooseModel(m);
    void markModelUsed(m.label);
    flash(`Model: ${m.name || m.modelID}`);
  };

  const selectHarnessDraft = (h: HarnessId) => {
    if (h === harness) {
      setDraftHarness(harness);
      return;
    }
    setDraftHarness(h);
    setDraftModel(null);
  };

  const resolvedHarnessModel =
    draftModel?.harnessId === harness
      ? draftModel
      : harnessModel?.harnessId === harness
        ? harnessModel
        : null;

  const deliver = (
    text: string,
    parts: OcFilePart[],
    files: DraftAttachment[] = [],
  ) => {
    scrollToLatest();
    if (isProxy) {
      void agent.send(text, [...parts, ...attachmentParts(files)]);
      return;
    }
    void (async () => {
      const thread =
        activeThread && activeThread.harnessId === harness
          ? activeThread
          : await threadsState.create(harness, resolvedHarnessModel?.label ?? null);
      if (thread) {
        threadsState.run(thread.id, text, {
          model: resolvedHarnessModel?.modelID ?? null,
          mode: agent.mode,
          attachments: files,
        });
      }
    })();
  };

  const send = (text: string, parts: OcFilePart[], files: DraftAttachment[] = []) => {
    setAttachments([]);
    if (draftHarness !== harness) {
      pendingSendRef.current = { text, parts, attachments: files };
      setHarness(draftHarness);
      return;
    }
    deliver(text, parts, files);
  };
  const sendRef = useRef(send);
  sendRef.current = send;
  const handleSend = useCallback((text: string, parts: OcFilePart[]) => {
    sendRef.current(text, parts);
  }, []);

  const pickFiles = useCallback(async () => {
    const { files, error } = await pickAttachments(
      MAX_ATTACH - attachments.length,
    );
    if (error) flash(error);
    if (files.length > 0) setAttachments((prev) => [...prev, ...files]);
  }, [attachments.length, flash]);
  const handlePickAttachments = useCallback(
    () => void pickFiles(),
    [pickFiles],
  );
  const handleRemoveAttachment = useCallback((i: number) => {
    setAttachments((prev) => prev.filter((_, idx) => idx !== i));
  }, []);
  const handleOpenModel = useCallback(() => {
    if (isProxy && !agent.running && agent.models.length === 0) {
      void agent.startServer();
    }
    setModelOpen(true);
  }, [isProxy, agent.running, agent.models.length, agent.startServer]);
  const handleCompact = useCallback(() => {
    if (isProxy) void agent.compact();
    else void threadsState.compact();
  }, [isProxy, agent.compact, threadsState.compact]);
  const handleStop = useCallback(() => {
    if (isProxy) void agent.stop();
    else threadsState.stop();
  }, [isProxy, agent.stop, threadsState.stop]);

  useEffect(() => {
    if (!pendingSendRef.current || harness !== draftHarness) return;
    if (!isProxy && !resolvedHarnessModel) return;
    const pending = pendingSendRef.current;
    pendingSendRef.current = null;
    deliver(pending.text, pending.parts, pending.attachments);
  }, [harness, draftHarness, isProxy, resolvedHarnessModel]);

  const newThread = async () => {
    if (isProxy) {
      agent.newSession();
      return;
    }
    threadsState.clear();
  };

  const renameThread = async (id: string, title: string) => {
    const thread = threadsState.threads.find(
      (t) => t.id === id || t.providerSessionId === id,
    );
    if (!thread) {
      flash("Rename unavailable for this session");
      return;
    }
    if (await threadsState.rename(id, title)) flash("Session renamed");
  };

  const deleteThread = async (id: string) => {
    const t = threadsState.threads.find((x) => x.id === id);
    if (!t) {
      if (isProxy) void agent.deleteSession(id);
      return;
    }
    if (HARNESS_PROTOCOLS[t.harnessId] === "proxy" && t.providerSessionId) {
      void agent.deleteSession(t.providerSessionId);
    }
    await threadsState.remove(id);
  };

  const threadBusyMap = useMemo(() => {
    const out: Record<string, boolean> = {};
    for (const t of threadsState.threads) {
      out[t.id] =
        t.status === "running" ||
        (HARNESS_PROTOCOLS[t.harnessId] === "proxy" && t.providerSessionId
          ? !!agent.sessionBusy[t.providerSessionId]
          : false);
    }
    return out;
  }, [threadsState.threads, agent.sessionBusy]);

  const threadSessions = useMemo(
    () =>
      threadsState.threads.map((t) => ({
        id: t.id,
        title: t.title,
        time: {
          created: Date.parse(t.createdAt),
          updated: Date.parse(t.updatedAt),
        },
      })),
    [threadsState.threads],
  );

  const headerRight = (
    <View style={styles.headerActions}>
      <TaskSwitcher />
      {isProxy ? (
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
      ) : null}
      {!isProxy && activeThread && threadsState.checkpoints.length > 0 ? (
        <Pressable
          onPress={() => {
            setCheckpointOpen(true);
            void threadsState.refreshCheckpoints();
          }}
          hitSlop={10}
          accessibilityLabel="Checkpoints"
          style={styles.iconBtn}
        >
          <Ionicons name="time-outline" size={22} color={theme.fg} />
          <View style={styles.badge}>
            <Text style={styles.badgeText}>
              {threadsState.checkpoints.length > 99
                ? "99+"
                : threadsState.checkpoints.length}
            </Text>
          </View>
        </Pressable>
      ) : null}
      <Pressable
        onPress={() => setSheetOpen(true)}
        hitSlop={10}
        accessibilityLabel="Sessions"
      >
        <Ionicons name="chatbubbles-outline" size={22} color={theme.fg} />
      </Pressable>
      <Pressable
        onPress={() => void newThread()}
        hitSlop={10}
        accessibilityLabel="New session"
      >
        <Ionicons name="add" size={25} color={theme.fg} />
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

  const booting =
    (agent.statusLoading || agent.starting) && !agent.running && !agent.pending;

  return (
    <Screen
      title={activeThread?.title || activeSession?.title || "New session"}
      subtitle={project?.name ?? HARNESS_LABELS[harness]}
      icon={
        project ? (
          <ProjectAvatar projectId={project.id} name={project.name} style={{ width: 22, height: 22, borderRadius: 6 }} />
        ) : undefined
      }
      right={headerRight}
      onHeaderHeight={setHeaderHeight}
    >
      <KeyboardAvoidingView
        style={styles.root}
        behavior="padding"
        keyboardVerticalOffset={headerHeight}
      >
        {isProxy && booting ? (
          <View style={styles.center}>
            <ActivityIndicator color={theme.accent} />
            <Text style={styles.dim}>Loading…</Text>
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
              ListEmptyComponent={
                <View style={styles.center}>
                  {isProxy ? (
                    agent.loadingHistory ? (
                      <ActivityIndicator color={theme.fgDim} />
                    ) : (
                      <Text style={styles.dim}>
                        {agent.activeSessionId
                          ? "New session — type a message below to start."
                          : "No session yet — send a message to create one."}
                      </Text>
                    )
                  ) : (
                    <Text style={styles.dim}>
                      Message {HARNESS_LABELS[harness]} — pick a model, then type below.
                    </Text>
                  )}
                </View>
              }
              ListHeaderComponent={
                shownBusy ? (
                  <View style={styles.working}>
                    <Spinner size={13} color={theme.fgDim} />
                    <Text style={styles.workingText}>
                      {isProxy
                        ? agent.aborting
                          ? "stopping…"
                          : agent.sending
                            ? "thinking…"
                            : "working…"
                        : "working…"}
                    </Text>
                    {isProxy ? (
                      <Text style={styles.workingElapsed}>
                        {formatElapsed(busyElapsed)}
                      </Text>
                    ) : null}
                  </View>
                ) : isProxy && lastDuration != null ? (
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

        {activeQuestion ? (
          <QuestionBar
            key={activeQuestion.requestID}
            question={activeQuestion}
            onAnswer={(answers) =>
              isProxy
                ? void agent.replyQuestion(answers)
                : void threadsState.replyQuestion(answers)
            }
            onClose={
              isProxy ? agent.dismissQuestion : threadsState.dismissQuestion
            }
          />
        ) : null}

        {isProxy && agent.todos.length > 0 ? <PlanBar todos={agent.todos} /> : null}

        {shownError ? (
          <View style={styles.errorRow}>
            <Text style={styles.error}>{shownError}</Text>
            {isProxy ? (
              <Pressable
                onPress={() => void agent.refresh()}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Refresh"
                style={styles.refreshBtn}
              >
                <Ionicons name="refresh" size={14} color={theme.fg} />
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {shownPermission ? (
          <PermissionBar
            permission={shownPermission}
            onReply={(reply) =>
              isProxy
                ? void agent.replyPermission(reply)
                : void threadsState.replyPermission(reply)
            }
          />
        ) : null}

        <Composer
          mode={agent.mode}
          onToggleMode={toggleMode}
          modelLabel={shownModelLabel}
          modelsLoading={isProxy ? agent.modelsLoading : false}
          running={isProxy ? agent.running : true}
          onOpenModel={handleOpenModel}
          busy={shownBusy}
          sending={isProxy ? agent.sending : shownBusy}
          aborting={isProxy ? agent.aborting : false}
          compacting={isProxy ? agent.activeCompacting : threadsState.compacting}
          context={isProxy ? agent.context : null}
          onCompact={handleCompact}
          onSend={handleSend}
          onStop={handleStop}
          findFiles={isProxy ? agent.findFiles : noFindFiles}
          directory={directory}
          commands={agent.commands}
          snack={snack}
          attachments={attachments}
          onPickAttachments={handlePickAttachments}
          onRemoveAttachment={handleRemoveAttachment}
          canAttach={caps.attachments}
          hideMode={!caps.planMode}
          hideCompact={!caps.compact}
        />
      </KeyboardAvoidingView>

      <SessionSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        sessions={threadSessions}
        busy={threadBusyMap}
        activeId={
          activeThread?.id ??
          (isProxy
            ? threadsState.threads.find(
                (t) =>
                  HARNESS_PROTOCOLS[t.harnessId] === "proxy" &&
                  t.providerSessionId === agent.activeSessionId,
              )?.id ?? null
            : null)
        }
        loading={threadsState.loading}
        hits={isProxy ? agent.searchHits : []}
        searching={isProxy ? agent.searchLoading : false}
        onSearch={isProxy ? agent.searchSessions : undefined}
        onSelect={(id) => {
          setSheetOpen(false);
          const thread = threadsState.threads.find((t) => t.id === id);
          if (!thread) {
            if (isProxy) {
              setDraftHarness("opencode");
              setDraftModel(null);
              agent.selectSession(id);
            }
            return;
          }
          openThreadEntry(thread);
        }}
        onNew={() => {
          setSheetOpen(false);
          void newThread();
        }}
        onDelete={(id) => void deleteThread(id)}
        onRename={(id, title) => void renameThread(id, title)}
      />

      <Sheet
        visible={checkpointOpen}
        onClose={() => setCheckpointOpen(false)}
        detents={[0.5, 0.9]}
      >
        <View style={styles.cpBody}>
          <View style={styles.cpHead}>
            <Text style={styles.cpTitle}>Checkpoints</Text>
            <Pressable
              onPress={() => setCheckpointOpen(false)}
              hitSlop={10}
              accessibilityLabel="Close checkpoints"
            >
              <Ionicons name="close" size={18} color={theme.fgDim} />
            </Pressable>
          </View>
          <Text style={styles.cpHint}>
            Restoring rolls the workspace back to that point. Uncommitted
            changes are saved as a safety checkpoint first.
          </Text>
          <ScrollView contentContainerStyle={styles.cpList}>
            {threadsState.checkpoints.length === 0 ? (
              <Text style={styles.dim}>No checkpoints yet.</Text>
            ) : (
              threadsState.checkpoints.map((cp) => {
                const when = Date.parse(cp.createdAt);
                return (
                  <Pressable
                    key={cp.id}
                    disabled={threadsState.restoring}
                    onPress={() => {
                      Alert.alert(
                        "Restore checkpoint",
                        `Roll the workspace back to "${cp.label}"?`,
                        [
                          { text: "Cancel", style: "cancel" },
                          {
                            text: "Restore",
                            style: "destructive",
                            onPress: () => {
                              void threadsState
                                .restoreCheckpoint(cp.id)
                                .then((ok) => {
                                  if (!ok) return;
                                  setCheckpointOpen(false);
                                  flash(`Restored "${cp.label}"`);
                                });
                            },
                          },
                        ],
                      );
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Restore checkpoint ${cp.label}`}
                    style={({ pressed }) => [
                      styles.cpRow,
                      pressed && styles.rowPressed,
                    ]}
                  >
                    <Ionicons
                      name="time-outline"
                      size={15}
                      color={theme.accent}
                    />
                    <View style={styles.cpText}>
                      <Text style={styles.cpLabel} numberOfLines={1}>
                        {cp.label}
                      </Text>
                      <Text style={styles.cpMeta} numberOfLines={1}>
                        {cp.commit.slice(0, 8)}
                        {Number.isFinite(when) ? ` · ${relTime(when)}` : ""}
                      </Text>
                    </View>
                    {threadsState.restoring ? (
                      <ActivityIndicator size="small" color={theme.fgDim} />
                    ) : (
                      <Text style={styles.cpRestore}>Restore</Text>
                    )}
                  </Pressable>
                );
              })
            )}
          </ScrollView>
        </View>
      </Sheet>

      <ModelSheet
        visible={modelOpen}
        onClose={() => setModelOpen(false)}
        models={
          HARNESS_PROTOCOLS[draftHarness] === "proxy"
            ? agent.models
            : HARNESS_STATIC_MODELS[draftHarness]
        }
        loading={HARNESS_PROTOCOLS[draftHarness] === "proxy" ? agent.modelsLoading : false}
        selected={
          draftHarness === harness && HARNESS_PROTOCOLS[draftHarness] === "proxy"
            ? agent.selectedModel
            : draftHarness === harness
              ? harnessModel
              : draftModel
        }
        selectedVariant={isProxy ? agent.selectedVariant : undefined}
        harness={draftHarness}
        onSelectHarness={selectHarnessDraft}
        onSelect={(m) => {
          if (m.harnessId !== harness) {
            setDraftModel(m);
            setDraftHarness(m.harnessId);
            flash(`Next message: ${HARNESS_LABELS[m.harnessId]} ${m.name || m.modelID}`);
            return;
          }
          setDraftHarness(harness);
          setDraftModel(null);
          if (isProxy) {
            chooseModel(m);
          } else {
            setHarnessModelState(m);
            void setHarnessModel(harness, m.label);
            flash(`Model: ${m.name || m.modelID}`);
          }
        }}
        onSelectVariant={(variant) => {
          if (!isProxy) return;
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
        projectId={scopeId}
        connectionId={connectionId}
        path={filePath}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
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
  rowPressed: { opacity: 0.7 },
  cpBody: { flex: 1, paddingHorizontal: theme.pad },
  cpHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
  },
  cpTitle: { color: theme.fg, fontSize: 15, fontWeight: "600" },
  cpHint: { color: theme.fgDim, fontSize: 11, lineHeight: 16, paddingBottom: 10 },
  cpList: { gap: 6, paddingBottom: 24 },
  cpRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: theme.radius,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.bgElevated,
  },
  cpText: { flex: 1, gap: 2 },
  cpLabel: { color: theme.fg, fontSize: 13 },
  cpMeta: { color: theme.fgDim, fontSize: 10, fontFamily: theme.mono },
  cpRestore: { color: theme.accent, fontSize: 11, fontWeight: "600" },
  outlineBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: theme.radius,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
  },
  outlineText: { color: theme.fg, fontSize: 13 },
});