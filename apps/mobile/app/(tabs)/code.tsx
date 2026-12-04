import { StyleSheet, Text, View } from "react-native";
import { Screen } from "@/components/Screen";
import { theme } from "@/theme";

export default function CodeScreen() {
  return (
    <Screen title="Code" subtitle="File explorer + editor">
      <View style={styles.body}>
        <Text style={styles.dim}>
          CodeMirror 6 in a WebView / Expo DOM component mounts here.
        </Text>
        <Text style={styles.dim}>
          Read/write via filesApi; diff overlay via git/file-head. See DESIGN §5.4.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, padding: theme.pad, gap: 8 },
  dim: { color: theme.fgDim, fontSize: 13, lineHeight: 20 },
});
