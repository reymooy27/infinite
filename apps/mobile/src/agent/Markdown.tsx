import { type ReactNode, useMemo } from "react";
import { Linking, ScrollView, StyleSheet, Text, View } from "react-native";
import { CopyButton } from "@/components/CopyButton";
import { theme } from "@/theme";
import { parseInline, parseMarkdown, type InlineNode } from "./markdown";
import { FILE_PATH_RE } from "./opencode";

function renderInline(
  nodes: InlineNode[],
  color: string,
  onOpenFile?: (path: string) => void,
): ReactNode[] {
  return nodes.map((n, i) => {
    switch (n.kind) {
      case "bold":
        return (
          <Text key={i} style={[styles.strong, { color }]}>
            {n.text}
          </Text>
        );
      case "italic":
        return (
          <Text key={i} style={[styles.em, { color }]}>
            {n.text}
          </Text>
        );
      case "strike":
        return (
          <Text key={i} style={[styles.strike, { color }]}>
            {n.text}
          </Text>
        );
      case "code":
        if (onOpenFile && FILE_PATH_RE.test(n.text)) {
          return (
            <Text
              key={i}
              style={styles.fileLink}
              onPress={() => onOpenFile(n.text)}
            >
              {n.text}
            </Text>
          );
        }
        return (
          <Text key={i} style={styles.inlineCode}>
            {n.text}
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
            {n.text}
          </Text>
        );
      default:
        return n.text;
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
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <Text style={styles.codeText} selectable>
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
              style={[styles.heading, { fontSize: size, color }]}
            >
              {renderInline(parseInline(b.text), color, onOpenFile)}
            </Text>
          );
        }
        if (b.type === "bullet" || b.type === "ordered") {
          return (
            <View key={i} style={styles.liRow}>
              <Text style={[styles.marker, { color }]}>
                {b.type === "ordered" ? `${b.num}.` : "•"}
              </Text>
              <Text selectable style={[styles.body, styles.liBody, { color }]}>
                {renderInline(parseInline(b.text), color, onOpenFile)}
              </Text>
            </View>
          );
        }
        if (b.type === "quote") {
          return (
            <View key={i} style={styles.quote}>
              <Text selectable style={styles.quoteText}>
                {renderInline(parseInline(b.text), theme.fgDim, onOpenFile)}
              </Text>
            </View>
          );
        }
        return (
          <Text key={i} selectable style={[styles.body, { color }]}>
            {renderInline(parseInline(b.text), color, onOpenFile)}
          </Text>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 7 },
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