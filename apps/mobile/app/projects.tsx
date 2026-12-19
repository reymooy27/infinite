import type { CreateProjectInput } from "@infinite/shared";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { type ComponentProps, useEffect, useState } from "react";
import { Text, TextInput } from "@/components/Text";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { projectsApi } from "@/api/endpoints";
import { ProjectAvatar } from "@/components/ProjectAvatar";
import { DirectoryPickerSheet } from "@/components/DirectoryPickerSheet";
import { useAppStore } from "@/stores/useAppStore";
import { theme } from "@/theme";

function nameFromPath(value: string): string {
  const trimmed = value.replace(/\/+$/, "");
  return trimmed.split("/").filter(Boolean).pop() ?? "";
}

export default function ProjectsScreen() {
  const projects = useAppStore((s) => s.projects);
  const activeId = useAppStore((s) => s.activeProjectId);
  const loading = useAppStore((s) => s.loading);
  const error = useAppStore((s) => s.error);
  const fetchProjects = useAppStore((s) => s.fetchProjects);
  const fetchConnections = useAppStore((s) => s.fetchConnections);
  const setActiveProject = useAppStore((s) => s.setActiveProject);
  const router = useRouter();

  const [showForm, setShowForm] = useState(false);

  useEffect(() => {
    void fetchProjects();
    void fetchConnections();
  }, [fetchProjects, fetchConnections]);

  const remove = (id: string, name: string) => {
    Alert.alert("Delete project", `Remove "${name}"?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await projectsApi.remove(id);
            await fetchProjects();
          } catch (e) {
            Alert.alert(
              "Delete failed",
              e instanceof Error ? e.message : String(e),
            );
          }
        },
      },
    ]);
  };

  return (
    <ScrollView
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <Pressable
        onPress={() => setShowForm((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={showForm ? "Cancel new project" : "Add project"}
        style={({ pressed }) => [styles.addBtn, pressed && styles.pressed]}
      >
        <Text style={styles.addText}>
          {showForm ? "Cancel" : "New project"}
        </Text>
      </Pressable>

      {showForm ? (
        <ProjectForm
          onSaved={async () => {
            setShowForm(false);
            await fetchProjects();
          }}
        />
      ) : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading && projects.length === 0 ? (
        <ActivityIndicator color={theme.accent} style={styles.loading} />
      ) : null}

      {projects.map((p) => {
        const active = p.id === activeId;
        return (
          <Pressable
            key={p.id}
            onPress={() => {
              setActiveProject(p.id);
              router.navigate("/");
            }}
            accessibilityRole="button"
            accessibilityLabel={`Open ${p.name}`}
            style={({ pressed }) => [
              styles.card,
              active && styles.cardActive,
              pressed && styles.pressed,
            ]}
          >
            <ProjectAvatar projectId={p.id} name={p.name} style={styles.cardIcon} />
            <View style={styles.cardText}>
              <View style={styles.nameRow}>
                <Text style={styles.name} numberOfLines={1}>
                  {p.name}
                </Text>
                {active ? <Text style={styles.badge}>ACTIVE</Text> : null}
              </View>
              <Text style={styles.meta} numberOfLines={1}>
                {p.connectionId ? `conn #${p.connectionId}` : "no connection"}
              </Text>
            </View>
            <Pressable
              onPress={() => remove(p.id, p.name)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={`Delete ${p.name}`}
              style={({ pressed }) => [styles.trashBtn, pressed && styles.pressed]}
            >
              <Ionicons name="trash-outline" size={18} color={theme.danger} />
            </Pressable>
          </Pressable>
        );
      })}

      {!loading && projects.length === 0 ? (
        <Text style={styles.dim}>
          No projects yet. Create one to group a directory + connection.
        </Text>
      ) : null}
    </ScrollView>
  );
}

