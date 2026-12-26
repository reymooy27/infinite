import type {
  GitAction,
  GitCommitDetails,
  GitPullRequestList,
  GitStatusPayload,
} from "@infinite/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useFocusEffect } from "expo-router";
import { Text } from "@/components/Text";
import { ActivityIndicator, Alert, KeyboardAvoidingView, Linking, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { gitApi } from "@/api/endpoints";
import { BranchPickerModal } from "@/git/BranchPickerModal";
import { CommitComposer } from "@/git/CommitComposer";
import { CommitDetailsSheet } from "@/git/CommitDetailsSheet";
import { FileDiffSheet } from "@/git/FileDiffSheet";
import { GitChangeTree } from "@/git/GitChangeTree";
import {
  type FlatRow,
  buildGitTree,
  flattenVisibleRows,
  parseGitHubUrl,
} from "@/git/tree";
import { Screen } from "@/components/Screen";
import { selectProjectConnectionId, useAppStore } from "@/stores/useAppStore";
import { theme } from "@/theme";

const BUSY_LABELS: Record<string, string> = {
  stage: "Staging…",
  stage_all: "Staging all…",
  unstage: "Unstaging…",
  unstage_all: "Unstaging all…",
  discard: "Discarding…",
  commit: "Committing…",
  checkout_branch: "Switching branch…",
  create_branch: "Creating branch…",
  pull: "Pulling…",
  push: "Pushing…",
  fetch: "Fetching…",
  stash: "Stashing…",
  stash_pop: "Popping stash…",
  stash_apply: "Applying stash…",
  stash_drop: "Dropping stash…",
  merge: "Merging…",
  revert: "Reverting…",
  cherry_pick: "Cherry-picking…",
  resolve_ours: "Resolving (ours)…",
  resolve_theirs: "Resolving (theirs)…",
};

interface ActionPayload {
  action: GitAction;
  paths?: string[];
  branch?: string;
  message?: string;
  hash?: string;
}

export default function GitScreen() {
  const projectId = useAppStore((s) => s.activeProjectId);
  const project = useAppStore(
    (s) => s.projects.find((p) => p.id === s.activeProjectId) ?? null,
  );
  const activeTask = useAppStore(
    (s) => s.tasks.find((t) => t.id === s.activeTaskId) ?? null,
  );
  const scopeId = activeTask?.id ?? projectId;
  const connections = useAppStore((s) => s.connections);

  const connectionId = useMemo(
    () => selectProjectConnectionId(project, connections),
    [project, connections],
  );
  const directory = activeTask?.directory ?? project?.directory ?? null;
  const ctx = useMemo(() => ({ connectionId, directory }), [connectionId, directory]);

  const [data, setData] = useState<GitStatusPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<GitAction | null>(null);
  const [busyPaths, setBusyPaths] = useState<Set<string>>(() => new Set());
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(
    null,
  );

  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const [branchOpen, setBranchOpen] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [commitGenerating, setCommitGenerating] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [stashOpen, setStashOpen] = useState(false);

  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [selectedFileDiff, setSelectedFileDiff] = useState<string | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);

  const [commitModalOpen, setCommitModalOpen] = useState(false);
  const [selectedCommitHash, setSelectedCommitHash] = useState<string | null>(null);
  const [commitDetails, setCommitDetails] = useState<GitCommitDetails | null>(null);
  const [commitDetailsLoading, setCommitDetailsLoading] = useState(false);
  const [commitDetailsError, setCommitDetailsError] = useState<string | null>(null);
  const [commitFilePath, setCommitFilePath] = useState<string | null>(null);
  const [commitFileDiff, setCommitFileDiff] = useState<string | null>(null);
  const [commitFileDiffLoading, setCommitFileDiffLoading] = useState(false);

  const [prOpen, setPrOpen] = useState(false);
  const [prLoading, setPrLoading] = useState(false);
  const [prData, setPrData] = useState<GitPullRequestList | null>(null);
  const [prBusy, setPrBusy] = useState<number | null>(null);

  const loadStatus = useCallback(
    async (silent = false) => {
      if (!scopeId) return;
      if (!silent) setLoading(true);
      setError(null);
      try {
        setData(await gitApi.status(scopeId, ctx));
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [scopeId, ctx],
  );

  const loadPullRequests = useCallback(
    async (silent = false) => {
      if (!scopeId) return;
      if (!silent) setPrLoading(true);
      try {
        setPrData(await gitApi.pullRequests(scopeId, {}, ctx));
      } catch (e) {
        if (!silent) {
          setPrData({
            available: false,
            reason: e instanceof Error ? e.message : "Failed to load pull requests",
            pullRequests: [],
          });
        }
      } finally {
        if (!silent) setPrLoading(false);
      }
    },
    [scopeId, ctx],
  );

  useFocusEffect(
    useCallback(() => {
      void loadStatus();
      void loadPullRequests();
      const timer = setInterval(() => {
        void loadStatus(true);
      }, 5000);
      return () => clearInterval(timer);
    }, [loadStatus, loadPullRequests]),
  );

  useEffect(() => {
    if (!prOpen) return;
    const timer = setInterval(() => void loadPullRequests(true), 5000);
    return () => clearInterval(timer);
  }, [prOpen, loadPullRequests]);

  const mergePr = useCallback(
    (number: number) => {
      Alert.alert(
        "Merge pull request?",
        `Merge PR #${number} into its base branch.`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Merge",
            onPress: async () => {
              if (!scopeId) return;
              setPrBusy(number);
              setFeedback(null);
              try {
                const res = await gitApi.mergePr(scopeId, { number, ...ctx });
                if (!res.ok) {
                  throw new Error(res.stderr || res.stdout || "Merge failed");
                }
                setFeedback({ kind: "success", text: `Merged PR #${number}` });
                await loadPullRequests();
                await loadStatus(true);
              } catch (e) {
                setFeedback({
                  kind: "error",
                  text: e instanceof Error ? e.message : "Merge failed",
                });
              } finally {
                setPrBusy(null);
              }
            },
          },
        ],
      );
    },
    [scopeId, ctx, loadPullRequests, loadStatus],
  );

  const executeAction = useCallback(
    async (payload: ActionPayload) => {
      if (!scopeId) return;
      setBusyAction(payload.action);
      setBusyPaths(new Set(payload.paths ?? []));
      setFeedback(null);
      setError("");
      try {
        const body = await gitApi.action(scopeId, {
          action: payload.action,
          paths: payload.paths,
          branch: payload.branch,
          message: payload.message,
          hash: payload.hash,
          ...ctx,
        });
        if (!body.ok || !body.nextStatus) {
          throw new Error(body.stderr || body.stdout || "Git action failed");
        }
        setData(body.nextStatus);
        if (payload.action === "commit") setComposerOpen(false);
        if (
          payload.action === "checkout_branch" ||
          payload.action === "create_branch"
        ) {
          setBranchOpen(false);
        }
        setFeedback({
          kind: "success",
          text: body.stdout?.trim() || `${payload.action} complete`,
        });
      } catch (e) {
        setFeedback({
          kind: "error",
          text: e instanceof Error ? e.message : "Git action failed",
        });
      } finally {
        setBusyAction(null);
        setBusyPaths(new Set());
      }
    },
    [scopeId, ctx],
  );

  const requestAction = useCallback(
    (payload: ActionPayload) => {
      const confirm = (
        title: string,
        message: string,
        confirmLabel: string,
        style: "default" | "destructive" = "default",
      ) => {
        Alert.alert(title, message, [
          { text: "Cancel", style: "cancel" },
          {
            text: confirmLabel,
            style,
            onPress: () => void executeAction(payload),
          },
        ]);
      };

      switch (payload.action) {
        case "discard":
          return confirm(
            "Discard changes?",
            "Tracked files will be restored and untracked files removed for the selected paths.",
            "Discard",
            "destructive",
          );
        case "merge":
          return confirm(
            "Merge branch?",
            `Merge "${payload.branch}" into ${data?.branch ?? "current branch"}.`,
            "Merge",
          );
        case "revert":
          return confirm(
            "Revert commit?",
            `Create a commit that undoes ${payload.hash?.slice(0, 8) ?? "commit"}.`,
            "Revert",
          );
        case "cherry_pick":
          return confirm(
            "Cherry-pick commit?",
            `Apply ${payload.hash?.slice(0, 8) ?? "commit"} onto ${data?.branch ?? "current branch"}.`,
            "Cherry-pick",
          );
        case "stash_drop":
          return confirm(
            "Drop stash?",
            `Permanently drop ${payload.branch}.`,
            "Drop",
            "destructive",
          );
        case "checkout_branch":
        case "create_branch":
          if (data && !data.clean) {
            return confirm(
              "Switch branch with local changes?",
              "Working tree is dirty. Switching may fail or carry changes over.",
              "Switch",
            );
          }
          break;
        default:
          break;
      }
      void executeAction(payload);
    },
    [data, executeAction],
  );

  const fetchDiff = useCallback(
    async (path: string, staged: boolean) => {
      if (!scopeId) return;
      setDiffLoading(true);
      setSelectedFilePath(path);
      try {
        const res = await gitApi.diff(scopeId, { file: path, staged }, ctx);
        setSelectedFileDiff(res.diff || "No changes");
      } catch (e) {
        setSelectedFileDiff(e instanceof Error ? e.message : "Failed to load diff");
      } finally {
        setDiffLoading(false);
      }
    },
    [scopeId, ctx],
  );

  const openCommitDetails = useCallback(
    async (hash: string) => {
      if (!scopeId) return;
      setCommitModalOpen(true);
      setSelectedCommitHash(hash);
      setCommitDetails(null);
      setCommitDetailsError(null);
      setCommitFilePath(null);
      setCommitFileDiff(null);
      setCommitDetailsLoading(true);
      try {
        setCommitDetails(await gitApi.commitDetails(scopeId, hash, ctx));
      } catch (e) {
        setCommitDetailsError(e instanceof Error ? e.message : "Failed to load commit");
      } finally {
        setCommitDetailsLoading(false);
      }
    },
    [scopeId, ctx],
  );

  const selectCommitFile = useCallback(
    async (path: string) => {
      if (path === commitFilePath) {
        setCommitFilePath(null);
        setCommitFileDiff(null);
        return;
      }
      if (!scopeId || !selectedCommitHash) return;
      setCommitFilePath(path);
      setCommitFileDiff(null);
      setCommitFileDiffLoading(true);
      try {
        const res = await gitApi.diff(
          scopeId,
          { file: path, staged: false, hash: selectedCommitHash },
          ctx,
        );
        setCommitFileDiff(res.diff || "No changes");
      } catch (e) {
        setCommitFileDiff(e instanceof Error ? e.message : "Failed to load diff");
      } finally {
        setCommitFileDiffLoading(false);
      }
    },
    [scopeId, selectedCommitHash, commitFilePath, ctx],
  );

  const handleCommit = useCallback(
    async (message: string, stageAllFirst: boolean) => {
      if (!message) return;
      if (stageAllFirst) await executeAction({ action: "stage_all" });
      await executeAction({ action: "commit", message });
    },
    [executeAction],
  );

  const handleGenerate = useCallback(async (): Promise<string | null> => {
    if (!scopeId) return null;
    setCommitGenerating(true);
    try {
      const res = await gitApi.generateCommitMessage(scopeId, ctx);
      return res.message;
    } catch (e) {
      setFeedback({
        kind: "error",
        text: e instanceof Error ? e.message : "Failed to generate message",
      });
      return null;
    } finally {
      setCommitGenerating(false);
    }
  }, [scopeId, ctx]);

  const tree = useMemo(
    () => (data ? buildGitTree(data.changes) : { folders: [], files: [] }),
    [data],
  );
  const rows = useMemo(
    () => flattenVisibleRows(tree.folders, tree.files, collapsedFolders),
    [tree, collapsedFolders],
  );
  const activeRowId =
    selectedRowId && rows.some((r) => r.id === selectedRowId)
      ? selectedRowId
      : (rows[0]?.id ?? null);

  const toggleStageForRow = useCallback(
    (row: FlatRow) => {
      const changes = row.kind === "file" ? [row.change] : row.files;
      if (changes.some((c) => c.unstaged || c.untracked)) {
        requestAction({
          action: "stage",
          paths: row.kind === "file" ? [row.path] : row.folderPaths,
        });
      } else if (changes.some((c) => c.staged)) {
        requestAction({
          action: "unstage",
          paths: row.kind === "file" ? [row.path] : row.folderPaths,
        });
      }
    },
    [requestAction],
  );

  const discardRow = useCallback(
    (row: FlatRow) => {
      requestAction({
        action: "discard",
        paths: row.kind === "file" ? [row.path] : row.folderPaths,
      });
    },
    [requestAction],
  );

  const resolveRow = useCallback(
    (row: FlatRow, side: "ours" | "theirs") => {
      const conflictPaths =
        row.kind === "file"
          ? [row.path]
          : row.files.filter((c) => c.conflicted).map((c) => c.path);
      if (conflictPaths.length === 0) return;
      requestAction({
        action: side === "ours" ? "resolve_ours" : "resolve_theirs",
        paths: conflictPaths,
      });
    },
    [requestAction],
  );

  const gh = data?.remoteUrl ? parseGitHubUrl(data.remoteUrl) : null;
  const isRepo = Boolean(data?.isRepo);
  const actionBusy = busyAction !== null;

  return (
    <Screen
      title="Git"
      subtitle={data?.branch ? `${data.branch} (±${data.ahead}/${data.behind})` : project?.name ?? "—"}
      right={
        <Pressable onPress={() => void loadStatus()} hitSlop={8}>
          <Text style={styles.link}>Refresh</Text>
        </Pressable>
      }
    >
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={loading}
              onRefresh={() => void loadStatus()}
              tintColor={theme.fgDim}
            />
          }
        >
          {loading && !data ? (
            <Text style={styles.dim}>Loading git status…</Text>
          ) : null}

          {error ? <Text style={styles.error}>{error}</Text> : null}

          {feedback ? (
            <View
              style={[
                styles.feedback,
                feedback.kind === "success" ? styles.feedbackOk : styles.feedbackErr,
              ]}
            >
              <Text
                style={
                  feedback.kind === "success" ? styles.feedbackOkText : styles.feedbackErrText
                }
              >
                {feedback.text}
              </Text>
            </View>
          ) : null}

          {!error && data ? (
            <>
              <View style={styles.card}>
                <Pressable
                  onPress={() => setBranchOpen(true)}
                  disabled={actionBusy || !isRepo}
                  style={({ pressed }) => [
                    styles.branchBtn,
                    (!isRepo || actionBusy) && styles.disabled,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.branchText} numberOfLines={1}>
                    {data.detached ? "Detached HEAD" : (data.branch ?? "No branch")}
                  </Text>
                  {actionBusy && (busyAction === "checkout_branch" || busyAction === "create_branch") ? (
                    <ActivityIndicator size="small" color={theme.accent} />
                  ) : (
                    <Text style={styles.chevron}>▾</Text>
                  )}
                </Pressable>

                <View style={styles.metaRow}>
                  {data.upstream ? <Text style={styles.meta}>{data.upstream}</Text> : null}
                  {data.ahead > 0 ? (
                    <Text style={[styles.meta, styles.ahead]}>ahead {data.ahead}</Text>
                  ) : null}
                  {data.behind > 0 ? (
                    <Text style={[styles.meta, styles.behind]}>behind {data.behind}</Text>
                  ) : null}
                  {data.stashCount > 0 ? (
                    <Text style={styles.meta}>stash {data.stashCount}</Text>
                  ) : null}
                </View>

                {data.lastCommit ? (
                  <View style={styles.lastCommit}>
                    <Text style={styles.commitHash}>{data.lastCommit.hash}</Text>
                    <Text style={styles.commitSubject} numberOfLines={1}>
                      {data.lastCommit.subject}
                    </Text>
                    <Text style={styles.meta}>
                      {data.lastCommit.authorName} · {data.lastCommit.relativeDate}
                    </Text>
                  </View>
                ) : null}

                {gh && data.branch ? (
                  <View style={styles.ghRow}>
                    <GhLink
                      label="Branch"
                      url={`https://github.com/${gh.owner}/${gh.repo}/tree/${data.branch}`}
                    />
                    <GhLink
                      label="History"
                      url={`https://github.com/${gh.owner}/${gh.repo}/commits/${data.branch}`}
                    />
                    <GhLink label="Repo" url={`https://github.com/${gh.owner}/${gh.repo}`} />
                    <GhLink
                      label="PR"
                      badge={prData?.available ? prData.pullRequests.length : undefined}
                      url={`https://github.com/${gh.owner}/${gh.repo}/compare/${encodeURIComponent(
                        data.branch,
                      )}?expand=1`}
                    />
                  </View>
                ) : null}

                <View style={styles.grid}>
                  <GridBtn
                    label={busyAction === "pull" ? "Pulling…" : "Pull"}
                    busy={busyAction === "pull"}
                    disabled={actionBusy || !isRepo}
                    onPress={() => requestAction({ action: "pull" })}
                  />
                  <GridBtn
                    label={busyAction === "push" ? "Pushing…" : "Push"}
                    busy={busyAction === "push"}
                    disabled={actionBusy || !isRepo}
                    onPress={() => requestAction({ action: "push" })}
                  />
                  <GridBtn
                    label={busyAction === "fetch" ? "Fetching…" : "Fetch"}
                    busy={busyAction === "fetch"}
                    disabled={actionBusy || !isRepo}
                    onPress={() => requestAction({ action: "fetch" })}
                  />
                  <GridBtn
                    label="Stash"
                    disabled={actionBusy || !isRepo || data.clean}
                    onPress={() => requestAction({ action: "stash" })}
                  />
                  <GridBtn
                    label="Stage all"
                    disabled={actionBusy || !isRepo || data.changes.length === 0}
                    onPress={() => requestAction({ action: "stage_all" })}
                  />
                  <GridBtn
                    label="Unstage all"
                    disabled={actionBusy || !isRepo || data.stagedCount === 0}
                    onPress={() => requestAction({ action: "unstage_all" })}
                  />
                </View>
              </View>

              {gh ? (
                <View style={styles.prCard}>
                  <Pressable
                    onPress={() => {
                      const next = !prOpen;
                      setPrOpen(next);
                      if (next && !prData) void loadPullRequests();
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: prOpen }}
                    style={styles.prHead}
                  >
                    <Text style={styles.prTitle}>Pull requests</Text>
                    {prData?.available ? (
                      <View
                        style={[
                          styles.prCountPill,
                          prData.pullRequests.length === 0 && styles.prCountPillEmpty,
                        ]}
                      >
                        <Text style={styles.prCountText}>
                          {prData.pullRequests.length}
                        </Text>
                      </View>
                    ) : null}
                    <Text style={styles.chevron}>{prOpen ? "▾" : "▸"}</Text>
                  </Pressable>
                  {prOpen ? (
                    prLoading ? (
                      <ActivityIndicator
                        size="small"
                        color={theme.fgDim}
                        style={styles.spinner}
                      />
                    ) : !prData?.available ? (
                      <Text style={styles.dim}>
                        {prData?.reason ?? "gh CLI unavailable"}
                      </Text>
                    ) : prData.pullRequests.length === 0 ? (
                      <Text style={styles.dim}>No open pull requests</Text>
                    ) : (
                      prData.pullRequests.map((pr) => (
                        <View key={pr.number} style={styles.prRow}>
                          <Pressable
                            onPress={() => void Linking.openURL(pr.url)}
                            style={styles.prInfo}
                          >
                            <Text style={styles.commitSubject} numberOfLines={1}>
                              #{pr.number} {pr.title}
                            </Text>
                            <Text style={styles.meta} numberOfLines={1}>
                              {pr.author} · {pr.headRefName} → {pr.baseRefName}
                              {pr.mergeable === "CONFLICTING" ? " · conflicts" : ""}
                            </Text>
                          </Pressable>
                          <Pressable
                            onPress={() => mergePr(pr.number)}
                            disabled={prBusy !== null}
                            accessibilityRole="button"
                            accessibilityLabel={`Merge pull request ${pr.number}`}
                            style={({ pressed }) => [
                              styles.mergeBtn,
                              prBusy !== null && styles.disabled,
                              pressed && styles.pressed,
                            ]}
                          >
                            {prBusy === pr.number ? (
                              <ActivityIndicator size="small" color={theme.fg} />
                            ) : (
                              <Text style={styles.mergeBtnText}>Merge</Text>
                            )}
                          </Pressable>
                        </View>
                      ))
                    )
                  ) : null}
                </View>
              ) : null}

              {!data.available ? (
                <Text style={styles.notice}>
                  {data.reason ?? "Project directory not configured"}
                </Text>
              ) : !data.isRepo ? (
                <Text style={styles.notice}>
                  {data.reason ?? "Directory is not a git repository"}
                </Text>
              ) : data.clean ? (
                <Text style={[styles.notice, styles.clean]}>Working tree clean</Text>
              ) : null}

              {isRepo && data.changes.length > 0 ? (
                <View style={styles.card}>
                  <View style={styles.sectionHead}>
                    <Text style={styles.sectionTitle}>Changes</Text>
                    <Text style={styles.sectionCount}>{data.changes.length}</Text>
                  </View>
                  <GitChangeTree
                    rows={rows}
                    selectedRowId={activeRowId}
                    busyPaths={busyPaths}
                    onSelectFile={(row) => {
                      setSelectedRowId(row.id);
                      if (selectedFilePath === row.path && selectedFileDiff) {
                        setSelectedFilePath(null);
                        setSelectedFileDiff(null);
                      } else {
                        void fetchDiff(row.path, row.change.staged);
                      }
                    }}
                    onToggleFolder={(row) => {
                      setSelectedRowId(row.id);
                      setCollapsedFolders((prev) => ({
                        ...prev,
                        [row.path]: !prev[row.path],
                      }));
                    }}
                    onToggleStage={toggleStageForRow}
                    onDiscard={discardRow}
                    onResolve={resolveRow}
                  />
                </View>
              ) : null}

              {isRepo ? (
                <View style={styles.card}>
                  <Pressable
                    onPress={() => setHistoryOpen((v) => !v)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: historyOpen }}
                    style={styles.sectionHead}
                  >
                    <Text style={styles.sectionTitle}>
                      Commit history · {data.recentCommits.length}
                    </Text>
                    <Text style={styles.chevron}>{historyOpen ? "▾" : "▸"}</Text>
                  </Pressable>
                  {historyOpen ? (
                    data.recentCommits.length === 0 ? (
                      <Text style={styles.dim}>No commit history</Text>
                    ) : (
                      data.recentCommits.map((commit) => (
                        <Pressable
                          key={`${commit.hash}-${commit.subject}`}
                          onPress={() => void openCommitDetails(commit.hash)}
                          style={({ pressed }) => [styles.commitRow, pressed && styles.pressed]}
                        >
                          <Text style={styles.commitHash}>{commit.hash}</Text>
                          <Text style={styles.commitSubject} numberOfLines={1}>
                            {commit.subject}
                          </Text>
                          <Text style={styles.meta}>
                            {commit.authorName} · {commit.relativeDate}
                          </Text>
                        </Pressable>
                      ))
                    )
                  ) : null}
                </View>
              ) : null}

              {isRepo ? (
                <View style={styles.card}>
                  <Pressable
                    onPress={() => setStashOpen((v) => !v)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: stashOpen }}
                    style={styles.sectionHead}
                  >
                    <Text style={styles.sectionTitle}>
                      Stash list · {data.stashes.length}
                    </Text>
                    <Text style={styles.chevron}>{stashOpen ? "▾" : "▸"}</Text>
                  </Pressable>
                  {stashOpen && data.stashes.length === 0 ? (
                    <Text style={styles.dim}>No stashes</Text>
                  ) : null}
                  {stashOpen
                    ? data.stashes.map((stash) => (
                      <View key={`${stash.selector}-${stash.subject}`} style={styles.stashRow}>
                        <View style={styles.stashInfo}>
                          <Text style={styles.commitHash}>{stash.selector}</Text>
                          <Text style={styles.commitSubject} numberOfLines={1}>
                            {stash.subject}
                          </Text>
                        </View>
                        <View style={styles.stashActions}>
                          <Pressable
                            onPress={() =>
                              requestAction({ action: "stash_apply", branch: stash.selector })
                            }
                            accessibilityRole="button"
                            accessibilityLabel={`Apply ${stash.selector}`}
                            style={({ pressed }) => [styles.stashBtn, pressed && styles.pressed]}
                          >
                            <Text style={[styles.stashBtnText, styles.ahead]}>apply</Text>
                          </Pressable>
                          <Pressable
                            onPress={() =>
                              requestAction({ action: "stash_pop", branch: stash.selector })
                            }
                            accessibilityRole="button"
                            accessibilityLabel={`Pop ${stash.selector}`}
                            style={({ pressed }) => [styles.stashBtn, pressed && styles.pressed]}
                          >
                            <Text style={[styles.stashBtnText, styles.clean]}>pop</Text>
                          </Pressable>
                          <Pressable
                            onPress={() =>
                              requestAction({ action: "stash_drop", branch: stash.selector })
                            }
                            accessibilityRole="button"
                            accessibilityLabel={`Drop ${stash.selector}`}
                            style={({ pressed }) => [styles.stashBtn, pressed && styles.pressed]}
                          >
                            <Text style={[styles.stashBtnText, styles.error]}>drop</Text>
                          </Pressable>
                        </View>
                      </View>
                      ))
                    : null}
                </View>
              ) : null}

            </>
          ) : null}
        </ScrollView>

        {composerOpen ? (
          <CommitComposer
            visible
            branch={data?.branch ?? null}
            busy={busyAction === "commit" || busyAction === "stage_all"}
            generating={commitGenerating}
            onClose={() => setComposerOpen(false)}
            onCommit={(message, stageAll) => void handleCommit(message, stageAll)}
            onGenerate={handleGenerate}
          />
        ) : (
          <View style={styles.commitBar}>
            <Text style={styles.meta} numberOfLines={1}>
              {data?.branch ? `On ${data.branch}` : "No branch selected"}
            </Text>
            <Pressable
              onPress={() => setComposerOpen(true)}
              disabled={!isRepo}
              style={({ pressed }) => [
                styles.commitBtn,
                !isRepo && styles.disabled,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.commitBtnText}>Commit</Text>
            </Pressable>
          </View>
        )}
      </KeyboardAvoidingView>

      <BranchPickerModal
        visible={branchOpen}
        branches={data?.branches ?? []}
        current={data?.branch ?? null}
        onClose={() => setBranchOpen(false)}
        onCheckout={(branch) => requestAction({ action: "checkout_branch", branch })}
        onMerge={(branch) => requestAction({ action: "merge", branch })}
        onCreate={(branch) => requestAction({ action: "create_branch", branch })}
      />

      <CommitDetailsSheet
        visible={commitModalOpen}
        details={commitDetails}
        loading={commitDetailsLoading}
        error={commitDetailsError}
        selectedFile={commitFilePath}
        fileDiff={commitFileDiff}
        fileDiffLoading={commitFileDiffLoading}
        onSelectFile={(path) => void selectCommitFile(path)}
        onCherryPick={() => {
          if (selectedCommitHash) {
            setCommitModalOpen(false);
            requestAction({ action: "cherry_pick", hash: selectedCommitHash });
          }
        }}
        onRevert={() => {
          if (selectedCommitHash) {
            setCommitModalOpen(false);
            requestAction({ action: "revert", hash: selectedCommitHash });
          }
        }}
        onClose={() => setCommitModalOpen(false)}
      />

      <FileDiffSheet
        visible={selectedFilePath !== null}
        path={selectedFilePath}
        diff={selectedFileDiff}
        loading={diffLoading}
        onClose={() => {
          setSelectedFilePath(null);
          setSelectedFileDiff(null);
        }}
      />
    </Screen>
  );
}

