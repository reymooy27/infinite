import { useRouter } from "expo-router";
import { useCallback, useEffect } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { opencodeApi } from "@/api/endpoints";
import { Screen } from "@/components/Screen";
import { useAppStore } from "@/stores/useAppStore";
import { theme } from "@/theme";

export default function AgentScreen() {
  const router = useRouter();
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const project = useAppStore(
    (s) => s.projects.find((p) => p.id === s.activeProjectId) ?? null,
  );
  const fetchProjects = useAppStore((s) => s.fetchProjects);

  useEffect(() => {
    void fetchProjects();
  }, [fetchProjects]);

  const start = useCallback(async () => {
    if (!activeProjectId) {
      Alert.alert("No project", "Create a project on the server first.");
      return;
    }
    try {
      const res = await opencodeApi.start(activeProjectId);
      Alert.alert(
        "OpenCode",
        res.running ? `running on :${res.port ?? "?"}` : "not running",
      );
    } catch (e) {
      Alert.alert("OpenCode error", e instanceof Error ? e.message : String(e));
    }
  }, [activeProjectId]);

  return (
    <Screen
      title="Agent"
      subtitle={project ? project.name : "No project selected"}
      right={
        <View style={styles.headerActions}>
          <Pressable onPress={() => router.navigate("/projects")}>
            <Text style={styles.link}>Switch</Text>
          </Pressable>
          <Pressable onPress={() => void fetchProjects()}>
            <Text style={styles.link}>Reload</Text>
          </Pressable>
        </View>
      }
    >
      <View style={styles.body}>
        <Pressable style={styles.primary} onPress={() => void start()}>
          <Text style={styles.primaryText}>Start OpenCode session</Text>
        </Pressable>

        <Text style={styles.hint}>
          Chat UI (SSE stream, markdown, permissions) ports here. See DESIGN §5.2.
        </Text>

        <Text style={styles.hint}>
          System Monitor, Docker, Connections and Settings live in the sidebar
          (top-left menu).
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerActions: { flexDirection: "row", gap: 16, alignItems: "center" },
  body: { flex: 1, padding: theme.pad, gap: 12 },
  primary: {
    backgroundColor: theme.accent,
    padding: 14,
    borderRadius: theme.radius,
    alignItems: "center",
  },
  primaryText: { color: "#fff", fontWeight: "600" },
  hint: { color: theme.fgDim, fontSize: 12, lineHeight: 18 },
  link: { color: theme.accent },
});
