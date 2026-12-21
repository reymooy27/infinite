import type { CreateConnectionInput, SSHConnection } from "@infinite/shared";
import { useRouter } from "expo-router";
import { type ComponentProps, useEffect, useState } from "react";
import { Text, TextInput } from "@/components/Text";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { connectionsApi } from "@/api/endpoints";
import { DirectoryPickerSheet } from "@/components/DirectoryPickerSheet";
import { useAppStore } from "@/stores/useAppStore";
import { theme } from "@/theme";

function nameFromPath(value: string): string {
  return value.replace(/\/+$/, "").split("/").filter(Boolean).pop() ?? "";
}

export default function ConnectionsScreen() {
  const router = useRouter();
  const connections = useAppStore((s) => s.connections);
  const activeId = useAppStore((s) => s.activeConnectionId);
  const loading = useAppStore((s) => s.loading);
  const error = useAppStore((s) => s.error);
  const fetchConnections = useAppStore((s) => s.fetchConnections);
  const fetchProjects = useAppStore((s) => s.fetchProjects);
  const setActiveConnection = useAppStore((s) => s.setActiveConnection);
  const setActiveProject = useAppStore((s) => s.setActiveProject);

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<SSHConnection | null>(null);
  const [connectingId, setConnectingId] = useState<number | null>(null);

  useEffect(() => {
    void fetchConnections();
    void fetchProjects();
  }, [fetchConnections, fetchProjects]);

  const connect = (id: number) => {
    setConnectingId(id);
  };

  const setupProject = async (path: string) => {
    const id = connectingId;
    if (id == null) return;
    setConnectingId(null);
    setActiveConnection(id);
    const store = useAppStore.getState();
    const match = store.projects.find(
      (p) => p.connectionId === id && p.directory === path,
    );
    if (match) {
      setActiveProject(match.id);
    } else {
      await store.createProject({
        name: nameFromPath(path) || `conn-${id}`,
        directory: path,
        connectionId: id,
      });
    }
    router.navigate("/");
  };

  const remove = (id: number, name: string) => {
    Alert.alert("Delete connection", `Remove "${name}"?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await connectionsApi.remove(id);
            await fetchConnections();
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
        onPress={() => {
          setShowForm((v) => !v);
          setEditing(null);
        }}
        accessibilityRole="button"
        accessibilityLabel={showForm ? "Cancel new connection" : "Add connection"}
        style={({ pressed }) => [styles.addBtn, pressed && styles.pressed]}
      >
        <Text style={styles.addText}>
          {showForm ? "Cancel" : "Add connection"}
        </Text>
      </Pressable>

      {showForm || editing ? (
        <ConnectionForm
          key={editing?.id ?? "new"}
          connection={editing ?? undefined}
          onCancel={() => {
            setShowForm(false);
            setEditing(null);
          }}
          onSaved={async () => {
            setShowForm(false);
            setEditing(null);
            await fetchConnections();
          }}
        />
      ) : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading && connections.length === 0 ? (
        <ActivityIndicator color={theme.accent} style={styles.loading} />
      ) : null}

      {connections.map((c) => {
        const active = c.id === activeId;
        return (
          <View key={c.id} style={[styles.card, active && styles.cardActive]}>
            <View style={styles.cardHead}>
              <Text style={styles.name} numberOfLines={1}>
                {c.name}
              </Text>
              {active ? <Text style={styles.badge}>ACTIVE</Text> : null}
            </View>
            <Text style={styles.meta} numberOfLines={1}>
              {c.username}@{c.host}:{c.port} · {c.authType}
            </Text>
            <View style={styles.actions}>
              <Btn
                label={active ? "Open project" : "Connect"}
                primary
                onPress={() => connect(c.id)}
              />
              <Btn
                label="Edit"
                onPress={() => {
                  setShowForm(false);
                  setEditing(c);
                }}
              />
              <Btn
                label="Delete"
                danger
                onPress={() => remove(c.id, c.name)}
              />
            </View>
          </View>
        );
      })}

      {!loading && connections.length === 0 ? (
        <Text style={styles.dim}>
          No connections yet. Add one to start a terminal session.
        </Text>
      ) : null}

      <DirectoryPickerSheet
        visible={connectingId != null}
        onClose={() => setConnectingId(null)}
        initialPath=""
        connectionId={connectingId}
        onPick={(path) => void setupProject(path)}
      />
    </ScrollView>
  );
}

function ConnectionForm({
  connection,
  onSaved,
  onCancel,
}: {
  connection?: SSHConnection;
  onSaved: () => Promise<void> | void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(connection?.name ?? "");
  const [host, setHost] = useState(connection?.host ?? "");
  const [port, setPort] = useState(String(connection?.port ?? 22));
  const [username, setUsername] = useState(connection?.username ?? "");
  const [authType, setAuthType] = useState<"password" | "key">(
    connection?.authType === "key" ? "key" : "password",
  );
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!name.trim() || !host.trim() || !username.trim()) {
      setError("Name, host and username are required.");
      return;
    }
    const secretRequired = !connection || connection.authType !== authType;
    if (secretRequired && !secret.trim()) {
      setError(authType === "password" ? "Password required." : "Key required.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const input: CreateConnectionInput = {
        name: name.trim(),
        host: host.trim(),
        port: Number(port) || 22,
        username: username.trim(),
        authType,
        ...(authType === "password"
          ? { password: secret }
          : { privateKey: secret }),
      };
      if (connection) await connectionsApi.update(connection.id, input);
      else await connectionsApi.create(input);
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.form}>
      <View style={styles.formHead}>
        <Text style={styles.formTitle}>
          {connection ? "Edit connection" : "New connection"}
        </Text>
        <Pressable
          onPress={onCancel}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Cancel"
        >
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
      </View>
      <Field label="Name" value={name} onChangeText={setName} placeholder="prod-vps" />
      <Field
        label="Host"
        value={host}
        onChangeText={setHost}
        placeholder="192.168.1.20"
        autoCapitalize="none"
      />
      <Field
        label="Port"
        value={port}
        onChangeText={setPort}
        placeholder="22"
        keyboardType="number-pad"
      />
      <Field
        label="Username"
        value={username}
        onChangeText={setUsername}
        placeholder="root"
        autoCapitalize="none"
      />

      <View style={styles.segment}>
        {(["password", "key"] as const).map((t) => (
          <Pressable
            key={t}
            onPress={() => setAuthType(t)}
            accessibilityRole="button"
            accessibilityState={{ selected: authType === t }}
            style={[styles.segmentItem, authType === t && styles.segmentItemActive]}
          >
            <Text
              style={[
                styles.segmentText,
                authType === t && styles.segmentTextActive,
              ]}
            >
              {t === "password" ? "Password" : "Private key"}
            </Text>
          </Pressable>
        ))}
      </View>

      <Field
        label={authType === "password" ? "Password" : "Private key"}
        value={secret}
        onChangeText={setSecret}
        placeholder={
          connection
            ? "Leave blank to keep current"
            : authType === "password"
              ? "••••••••"
              : "-----BEGIN OPENSSH…"
        }
        secureTextEntry={authType === "password"}
        autoCapitalize="none"
        multiline={authType === "key"}
      />

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Pressable
        onPress={() => void submit()}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={connection ? "Save changes" : "Save connection"}
        style={({ pressed }) => [
          styles.save,
          busy && styles.saveDisabled,
          pressed && styles.pressed,
        ]}
      >
        {busy ? (
          <ActivityIndicator color={theme.onPrimary} />
        ) : (
          <Text style={styles.saveText}>
            {connection ? "Save changes" : "Save connection"}
          </Text>
        )}
      </Pressable>
    </View>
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
  segment: {
    flexDirection: "row",
    gap: 4,
    backgroundColor: theme.bg,
    borderRadius: 8,
    padding: 4,
    borderWidth: 1,
    borderColor: theme.border,
  },
  segmentItem: {
    flex: 1,
    paddingVertical: 10,
    alignItems: "center",
    borderRadius: 6,
    minHeight: 40,
    justifyContent: "center",
  },
  segmentItemActive: { backgroundColor: theme.primary },
  segmentText: { color: theme.fgDim, fontWeight: "600" },
  segmentTextActive: { color: theme.onPrimary },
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
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 6 },
  formHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  formTitle: { color: theme.fg, fontSize: 14, fontWeight: "600" },
  cancelText: { color: theme.fgDim, fontSize: 13 },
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
