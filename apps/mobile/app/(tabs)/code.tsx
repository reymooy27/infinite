import type { FileEntry } from "@infinite/shared";
import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Text, TextInput } from "@/components/Text";
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from "react-native";
import { gitApi, filesApi } from "@/api/endpoints";
import { CodeEditor } from "@/code/CodeEditor";
import { FileTree } from "@/code/FileTree";
import { PromptModal } from "@/code/PromptModal";
import {
  baseName,
  flattenTree,
  parentPath,
  searchRows,
  type FileRow,
} from "@/code/tree";
import { useFileTree } from "@/code/useFileTree";
import { loadCodeSession, saveCodeSession } from "@/code/session";
import { DiffView } from "@/git/DiffView";
import { Screen } from "@/components/Screen";
import { ProjectAvatar } from "@/components/ProjectAvatar";
import { Sheet } from "@/components/Sheet";
import { selectProjectConnectionId, useAppStore } from "@/stores/useAppStore";
import { theme } from "@/theme";

type PromptState =
  | { mode: "file"; dir: string }
  | { mode: "dir"; dir: string }
  | { mode: "rename"; path: string; name: string };

export default function CodeScreen() {
  const projectId = useAppStore((s) => s.activeProjectId);
  const project = useAppStore(
    (s) => s.projects.find((p) => p.id === s.activeProjectId) ?? null,
  );
  const activeTask = useAppStore(
    (s) => s.tasks.find((t) => t.id === s.activeTaskId) ?? null,
  );
  const scopeId = activeTask?.id ?? projectId;
  const directory = activeTask?.directory ?? project?.directory ?? null;
  const connections = useAppStore((s) => s.connections);
  const connectionId = useMemo(
    () => selectProjectConnectionId(project, connections),
    [project, connections],
  );
  const ctx = useMemo(
    () => ({ connectionId, directory }),
    [connectionId, directory],
  );

  const {
    children,
    expanded,
    loading,
    ignored,
    error,
    ready,
    toggleDir,
    setExpandedPaths,
    refresh,
    createEntry,
    renameEntry,
    removeEntry,
  } = useFileTree(scopeId, connectionId);

  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState<FileEntry[]>([]);
  const [searching, setSearching] = useState(false);

  const [openFile, setOpenFile] = useState<{
    path: string;
    original: string;
    value: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [diff, setDiff] = useState<{
    visible: boolean;
    loading: boolean;
    text: string;
    error: string | null;
  }>({ visible: false, loading: false, text: "", error: null });

  const [menuRow, setMenuRow] = useState<FileRow | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [prompt, setPrompt] = useState<PromptState | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const restoredRef = useRef<string | null>(null);
  const connectionIdRef = useRef(connectionId);
  connectionIdRef.current = connectionId;

  const active = query.trim().length >= 2;

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || !scopeId) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let live = true;
    setSearching(true);
    const timer = setTimeout(() => {
      filesApi
        .search(scopeId, q, connectionId)
        .then((res) => {
          if (live) setSearchResults(res.entries);
        })
        .catch(() => {
          if (live) setSearchResults([]);
        })
        .finally(() => {
          if (live) setSearching(false);
        });
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, scopeId, connectionId]);

  const rows = useMemo(
    () =>
      active
        ? searchRows(searchResults, query, ignored)
        : flattenTree(children, expanded, loading, ignored),
    [active, searchResults, query, children, expanded, loading, ignored],
  );

  useEffect(() => {
    if (!scopeId) {
      restoredRef.current = null;
      setHydrated(true);
      return;
    }
    if (restoredRef.current === scopeId) return;
    restoredRef.current = scopeId;
    setHydrated(false);
    let live = true;
    void loadCodeSession(scopeId).then(async (s) => {
      if (!live) return;
      if (s.expanded.length > 0) setExpandedPaths(s.expanded);
      if (s.openPath) {
        try {
          const res = await filesApi.read(
            scopeId,
            s.openPath,
            connectionIdRef.current,
          );
          if (live) {
            const value = s.buffer != null ? s.buffer : res.content;
            setOpenFile({ path: s.openPath, original: res.content, value });
          }
        } catch {
          // path from a previous session no longer exists
        }
      }
      if (live) setHydrated(true);
    });
    return () => {
      live = false;
    };
  }, [scopeId, setExpandedPaths]);

  useEffect(() => {
    if (!scopeId || !hydrated) return;
    const timer = setTimeout(() => {
      void saveCodeSession(scopeId, {
        openPath: openFile?.path ?? null,
        buffer:
          openFile && openFile.value !== openFile.original ? openFile.value : null,
        expanded: [...expanded],
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [scopeId, hydrated, openFile, expanded]);

  const openPath = useCallback(
    async (path: string) => {
      if (!scopeId) return;
      try {
        const res = await filesApi.read(scopeId, path, connectionId);
        setOpenFile({ path, original: res.content, value: res.content });
        setDiff({ visible: false, loading: false, text: "", error: null });
      } catch (e) {
        Alert.alert("Open failed", e instanceof Error ? e.message : String(e));
      }
    },
    [scopeId, connectionId],
  );

  const save = useCallback(async () => {
    if (!scopeId || !openFile) return;
    setSaving(true);
    try {
      await filesApi.write(scopeId, openFile.path, openFile.value, connectionId);
      setOpenFile((f) => (f ? { ...f, original: f.value } : f));
    } catch (e) {
      Alert.alert("Save failed", e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }, [scopeId, openFile, connectionId]);

  const toggleDiff = useCallback(async () => {
    if (!openFile || !scopeId) return;
    if (diff.visible) {
      setDiff((d) => ({ ...d, visible: false }));
      return;
    }
    setDiff({ visible: true, loading: true, text: "", error: null });
    try {
      if (openFile.value !== openFile.original) {
        await filesApi.write(scopeId, openFile.path, openFile.value, connectionId);
        setOpenFile((f) => (f ? { ...f, original: f.value } : f));
      }
      const res = await gitApi.diff(
        scopeId,
        { file: openFile.path, staged: false },
        ctx,
      );
      setDiff({ visible: true, loading: false, text: res.diff ?? "", error: null });
    } catch (e) {
      setDiff({
        visible: true,
        loading: false,
        text: "",
        error: e instanceof Error ? e.message : "Failed to load diff",
      });
    }
  }, [openFile, scopeId, connectionId, ctx, diff.visible]);

  const onRowPress = useCallback(
    (row: FileRow) => {
      if (row.kind === "dir") toggleDir(row.path);
      else void openPath(row.path);
    },
    [toggleDir, openPath],
  );

  const confirmDelete = useCallback(
    (row: FileRow) => {
      Alert.alert("Delete", `Delete ${row.name}?`, [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void removeEntry(row.path)
              .then(() =>
                setOpenFile((f) =>
                  f && (f.path === row.path || f.path.startsWith(`${row.path}/`))
                    ? null
                    : f,
                ),
              )
              .catch((e) =>
                Alert.alert("Delete failed", e instanceof Error ? e.message : String(e)),
              );
          },
        },
      ]);
    },
    [removeEntry],
  );

  const submitPrompt = useCallback(
    async (name: string) => {
      if (!prompt) return;
      const p = prompt;
      setPrompt(null);
      try {
        if (p.mode === "file") await createEntry(p.dir, name, false);
        else if (p.mode === "dir") await createEntry(p.dir, name, true);
        else {
          const newPath = parentPath(p.path) ? `${parentPath(p.path)}/${name}` : name;
          await renameEntry(p.path, newPath);
          setOpenFile((f) => (f && f.path === p.path ? { ...f, path: newPath } : f));
        }
      } catch (e) {
        Alert.alert("Error", e instanceof Error ? e.message : String(e));
      }
    },
    [prompt, createEntry, renameEntry],
  );

  if (!scopeId) {
    return (
      <Screen title="Code" subtitle="No project">
        <Text style={styles.notice}>Select a project first.</Text>
      </Screen>
    );
  }

  if (!directory) {
    return (
      <Screen title="Code" subtitle={project?.name ?? "—"}>
        <Text style={styles.notice}>
          No directory set for this project. Add a folder in Projects to browse
          and edit code.
        </Text>
      </Screen>
    );
  }

  if (openFile) {
    const dirty = openFile.value !== openFile.original;
    const closeEditor = () => {
      if (!dirty) {
        setOpenFile(null);
        return;
      }
      Alert.alert(
        "Discard changes?",
        "Unsaved edits to this file will be lost.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Discard", style: "destructive", onPress: () => setOpenFile(null) },
        ],
      );
    };
    return (
      <Screen title="Code" subtitle={baseName(openFile.path)}>
        <View style={styles.editorHeader}>
          <Pressable
            onPress={closeEditor}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Close file"
            style={styles.iconBtn}
          >
            <Ionicons name="chevron-back" size={20} color={theme.fg} />
          </Pressable>
          <Text style={styles.editorName} numberOfLines={1}>
            {openFile.path}
          </Text>
          {dirty ? <View style={styles.dirtyDot} /> : null}
          <Pressable
            onPress={() => void toggleDiff()}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Toggle diff"
            accessibilityState={{ selected: diff.visible }}
            style={styles.iconBtn}
          >
            <Ionicons
              name="git-compare-outline"
              size={18}
              color={diff.visible ? theme.accent : theme.fgDim}
            />
          </Pressable>
          <Pressable
            onPress={() => void save()}
            disabled={saving || !dirty}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Save file"
            accessibilityState={{ disabled: saving || !dirty }}
            style={styles.iconBtn}
          >
            {saving ? (
              <ActivityIndicator size="small" color={theme.fg} />
            ) : (
              <Ionicons
                name="save-outline"
                size={18}
                color={dirty ? theme.ok : theme.fgDim}
              />
            )}
          </Pressable>
        </View>

        {diff.visible ? (
          <View style={styles.fill}>
            {diff.loading ? (
              <View style={styles.center}>
                <ActivityIndicator color={theme.fgDim} />
              </View>
            ) : diff.error ? (
              <Text style={styles.notice}>{diff.error}</Text>
            ) : (
              <DiffView diff={diff.text} />
            )}
          </View>
        ) : (
          <CodeEditor
            path={openFile.path}
            value={openFile.value}
            onChange={(value) =>
              setOpenFile((f) => (f && f.value !== value ? { ...f, value } : f))
            }
          />
        )}
      </Screen>
    );
  }

  const promptTitle =
    prompt?.mode === "file"
      ? "New file"
      : prompt?.mode === "dir"
        ? "New folder"
        : "Rename";

  return (
    <Screen
      title="Code"
      subtitle={project?.name ?? "—"}
      icon={
        project ? (
          <ProjectAvatar projectId={project.id} name={project.name} style={{ width: 22, height: 22, borderRadius: 6 }} />
        ) : undefined
      }
      right={
        <View style={styles.headerActions}>
          <Pressable
            onPress={() => setCreateOpen(true)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="New file or folder"
          >
            <Ionicons name="add" size={22} color={theme.accent} />
          </Pressable>
          <Pressable onPress={refresh} hitSlop={8}>
            <Text style={styles.link}>Refresh</Text>
          </Pressable>
        </View>
      }
    >
      <View style={styles.searchBar}>
        <Ionicons name="search" size={15} color={theme.fgDim} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search files"
          placeholderTextColor={theme.fgDim}
          style={styles.searchInput}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {query ? (
          <Pressable onPress={() => setQuery("")} hitSlop={8}>
            <Ionicons name="close-circle" size={16} color={theme.fgDim} />
          </Pressable>
        ) : null}
      </View>

      <FileTree
        rows={rows}
        onPress={onRowPress}
        onLongPress={setMenuRow}
        refreshing={!ready || searching}
        onRefresh={active ? undefined : refresh}
        emptyText={
          active
            ? searching
              ? "Searching…"
              : "No matches"
            : (error ?? "This folder is empty")
        }
      />

      <Sheet visible={menuRow !== null} onClose={() => setMenuRow(null)} detents={[0.4]}>
        <View style={styles.sheetBody}>
          <Text style={styles.sheetTitle} numberOfLines={1}>
            {menuRow?.name}
          </Text>
          {menuRow?.kind === "dir" ? (
            <>
              <SheetButton
                icon="document-outline"
                label="New file"
                onPress={() => {
                  const row = menuRow;
                  setMenuRow(null);
                  if (row) setPrompt({ mode: "file", dir: row.path });
                }}
              />
              <SheetButton
                icon="folder-outline"
                label="New folder"
                onPress={() => {
                  const row = menuRow;
                  setMenuRow(null);
                  if (row) setPrompt({ mode: "dir", dir: row.path });
                }}
              />
            </>
          ) : null}
          <SheetButton
            icon="create-outline"
            label="Rename"
            onPress={() => {
              const row = menuRow;
              setMenuRow(null);
              if (row) setPrompt({ mode: "rename", path: row.path, name: row.name });
            }}
          />
          <SheetButton
            icon="trash-outline"
            label="Delete"
            danger
            onPress={() => {
              const row = menuRow;
              setMenuRow(null);
              if (row) confirmDelete(row);
            }}
          />
        </View>
      </Sheet>

      <Sheet visible={createOpen} onClose={() => setCreateOpen(false)} detents={[0.4]}>
        <View style={styles.sheetBody}>
          <Text style={styles.sheetTitle}>Project root</Text>
          <SheetButton
            icon="document-outline"
            label="New file"
            onPress={() => {
              setCreateOpen(false);
              setPrompt({ mode: "file", dir: "" });
            }}
          />
          <SheetButton
            icon="folder-outline"
            label="New folder"
            onPress={() => {
              setCreateOpen(false);
              setPrompt({ mode: "dir", dir: "" });
            }}
          />
        </View>
      </Sheet>

      <PromptModal
        visible={prompt !== null}
        title={promptTitle}
        placeholder={prompt?.mode === "rename" ? undefined : "name"}
        initialValue={prompt?.mode === "rename" ? prompt.name : ""}
        confirmLabel={prompt?.mode === "rename" ? "Rename" : "Create"}
        onCancel={() => setPrompt(null)}
        onSubmit={(value) => void submitPrompt(value)}
      />
    </Screen>
  );
}

function SheetButton({
  icon,
  label,
  danger,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  danger?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.sheetBtn, pressed && styles.pressed]}>
      <Ionicons name={icon} size={17} color={danger ? theme.danger : theme.fg} />
      <Text style={[styles.sheetBtnText, danger && styles.danger]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  notice: { color: theme.fgDim, fontSize: 13, padding: theme.pad },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 16 },
  link: { color: theme.accent, fontSize: 13 },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    margin: theme.pad,
    paddingHorizontal: 10,
    minHeight: 40,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    backgroundColor: theme.bgAlt,
  },
  searchInput: { flex: 1, color: theme.fg, fontSize: 13, paddingVertical: 0 },
  editorHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border,
  },
  editorName: {
    flex: 1,
    color: theme.fg,
    fontSize: 12,
    fontFamily: theme.mono,
  },
  iconBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  dirtyDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: theme.warn,
  },
  sheetBody: { padding: theme.pad, gap: 2 },
  sheetTitle: {
    color: theme.fgDim,
    fontSize: 12,
    fontFamily: theme.mono,
    marginBottom: 6,
  },
  sheetBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 46,
    paddingHorizontal: 6,
  },
  sheetBtnText: { color: theme.fg, fontSize: 14 },
  danger: { color: theme.danger },
  pressed: { opacity: 0.6 },
});
