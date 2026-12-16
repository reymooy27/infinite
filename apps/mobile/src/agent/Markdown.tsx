import { type ReactNode, useCallback, useMemo } from "react";
import { Text } from "@/components/Text";
import { Linking, ScrollView, StyleSheet, View } from "react-native";
import { CopyButton } from "@/components/CopyButton";
import { useSettingsStore } from "@/stores/useSettingsStore";
import { theme } from "@/theme";
import { parseInline, parseMarkdown, softWrap, type InlineNode } from "./markdown";
import { FILE_PATH_RE } from "./opencode";

const BASE_FONT = 15;

function renderInline(
  nodes: InlineNode[],
  color: string,
  onOpenFile: ((path: string) => void) | undefined,
  scale: (n: number) => number,
): ReactNode[] {
  return nodes.map((n, i) => {
    switch (n.kind) {
      case "bold":
        return (
          <Text key={i} style={[styles.strong, { color }]}>
            {softWrap(n.text)}
          </Text>
        );
      case "italic":
        return (
          <Text key={i} style={[styles.em, { color }]}>
            {softWrap(n.text)}
          </Text>
        );
      case "strike":
        return (
          <Text key={i} style={[styles.strike, { color }]}>
            {softWrap(n.text)}
          </Text>
        );
      case "code":
        if (onOpenFile && FILE_PATH_RE.test(n.text)) {
          return (
            <Text
              key={i}
              style={[styles.fileLink, { fontSize: scale(13) }]}
              onPress={() => onOpenFile(n.text)}
            >
              {softWrap(n.text, 12)}
            </Text>
          );
        }
        return (
          <Text key={i} style={[styles.inlineCode, { fontSize: scale(13) }]}>
            {softWrap(n.text, 12)}
          </Text>
        );
      case "link":
        return (
          <Text
            key={i}
            style={styles.link}
            onPress={() => {
              Linking.openURL(n.url).catch(() => {});
            }}
          >
            {softWrap(n.text)}
          </Text>
        );
      default:
        return softWrap(n.text);
    }
  });
}

