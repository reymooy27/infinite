import type { CreateProjectInput } from "@infinite/shared";
import { type ComponentProps, useEffect, useState } from "react";
import { Text, TextInput } from "@/components/Text";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { projectsApi } from "@/api/endpoints";
import { useAppStore } from "@/stores/useAppStore";
import { theme } from "@/theme";

export default function ProjectsScreen() {
  const projects = useAppStore((s) => s.projects);
  const connections = useAppStore((s) => s.connections);
  const activeId = useAppStore((s) => s.activeProjectId);
  const loading = useAppStore((s) => s.loading);
  const error = useAppStore((s) => s.error);
  const fetchProjects = useAppStore((s) => s.fetchProjects);
  const fetchConnections = useAppStore((s) => s.fetchConnections);
  const setActiveProject = useAppStore((s) => s.setActiveProject);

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
          <View key={p.id} style={[styles.card, active && styles.cardActive]}>
            <View style={styles.cardHead}>
              <Text style={styles.name} numberOfLines={1}>
                {p.name}
              </Text>
              {active ? <Text style={styles.badge}>ACTIVE</Text> : null}
            </View>
            <Text style={styles.meta} numberOfLines={1}>
              {p.directory || "no directory"} ·{" "}
              {p.connectionId ? `conn #${p.connectionId}` : "no connection"}
            </Text>
            <View style={styles.actions}>
              {active ? null : (
                <Btn label="Use project" primary onPress={() => setActiveProject(p.id)} />
              )}
              <Btn
                label="Delete"
                danger
                onPress={() => remove(p.id, p.name)}
              />
            </View>
          </View>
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

function Btn({
  label,
  onPress,
  primary,
  danger,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  danger?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.btn,
        primary && styles.btnPrimary,
        danger && styles.btnDanger,
        pressed && styles.pressed,
      ]}
    >
      <Text
        style={[
          styles.btnText,
          primary && styles.btnTextPrimary,
          danger && styles.btnTextDanger,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  list: { padding: theme.pad, gap: 12 },
  addBtn: {
    borderWidth: 1,
    borderColor: theme.border,
    borderStyle: "dashed",
    borderRadius: theme.radius,
    paddingVertical: 14,
    alignItems: "center",
    minHeight: 48,
    justifyContent: "center",
  },
  addText: { color: theme.accent, fontWeight: "600" },
  form: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    padding: theme.pad,
    gap: 12,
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
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    padding: 12,
    gap: 6,
  },
  cardActive: { borderColor: theme.accent },
  cardHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  name: { color: theme.fg, fontWeight: "600", flex: 1 },
  badge: {
    color: theme.accent,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1,
    borderWidth: 1,
    borderColor: theme.accent,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  meta: { color: theme.fgDim, fontSize: 12, fontFamily: theme.mono },
  actions: { flexDirection: "row", gap: 8, marginTop: 6 },
  btn: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: "center",
  },
  btnPrimary: { backgroundColor: theme.primary, borderColor: theme.primary },
  btnDanger: { borderColor: theme.danger },
  btnText: { color: theme.fg, fontWeight: "600" },
  btnTextPrimary: { color: theme.onPrimary },
  btnTextDanger: { color: theme.danger },
  dim: { color: theme.fgDim },
  error: { color: theme.danger },
  loading: { marginTop: 8 },
  pressed: { opacity: 0.7 },
});
