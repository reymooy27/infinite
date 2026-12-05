import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChatMessage } from "@/agent/ChatMessage";
import { FilePreviewSheet } from "@/agent/FilePreviewSheet";
import { ModelSheet } from "@/agent/ModelSheet";
import { markModelUsed } from "@/agent/modelPrefs";
import {
  buildMentionParts,
  collectSessionDiffs,
  type OcMessageEntry,
  type OcModel,
  type OcTodo,
} from "@/agent/opencode";
import { PermissionBar, QuestionSheet } from "@/agent/Panels";
import { SessionDiffSheet } from "@/agent/SessionDiffSheet";
import { SessionSheet } from "@/agent/SessionSheet";
import { useAgent } from "@/agent/useAgent";
import { Screen } from "@/components/Screen";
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

export default function AgentScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [headerHeight, setHeaderHeight] = useState(0);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const project = useAppStore(
    (s) => s.projects.find((p) => p.id === s.activeProjectId) ?? null,
  );
  const activeConnectionId = useAppStore((s) => s.activeConnectionId);
  const fetchProjects = useAppStore((s) => s.fetchProjects);
  const connectionId = project?.connectionId ?? activeConnectionId ?? null;

  useEffect(() => {
    void fetchProjects();
  }, [fetchProjects]);

  const agent = useAgent(activeProjectId);
  const [input, setInput] = useState("");
  const [mentions, setMentions] = useState<string[]>([]);
  const [fileHits, setFileHits] = useState<string[]>([]);
  const [mentionDismissed, setMentionDismissed] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const [filePath, setFilePath] = useState<string | null>(null);
  const [snack, setSnack] = useState<string | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const listRef = useRef<FlatList<OcMessageEntry>>(null);
  const stickRef = useRef(true);
  const atBottomRef = useRef(true);
  const snackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  const activeSession = agent.sessions.find((s) => s.id === agent.activeSessionId);
  const sessionDiffs = useMemo(
    () => collectSessionDiffs(agent.messages),
    [agent.messages],
  );

  const scrollToLatest = () => {
    stickRef.current = true;
    atBottomRef.current = true;
    setAtBottom(true);
    listRef.current?.scrollToEnd({ animated: true });
  };

  const onThreadScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const distance = contentSize.height - contentOffset.y - layoutMeasurement.height;
    const near = distance < 80;
    stickRef.current = near;
    if (near !== atBottomRef.current) {
      atBottomRef.current = near;
      setAtBottom(near);
    }
  };

  useEffect(() => {
    stickRef.current = true;
    atBottomRef.current = true;
    setAtBottom(true);
  }, [agent.activeSessionId]);

  const atQuery = /(?:^|\s)@([\w./@+-]*)$/.exec(input)?.[1];
  const slashQuery = /^\/(\S*)$/.exec(input)?.[1];

  const cmdList = useMemo(() => {
    if (slashQuery === undefined) return [];
    const q = slashQuery.toLowerCase();
    return agent.commands
      .filter((c) => c.name.toLowerCase().includes(q))
      .slice(0, 30);
  }, [slashQuery, agent.commands]);

  const findFiles = agent.findFiles;
  useEffect(() => {
    if (atQuery === undefined || mentionDismissed) {
      setFileHits([]);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      findFiles(atQuery)
        .then((d) => {
          if (live) setFileHits(d.slice(0, 30));
        })
        .catch(() => {
          if (live) setFileHits([]);
        });
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [atQuery, mentionDismissed, findFiles]);

  const applyMention = (path: string) => {
    setInput((i) => i.replace(/@[\w./@+-]*$/, `@${path} `));
    setMentions((prev) => (prev.includes(path) ? prev : [...prev, path]));
    setFileHits([]);
  };

  const showSuggestions =
    !mentionDismissed && atQuery !== undefined
      ? fileHits
      : slashQuery !== undefined
        ? cmdList.map((c) => `/${c.name}`)
        : [];

  const submit = () => {
    const text = input.trim();
    if ((!text && mentions.length === 0) || agent.activeBusy) return;
    const parts = buildMentionParts(input, mentions, project?.directory ?? null);
    setInput("");
    setMentions([]);
    setFileHits([]);
    setMentionDismissed(false);
    stickRef.current = true;
    atBottomRef.current = true;
    setAtBottom(true);
    void agent.send(text, parts);
  };

  const modelLabel =
    agent.selectedModel?.name ||
    agent.selectedModel?.modelID ||
    (agent.modelsLoading ? "loading…" : "model");

  const openFile = (raw: string) => {
    let p = raw.trim();
    if (p.startsWith("file://")) p = decodeURIComponent(p.slice("file://".length));
    const root = project?.directory?.replace(/\/+$/, "") ?? "";
    if (root && p.startsWith(`${root}/`)) p = p.slice(root.length + 1);
    p = p.replace(/^\.\//, "");
    if (p) setFilePath(p);
  };

  const toggleMode = () => {
    const next = agent.mode === "plan" ? "build" : "plan";
    agent.setMode(next);
    flash(`Mode: ${next}`);
  };

  const chooseModel = (m: OcModel) => {
    agent.setSelectedModel(m);
    agent.setSelectedVariant(undefined);
    void markModelUsed(m.label);
    flash(`Model: ${m.name || m.modelID}`);
  };

  const headerRight = (
    <View style={styles.headerActions}>
      <Pressable onPress={() => setDiffOpen(true)} hitSlop={10} accessibilityLabel="Changes">
        <Ionicons name="git-compare-outline" size={22} color={theme.fg} />
      </Pressable>
      <Pressable
        onPress={() => setSheetOpen(true)}
        hitSlop={10}
        accessibilityLabel="Sessions"
      >
        <Ionicons name="chatbubbles-outline" size={22} color={theme.fg} />
      </Pressable>
      <Pressable
        onPress={() => void agent.createSession()}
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
      subtitle={activeSession?.title || project?.name || "OpenCode"}
      right={headerRight}
      onHeaderHeight={setHeaderHeight}
    >
      <KeyboardAvoidingView
        style={styles.root}
        behavior="padding"
        keyboardVerticalOffset={headerHeight}
      >
        {booting ? (
          <View style={styles.center}>
            <ActivityIndicator color={theme.accent} />
            <Text style={styles.dim}>Starting OpenCode…</Text>
          </View>
        ) : !agent.running ? (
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
              data={agent.messages}
              keyExtractor={(m) => m.info.id}
              renderItem={({ item }) => (
                <ChatMessage entry={item} onOpenFile={openFile} />
              )}
              contentContainerStyle={styles.thread}
              keyboardShouldPersistTaps="handled"
              scrollEventThrottle={16}
              onScroll={onThreadScroll}
              onContentSizeChange={() => {
                if (stickRef.current) {
                  listRef.current?.scrollToEnd({ animated: false });
                }
              }}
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
              ListFooterComponent={
                agent.activeBusy ? (
                  <View style={styles.working}>
                    <ActivityIndicator size="small" color={theme.fgDim} />
                    <Text style={styles.workingText}>
                      {agent.aborting ? "stopping…" : agent.sending ? "thinking…" : "working…"}
                    </Text>
                  </View>
                ) : undefined
              }
            />
            {!atBottom ? (
              <Pressable
                style={styles.jump}
                onPress={scrollToLatest}
                accessibilityLabel="Scroll to latest"
              >
                <Ionicons name="arrow-down" size={18} color={theme.fg} />
              </Pressable>
            ) : null}
          </View>
        )}

        {agent.todos.length > 0 ? <PlanBar todos={agent.todos} /> : null}

        {agent.error && agent.running ? (
          <Text style={styles.error}>{agent.error}</Text>
        ) : null}

        {agent.permission ? (
          <PermissionBar
            permission={agent.permission}
            onReply={(reply) => void agent.replyPermission(reply)}
          />
        ) : null}

        <View style={[styles.composerWrap, { paddingBottom: Math.max(insets.bottom, 8) }]}>
          {showSuggestions.length > 0 ? (
            <View style={styles.suggest}>
              <ScrollView keyboardShouldPersistTaps="always" style={styles.suggestList}>
                {showSuggestions.map((s) => (
                  <Pressable
                    key={s}
                    style={styles.suggestRow}
                    onPress={() =>
                      atQuery !== undefined ? applyMention(s) : setInput(`${s} `)
                    }
                  >
                    <Ionicons
                      name={atQuery !== undefined ? "document-outline" : "terminal-outline"}
                      size={13}
                      color={theme.fgDim}
                    />
                    <Text style={styles.suggestText} numberOfLines={1}>
                      {s}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          ) : null}

          {snack ? (
            <View style={styles.snack}>
              <Text style={styles.snackText}>{snack}</Text>
            </View>
          ) : null}

          <View style={styles.composer}>
            <Pressable
              style={[styles.modeBtn, agent.mode === "plan" && styles.modeBtnPlan]}
              onPress={toggleMode}
              accessibilityLabel={`Mode ${agent.mode}`}
            >
              <Ionicons
                name={agent.mode === "plan" ? "list" : "hammer"}
                size={16}
                color={agent.mode === "plan" ? theme.accent : theme.fgDim}
              />
            </Pressable>
            <Pressable
              style={styles.modelChip}
              onPress={() => setModelOpen(true)}
              disabled={!agent.running}
              accessibilityLabel={`Model ${modelLabel}`}
            >
              {agent.modelsLoading ? (
                <ActivityIndicator size="small" color={theme.fgDim} />
              ) : (
                <Ionicons name="cube-outline" size={16} color={theme.fgDim} />
              )}
            </Pressable>
            <TextInput
              value={input}
              onChangeText={(v) => {
                setInput(v);
                setMentionDismissed(false);
              }}
              placeholder="Ask anything"
              placeholderTextColor={theme.fgDim}
              multiline
              editable={!agent.activeBusy}
              style={styles.input}
            />
            {agent.activeBusy ? (
              <Pressable
                style={styles.stopBtn}
                onPress={() => void agent.stop()}
                disabled={agent.aborting}
                accessibilityLabel="Stop"
              >
                {agent.aborting ? (
                  <ActivityIndicator size="small" color={theme.danger} />
                ) : (
                  <Ionicons name="stop" size={18} color={theme.danger} />
                )}
              </Pressable>
            ) : (
              <Pressable
                style={[styles.sendBtn, !input.trim() && styles.sendBtnDisabled]}
                onPress={submit}
                disabled={!input.trim() && mentions.length === 0}
                accessibilityLabel="Send"
              >
                <Ionicons name="arrow-up" size={18} color={theme.bg} />
              </Pressable>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>

      <SessionSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        sessions={agent.sessions}
        busy={agent.sessionBusy}
        activeId={agent.activeSessionId}
        loading={agent.sessionsLoading}
        onSelect={(id) => {
          setSheetOpen(false);
          agent.selectSession(id);
        }}
        onNew={() => {
          setSheetOpen(false);
          void agent.createSession();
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
          agent.setSelectedVariant(variant);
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

      {agent.question ? (
        <QuestionSheet
          key={agent.question.requestID}
          question={agent.question}
          visible
          onAnswer={(answers) => void agent.replyQuestion(answers)}
          onClose={agent.dismissQuestion}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 15 },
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
  error: {
    color: theme.danger,
    fontSize: 12,
    paddingHorizontal: theme.pad,
    paddingBottom: 6,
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
  composerWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    backgroundColor: theme.bg,
    paddingHorizontal: theme.pad,
    paddingTop: 8,
  },
  suggest: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    borderRadius: theme.radius,
    backgroundColor: theme.bgAlt,
    marginBottom: 6,
    overflow: "hidden",
  },
  suggestList: { maxHeight: 168 },
  suggestRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  suggestText: { color: theme.fg, fontFamily: theme.mono, fontSize: 12, flex: 1 },
  snack: {
    alignSelf: "center",
    marginBottom: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: theme.bgElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
  },
  snackText: { color: theme.fg, fontSize: 12 },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.bgAlt,
    borderRadius: 18,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  modeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 40,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: theme.bg,
  },
  modeBtnPlan: { backgroundColor: `${theme.accent}1f` },
  modelChip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    height: 40,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: theme.bg,
  },
  input: {
    flex: 1,
    color: theme.fg,
    fontSize: 15,
    maxHeight: 120,
    paddingTop: 6,
    paddingBottom: 6,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.fg,
  },
  sendBtnDisabled: { opacity: 0.35 },
  stopBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(239,68,68,0.15)",
  },
  outlineBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: theme.radius,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
  },
  outlineText: { color: theme.fg, fontSize: 13 },
});