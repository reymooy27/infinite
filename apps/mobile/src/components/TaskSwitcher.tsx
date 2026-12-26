import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Text, TextInput } from "@/components/Text";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { PromptModal } from "@/code/PromptModal";
import { Sheet } from "@/components/Sheet";
import { useAppStore } from "@/stores/useAppStore";
import { theme } from "@/theme";

export function TaskSwitcher() {
  const projectId = useAppStore((s) => s.activeProjectId);
  const tasks = useAppStore((s) => s.tasks);
  const activeTaskId = useAppStore((s) => s.activeTaskId);
  const setActiveTask = useAppStore((s) => s.setActiveTask);
  const createTask = useAppStore((s) => s.createTask);
  const deleteTask = useAppStore((s) => s.deleteTask);
  const [open, setOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const activeTask = tasks.find((t) => t.id === activeTaskId) ?? null;

  if (!projectId) return null;

  const submitCreate = async (name: string) => {
    setCreateOpen(false);
    setBusy(true);
    const task = await createTask(projectId, name);
    if (task) {
      setActiveTask(task.id);
      setOpen(false);
    }
    setBusy(false);
  };

  const remove = (taskId: string, name: string) => {
    Alert.alert(
      `Delete "${name}"?`,
      "The task worktree is removed. Uncommitted changes block deletion.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setBusy(true);
            let err = await deleteTask(projectId, taskId);
            if (err && /--force|modified|untracked/i.test(err)) {
              err = await deleteTask(projectId, taskId, true);
            }
            if (err) Alert.alert("Delete failed", err);
            setBusy(false);
          },
        },
      ],
    );
  };

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={activeTask ? `Task ${activeTask.name}` : "Project root"}
        style={[styles.pill, activeTask && styles.pillTask]}
      >
        <Ionicons
          name="git-branch-outline"
          size={12}
          color={activeTask ? theme.accent : theme.fgDim}
        />
        <Text style={[styles.pillText, activeTask && styles.pillTextTask]} numberOfLines={1}>
          {activeTask?.name ?? "Project root"}
        </Text>
        <Ionicons name="chevron-down" size={10} color={theme.fgDim} />
      </Pressable>

      <Sheet visible={open} onClose={() => setOpen(false)} detents={[0.55, 0.9]}>
        <View style={styles.container}>
          <View style={styles.header}>
            <Text style={styles.title}>Workspace</Text>
            <Pressable onPress={() => setCreateOpen(true)} disabled={busy} hitSlop={8} style={styles.newBtn}>
              <Ionicons name="add" size={16} color={theme.fg} />
              <Text style={styles.newText}>New task</Text>
            </Pressable>
            <Pressable onPress={() => setOpen(false)} hitSlop={10} style={styles.close}>
              <Ionicons name="close" size={18} color={theme.fgDim} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.list}>
            <Pressable
              onPress={() => {
                setActiveTask(null);
                setOpen(false);
              }}
              style={[styles.row, !activeTaskId && styles.rowActive]}
            >
              <Ionicons name="folder-outline" size={15} color={theme.fgDim} />
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>Project root</Text>
                <Text style={styles.rowMeta}>Shared checkout</Text>
              </View>
              {!activeTaskId ? <Ionicons name="checkmark" size={15} color={theme.ok} /> : null}
            </Pressable>
            {tasks.map((task) => (
              <View key={task.id} style={[styles.row, activeTaskId === task.id && styles.rowActive]}>
                <Pressable
                  style={styles.rowMain}
                  onPress={() => {
                    setActiveTask(task.id);
                    setOpen(false);
                  }}
                >
                  <Ionicons name="git-branch-outline" size={15} color={theme.accent} />
                  <View style={styles.rowText}>
                    <Text style={styles.rowTitle} numberOfLines={1}>{task.name}</Text>
                    <Text style={styles.rowMeta} numberOfLines={1}>
                      {task.branch}{task.port ? ` · :${task.port}` : ""}
                    </Text>
                  </View>
                  {activeTaskId === task.id ? <Ionicons name="checkmark" size={15} color={theme.ok} /> : null}
                </Pressable>
                <Pressable
                  onPress={() => remove(task.id, task.name)}
                  disabled={busy}
                  hitSlop={10}
                  style={styles.delete}
                  accessibilityLabel={`Delete task ${task.name}`}
                >
                  <Ionicons name="trash-outline" size={15} color={theme.fgDim} />
                </Pressable>
              </View>
            ))}
            {tasks.length === 0 ? <Text style={styles.empty}>No tasks yet.</Text> : null}
            {busy ? <ActivityIndicator color={theme.fgDim} style={styles.spinner} /> : null}
          </ScrollView>
        </View>
      </Sheet>

      <PromptModal
        visible={createOpen}
        title="New task"
        placeholder="Task name (e.g. fix login bug)"
        confirmLabel="Create worktree"
        onCancel={() => setCreateOpen(false)}
        onSubmit={(value) => void submitCreate(value)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: 150,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  pillTask: { borderColor: `${theme.accent}88`, backgroundColor: `${theme.accent}18` },
  pillText: { color: theme.fgDim, fontSize: 11, flexShrink: 1 },
  pillTextTask: { color: theme.accent },
  container: { flex: 1, paddingHorizontal: theme.pad },
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingBottom: 10 },
  title: { color: theme.fg, fontSize: 16, fontWeight: "700", flex: 1 },
  newBtn: { flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 10, paddingVertical: 6, borderRadius: theme.radius, backgroundColor: theme.bgElevated },
  newText: { color: theme.fg, fontSize: 12, fontWeight: "600" },
  close: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  list: { gap: 4, paddingBottom: 24 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: theme.radius, paddingHorizontal: 10, paddingVertical: 10 },
  rowActive: { backgroundColor: `${theme.accent}1f` },
  rowMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  rowText: { flex: 1, minWidth: 0 },
  rowTitle: { color: theme.fg, fontSize: 14 },
  rowMeta: { color: theme.fgDim, fontSize: 11, marginTop: 2 },
  delete: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
  empty: { color: theme.fgDim, fontSize: 12, padding: 10 },
  spinner: { marginTop: 12 },
});
