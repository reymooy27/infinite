import { useMemo } from "react";
import { Text } from "@/components/Text";
import { ScrollView, StyleSheet, View } from "react-native";
import { theme } from "@/theme";

const COLORS = {
  add: theme.diffAdd,
  del: theme.diffDel,
  hunk: theme.diffHunk,
  meta: theme.fgDim,
  ctx: theme.fg,
} as const;

function lineColor(line: string): string {
  if (line.startsWith("+") && !line.startsWith("+++")) return COLORS.add;
  if (line.startsWith("-") && !line.startsWith("---")) return COLORS.del;
  if (line.startsWith("@@")) return COLORS.hunk;
  if (
    line.startsWith("diff") ||
    line.startsWith("index") ||
    line.startsWith("---") ||
    line.startsWith("+++")
  ) {
    return COLORS.meta;
  }
  return COLORS.ctx;
}

// ponytail: renders the whole diff at once; switch to a virtualized list if large diffs lag.
export function DiffView({ diff }: { diff: string }) {
  const lines = useMemo(() => diff.replace(/\t/g, "  ").split("\n"), [diff]);

  if (!diff.trim()) {
    return <Text style={styles.empty}>No changes</Text>;
  }

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator
      contentContainerStyle={styles.hscroll}
    >
      <View>
        {lines.map((line, index) => (
          <Text key={index} style={[styles.line, { color: lineColor(line) }]}>
            {line || " "}
          </Text>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  hscroll: { padding: 8 },
  line: { fontFamily: theme.mono, fontSize: 11, lineHeight: 16 },
  empty: { color: theme.fgDim, padding: theme.pad, fontSize: 12 },
});