function GhLink({
  label,
  url,
  badge,
}: {
  label: string;
  url: string;
  badge?: number;
}) {
  return (
    <Pressable
      onPress={() => void Linking.openURL(url)}
      style={({ pressed }) => [styles.ghLink, pressed && styles.pressed]}
    >
      <Text style={styles.ghText}>{label}</Text>
      {badge && badge > 0 ? (
        <View style={styles.ghBadge}>
          <Text style={styles.ghBadgeText}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function GridBtn({
  label,
  busy,
  disabled,
  onPress,
}: {
  label: string;
  busy?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        styles.gridBtn,
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={theme.fg} /> : null}
      <Text style={styles.gridBtnText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: theme.pad, gap: 10, paddingBottom: 24 },
  card: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    backgroundColor: theme.bgAlt,
    padding: 10,
    gap: 8,
  },
  link: { color: theme.accent, fontSize: 13 },
  dim: { color: theme.fgDim, fontSize: 12, padding: 4 },
  error: { color: theme.danger, fontSize: 12 },
  notice: {
    color: theme.fgDim,
    fontSize: 12,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    backgroundColor: theme.bgAlt,
    padding: 12,
  },
  clean: { color: theme.ok },
  feedback: {
    borderWidth: 1,
    borderRadius: theme.radius,
    padding: 10,
  },
  feedbackOk: { borderColor: `${theme.ok}55`, backgroundColor: `${theme.ok}18` },
  feedbackErr: { borderColor: `${theme.danger}55`, backgroundColor: `${theme.danger}18` },
  feedbackOkText: { color: theme.ok, fontSize: 12 },
  feedbackErrText: { color: theme.danger, fontSize: 12 },
  branchBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    minHeight: 42,
  },
  branchText: { color: theme.fg, fontSize: 13, fontWeight: "600", flex: 1 },
  chevron: { color: theme.fgDim, fontSize: 12 },
  metaRow: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  meta: { color: theme.fgDim, fontSize: 11 },
  ahead: { color: theme.ahead },
  behind: { color: theme.behind },
  lastCommit: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    padding: 8,
    gap: 2,
  },
  commitHash: { color: theme.fgDim, fontSize: 11, fontFamily: theme.mono },
  commitSubject: { color: theme.fg, fontSize: 12, flex: 1 },
  ghRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  ghLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  ghText: { color: theme.fg, fontSize: 11 },
  ghBadge: {
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.accent,
  },
  ghBadgeText: { color: theme.onPrimary, fontSize: 10, fontWeight: "700" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  gridBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    minHeight: 44,
    minWidth: "31%",
    flexGrow: 1,
  },
  gridBtnText: { color: theme.fg, fontSize: 11 },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  sectionTitle: {
    color: theme.fgDim,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  sectionCount: { color: theme.fgDim, fontSize: 11 },
  filePath: { color: theme.fg, fontSize: 12, fontFamily: theme.mono, flex: 1 },
  spinner: { paddingVertical: 12 },
  commitRow: {
    paddingVertical: 6,
    gap: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
  },
  stashRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
  },
  stashInfo: { flex: 1, gap: 2 },
  stashActions: { flexDirection: "row", gap: 4 },
  stashBtn: {
    paddingHorizontal: 10,
    minHeight: 40,
    justifyContent: "center",
    borderRadius: 8,
  },
  stashBtnText: { fontSize: 12, fontWeight: "600" },
  prCard: {
    borderWidth: 1,
    borderColor: `${theme.accent}66`,
    borderRadius: theme.radius,
    backgroundColor: theme.bgElevated,
    padding: 10,
    gap: 8,
  },
  prHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  prTitle: { color: theme.fg, fontSize: 13, fontWeight: "700", flex: 1 },
  prCountPill: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 7,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.accent,
  },
  prCountPillEmpty: { backgroundColor: theme.border },
  prCountText: { color: theme.onPrimary, fontSize: 12, fontWeight: "700" },
  prRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
  },
  prInfo: { flex: 1, gap: 2 },
  mergeBtn: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    minHeight: 40,
    minWidth: 64,
    alignItems: "center",
    justifyContent: "center",
  },
  mergeBtnText: { color: theme.fg, fontSize: 12, fontWeight: "600" },
  commitBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    padding: theme.pad,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    backgroundColor: theme.bgAlt,
  },
  commitBtn: {
    backgroundColor: theme.primary,
    borderRadius: 8,
    paddingHorizontal: 16,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  commitBtnText: { color: theme.onPrimary, fontWeight: "600", fontSize: 12 },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.7 },
});
