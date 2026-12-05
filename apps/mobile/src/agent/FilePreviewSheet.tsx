import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import { Text } from "@/components/Text";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Sheet } from "@/components/Sheet";
import { filesApi } from "@/api/endpoints";
import { theme } from "@/theme";

interface FilePreviewSheetProps {
  visible: boolean;
  onClose: () => void;
  projectId: string | null;
  connectionId: number | null;
  path: string | null;
}

export function FilePreviewSheet({
  visible,
  onClose,
  projectId,
  connectionId,
  path,
}: FilePreviewSheetProps) {
  const scrollRef = useRef<any>(null);
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible || !path || !projectId) return;
    let live = true;
    setLoading(true);
    setError(null);
    setContent("");
    filesApi
      .read(projectId, path, connectionId)
      .then((res) => {
        if (live) setContent(res.content);
      })
      .catch((e) => {
        if (live) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [visible, path, projectId, connectionId]);

  const lines = content.split("\n");

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      detents={[0.75, 0.95]}
      scrollableRef={scrollRef}
    >
      <View style={styles.container}>
        <View style={styles.header}>
          <Ionicons name="document-text-outline" size={16} color={theme.accent} />
          <Text style={styles.path} numberOfLines={1}>
            {path ?? "File"}
          </Text>
          <Pressable onPress={onClose} hitSlop={10} style={styles.close}>
            <Ionicons name="close" size={18} color={theme.fgDim} />
          </Pressable>
        </View>

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={theme.fgDim} />
          </View>
        ) : error ? (
          <View style={styles.center}>
            <Text style={styles.error}>{error}</Text>
          </View>
        ) : (
          <ScrollView ref={scrollRef} style={styles.scroll}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.code}>
                {lines.map((line, i) => (
                  <View key={i} style={styles.lineRow}>
                    <Text style={styles.lineNo}>{i + 1}</Text>
                    <Text style={styles.lineText} selectable>
                      {line || " "}
                    </Text>
                  </View>
                ))}
              </View>
            </ScrollView>
          </ScrollView>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: theme.pad },
  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingBottom: 10 },
  path: { color: theme.fg, fontFamily: theme.mono, fontSize: 12, flex: 1 },
  close: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  error: { color: theme.danger, fontSize: 13, textAlign: "center" },
  scroll: { flex: 1 },
  code: { paddingBottom: 24 },
  lineRow: { flexDirection: "row" },
  lineNo: {
    width: 44,
    textAlign: "right",
    paddingRight: 10,
    color: "#555555",
    fontFamily: theme.mono,
    fontSize: 12,
    lineHeight: 18,
  },
  lineText: {
    color: "#d8d8d8",
    fontFamily: theme.mono,
    fontSize: 12,
    lineHeight: 18,
  },
});