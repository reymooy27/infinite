import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Screen } from "@/components/Screen";
import { useAppStore } from "@/stores/useAppStore";
import { theme } from "@/theme";
import { TerminalView } from "@/terminal/TerminalView";

export default function TerminalScreen() {
  const connection = useAppStore(
    (s) =>
      s.connections.find((c) => c.id === s.activeConnectionId) ??
      s.connections[0] ??
      null,
  );
  const project = useAppStore((s) => s.projects.find((p) => p.id === s.activeProjectId) ?? null);
  const fetchConnections = useAppStore((s) => s.fetchConnections);
  const fetchProjects = useAppStore((s) => s.fetchProjects);

  useEffect(() => {
    void fetchConnections();
    void fetchProjects();
  }, [fetchConnections, fetchProjects]);

  if (!connection) {
    return (
      <Screen title="Terminal" subtitle="No SSH connection">
        <View style={styles.empty}>
          <Text style={styles.dim}>Add an SSH connection first.</Text>
        </View>
      </Screen>
    );
  }

  return (
    <Screen title="Terminal" subtitle={connection.name}>
      <TerminalView
        connectionId={connection.id}
        tabId="tab-1"
        directory={project?.directory ?? undefined}
        projectId={project?.id}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  empty: { flex: 1, alignItems: "center", justifyContent: "center" },
  dim: { color: theme.fgDim },
});