export function Markdown({
  text,
  color = theme.fg,
  onOpenFile,
}: {
  text: string;
  color?: string;
  onOpenFile?: (path: string) => void;
}) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  const chatFontSize = useSettingsStore((s) => s.chatFontSize);
  const scale = useCallback(
    (n: number) => Math.round((n * chatFontSize) / BASE_FONT),
    [chatFontSize],
  );

  return (
    <View style={styles.root}>
      {blocks.map((b, i) => {
        if (b.type === "code") {
          return (
            <View key={i} style={styles.code}>
              <View style={styles.codeHead}>
                <Text style={styles.codeLang}>{b.lang || "code"}</Text>
                <CopyButton text={b.text} />
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.scrollX}
              >
                <Text
                  style={[
                    styles.codeText,
                    { fontSize: scale(12), lineHeight: scale(18) },
                  ]}
                  selectable
                >
                  {b.text}
                </Text>
              </ScrollView>
            </View>
          );
        }
        if (b.type === "heading") {
          const size = b.level <= 1 ? 20 : b.level === 2 ? 18 : 16;
          return (
            <Text
              key={i}
              selectable
              style={[styles.heading, { fontSize: scale(size), color }]}
            >
              {renderInline(parseInline(b.text), color, onOpenFile, scale)}
            </Text>
          );
        }
        if (b.type === "bullet" || b.type === "ordered") {
          return (
            <View key={i} style={styles.liRow}>
              <Text
                style={[
                  styles.marker,
                  { color, fontSize: scale(15), lineHeight: scale(22) },
                ]}
              >
                {b.type === "ordered" ? `${b.num}.` : "•"}
              </Text>
              <Text
                selectable
                style={[
                  styles.body,
                  styles.liBody,
                  { color, fontSize: scale(15), lineHeight: scale(22) },
                ]}
              >
                {renderInline(parseInline(b.text), color, onOpenFile, scale)}
              </Text>
            </View>
          );
        }
        if (b.type === "quote") {
          return (
            <View key={i} style={styles.quote}>
              <Text
                selectable
                style={[
                  styles.quoteText,
                  { fontSize: scale(14), lineHeight: scale(20) },
                ]}
              >
                {renderInline(parseInline(b.text), theme.fgDim, onOpenFile, scale)}
              </Text>
            </View>
          );
        }
        if (b.type === "table") {
          const colW = (j: number) => {
            const lens = [
              b.header[j]?.length ?? 0,
              ...b.rows.map((r) => r[j]?.length ?? 0),
            ];
            return Math.min(240, Math.max(72, Math.max(...lens) * 7 + 20));
          };
          return (
            <View key={i} style={styles.table}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.scrollX}
              >
                <View>
                  <View style={[styles.tr, styles.thead]}>
                    {b.header.map((c, j) => (
                      <View key={j} style={[styles.tc, { width: colW(j) }]}>
                        <Text
                          selectable
                          style={[styles.th, { fontSize: scale(12), lineHeight: scale(17) }]}
                        >
                          {renderInline(parseInline(c), color, onOpenFile, scale)}
                        </Text>
                      </View>
                    ))}
                  </View>
                  {b.rows.map((row, r) => (
                    <View key={r} style={[styles.tr, r > 0 && styles.rowLine]}>
                      {row.map((c, j) => (
                        <View
                          key={j}
                          style={[styles.tc, { width: colW(j) }, j > 0 && styles.tcLine]}
                        >
                          <Text
                            selectable
                            style={[styles.td, { fontSize: scale(12), lineHeight: scale(17) }]}
                          >
                            {renderInline(parseInline(c), color, onOpenFile, scale)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ))}
                </View>
              </ScrollView>
            </View>
          );
        }
        return (
          <Text
            key={i}
            selectable
            style={[
              styles.body,
              { color, fontSize: scale(15), lineHeight: scale(22) },
            ]}
          >
            {renderInline(parseInline(b.text), color, onOpenFile, scale)}
          </Text>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 7 },
  scrollX: { maxWidth: "100%", flexShrink: 1 },
  body: { fontSize: 15, lineHeight: 22 },
  heading: { fontWeight: "700", marginTop: 2 },
  strong: { fontWeight: "700" },
  em: { fontStyle: "italic" },
  strike: { textDecorationLine: "line-through" },
  link: { color: theme.accent, textDecorationLine: "underline" },
  fileLink: {
    color: theme.accent,
    fontFamily: theme.mono,
    fontSize: 13,
    textDecorationLine: "underline",
  },
  inlineCode: {
    fontFamily: theme.mono,
    fontSize: 13,
    color: "#e8c07d",
    backgroundColor: "#1b1b1b",
  },
  liRow: { flexDirection: "row", gap: 8, paddingLeft: 2 },
  liBody: { flex: 1 },
  marker: { fontSize: 15, lineHeight: 22, minWidth: 16 },
  quote: {
    borderLeftWidth: 2,
    borderLeftColor: theme.border,
    paddingLeft: 10,
  },
  quoteText: { color: theme.fgDim, fontSize: 14, lineHeight: 20, fontStyle: "italic" },
  table: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    borderRadius: 8,
    overflow: "hidden",
  },
  tr: { flexDirection: "row" },
  thead: { backgroundColor: "#1b1b1b" },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
  tc: { paddingHorizontal: 8, paddingVertical: 6 },
  tcLine: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: theme.border },
  th: { fontWeight: "600", color: theme.fg },
  td: { color: theme.fg },
  code: {
    backgroundColor: "#111111",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    borderRadius: 8,
    padding: 10,
    overflow: "hidden",
  },
  codeHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  codeLang: {
    color: theme.fgDim,
    fontSize: 10,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  codeText: { color: "#d8d8d8", fontFamily: theme.mono, fontSize: 12, lineHeight: 18 },
});