function ProjectForm({ onSaved }: { onSaved: () => Promise<void> | void }) {
  const connections = useAppStore((s) => s.connections);
  const createProject = useAppStore((s) => s.createProject);

  const [name, setName] = useState("");
  const [directory, setDirectory] = useState("");
  const [connectionId, setConnectionId] = useState<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!name.trim()) {
      setError("Name is required.");
      return;
    }
    setBusy(true);
    setError(null);
    const input: CreateProjectInput = {
      name: name.trim(),
      ...(directory.trim() && { directory: directory.trim() }),
      ...(connectionId != null && { connectionId }),
    };
    const created = await createProject(input);
    setBusy(false);
    if (!created) {
      setError(useAppStore.getState().error ?? "Failed to create project.");
      return;
    }
    await onSaved();
  };

  return (
    <View style={styles.form}>
      <Field label="Name" value={name} onChangeText={setName} placeholder="my-app" />
      <Field
        label="Directory"
        value={directory}
        onChangeText={setDirectory}
        placeholder="/home/me/my-app"
        autoCapitalize="none"
      />

      <Pressable
        onPress={() => setPickerOpen(true)}
        disabled={connections.length === 0}
        accessibilityRole="button"
        accessibilityLabel="Browse server folder"
        style={({ pressed }) => [
          styles.browseBtn,
          connections.length === 0 && styles.disabled,
          pressed && styles.pressed,
        ]}
      >
        <Ionicons name="folder-outline" size={15} color={theme.accent} />
        <Text style={styles.browseBtnText}>
          {connections.length === 0
            ? "Add a connection to browse"
            : "Browse server folder"}
        </Text>
      </Pressable>

      <View style={styles.field}>
        <Text style={styles.fieldLabel}>Connection</Text>
        <View style={styles.chips}>
          <Chip
            label="None"
            active={connectionId == null}
            onPress={() => setConnectionId(null)}
          />
          {connections.map((c) => (
            <Chip
              key={c.id}
              label={c.name}
              active={connectionId === c.id}
              onPress={() => setConnectionId(c.id)}
            />
          ))}
        </View>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Pressable
        onPress={() => void submit()}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel="Create project"
        style={({ pressed }) => [
          styles.save,
          busy && styles.saveDisabled,
          pressed && styles.pressed,
        ]}
      >
        {busy ? (
          <ActivityIndicator color={theme.onPrimary} />
        ) : (
          <Text style={styles.saveText}>Create project</Text>
        )}
      </Pressable>

      <DirectoryPickerSheet
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        initialPath={directory}
        connectionId={
          pickerOpen ? (connectionId ?? connections[0]?.id ?? null) : null
        }
        onPick={(path, connId) => {
          setDirectory(path);
          if (connId != null) setConnectionId(connId);
          setName((n) => (n.trim() ? n : nameFromPath(path)));
          setPickerOpen(false);
        }}
      />
    </View>
  );
}

function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={[styles.chip, active && styles.chipActive]}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]}>
        {label}
      </Text>
    </Pressable>
  );
}

function Field({
  label,
  ...props
}: {
  label: string;
} & ComponentProps<typeof TextInput>) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        {...props}
        style={[styles.input, props.multiline && styles.inputMultiline]}
        placeholderTextColor={theme.fgDim}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  list: { padding: theme.pad, gap: 8 },
  addBtn: {
    borderWidth: 1,
    borderColor: theme.border,
    borderStyle: "dashed",
    borderRadius: theme.radius,
    paddingVertical: 12,
    alignItems: "center",
    minHeight: 44,
    justifyContent: "center",
  },
  addText: { color: theme.accent, fontWeight: "600" },
  form: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    padding: theme.pad,
    gap: 10,
    backgroundColor: theme.bgAlt,
  },
  field: { gap: 6 },
  fieldLabel: { color: theme.fgDim, fontSize: 12, fontWeight: "600" },
  input: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    padding: 12,
    color: theme.fg,
    backgroundColor: theme.bg,
    minHeight: 46,
  },
  inputMultiline: { minHeight: 96, textAlignVertical: "top" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 40,
    justifyContent: "center",
  },
  chipActive: { backgroundColor: theme.primary, borderColor: theme.primary },
  chipText: { color: theme.fgDim, fontWeight: "600" },
  chipTextActive: { color: theme.onPrimary },
  browseBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    paddingVertical: 12,
    minHeight: 44,
  },
  browseBtnText: { color: theme.accent, fontWeight: "600", fontSize: 13 },
  save: {
    backgroundColor: theme.primary,
    borderRadius: theme.radius,
    padding: 14,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
  },
  saveDisabled: { opacity: 0.6 },
  saveText: { color: theme.onPrimary, fontWeight: "600" },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  cardActive: { borderColor: theme.accent },
  cardIcon: { width: 22, height: 22, borderRadius: 5 },
  cardText: { flex: 1, gap: 2 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: { color: theme.fg, fontWeight: "600", flexShrink: 1 },
  badge: {
    color: theme.accent,
    fontSize: 9,
    fontWeight: "700",
    letterSpacing: 1,
    borderWidth: 1,
    borderColor: theme.accent,
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  meta: { color: theme.fgDim, fontSize: 11, fontFamily: theme.mono },
  trashBtn: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.radius,
  },
  dim: { color: theme.fgDim },
  error: { color: theme.danger },
  loading: { marginTop: 8 },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.7 },
});
