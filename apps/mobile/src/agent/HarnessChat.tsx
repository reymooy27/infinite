import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import { Text, TextInput } from "@/components/Text";
import {
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { HarnessEvent, HarnessMessagePart, HarnessId } from "@infinite/shared";
import { theme } from "@/theme";
import { useHarness } from "./useHarness";

function Part({ part, user }: { part: HarnessMessagePart; user: boolean }) {
  if (part.kind === "tool") {
    return <Text style={styles.tool}>⚙ {part.name}</Text>;
  }
  return (
    <View style={[styles.bubble, user ? styles.bubbleUser : styles.bubbleAgent]}>
      <Text style={[styles.bubbleText, user && styles.bubbleTextUser]}>
        {part.text}
      </Text>
    </View>
  );
}

export function HarnessChat({
  projectId,
  harnessId,
}: {
  projectId: string;
  harnessId: HarnessId;
}) {
  const insets = useSafeAreaInsets();
  const { events, busy, error, send, stop } = useHarness(projectId, harnessId);
  const [input, setInput] = useState("");
  const scrollRef = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    scrollRef.current?.scrollToEnd({ animated: true });
  }, [events, error]);

  const submit = () => {
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    send(text);
  };

  return (
    <View style={styles.root}>
      <ScrollView
        ref={scrollRef}
        style={styles.thread}
        contentContainerStyle={styles.threadBody}
        keyboardShouldPersistTaps="handled"
      >
        {events.length === 0 ? (
          <Text style={styles.hint}>Send a prompt to the {harnessId} harness.</Text>
        ) : null}
        {events.map((event, i) => renderEvent(event, i, harnessId))}
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </ScrollView>

      <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder={`Message ${harnessId}…`}
          placeholderTextColor={theme.fgDim}
          multiline
          editable={!busy}
          style={styles.input}
        />
        {busy ? (
          <Pressable
            style={styles.stopBtn}
            onPress={stop}
            accessibilityRole="button"
            accessibilityLabel="Stop"
          >
            <Ionicons name="stop" size={18} color={theme.danger} />
          </Pressable>
        ) : (
          <Pressable
            style={[styles.sendBtn, !input.trim() && styles.sendBtnOff]}
            onPress={submit}
            disabled={!input.trim()}
            accessibilityRole="button"
            accessibilityLabel="Send"
          >
            <Ionicons name="arrow-up" size={18} color={theme.bg} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

function renderEvent(event: HarnessEvent, key: number, harnessId: HarnessId) {
  if (event.type === "message") {
    const user = event.role === "user";
    return (
      <View key={key} style={[styles.turn, user ? styles.turnUser : styles.turnAgent]}>
        <Text style={styles.role}>{user ? "You" : harnessId}</Text>
        {event.parts.map((part, j) => (
          <Part key={j} part={part} user={user} />
        ))}
      </View>
    );
  }
  if (event.type === "error") {
    return (
      <Text key={key} style={styles.error}>
        {event.message}
      </Text>
    );
  }
  if (event.type === "result" && event.isError) {
    return (
      <Text key={key} style={styles.error}>
        {event.text || "Run failed"}
      </Text>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  thread: { flex: 1 },
  threadBody: { padding: theme.pad, gap: 10, flexGrow: 1 },
  hint: { color: theme.fgDim, fontSize: 12, textAlign: "center", paddingVertical: 24 },
  turn: { gap: 4 },
  turnUser: { alignItems: "flex-end" },
  turnAgent: { alignItems: "flex-start" },
  role: {
    color: theme.fgDim,
    fontSize: 10,
    letterSpacing: 1,
    textTransform: "uppercase",
    paddingHorizontal: 2,
  },
  bubble: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    maxWidth: "88%",
  },
  bubbleUser: { backgroundColor: `${theme.accent}24` },
  bubbleAgent: { backgroundColor: theme.bgAlt },
  bubbleText: { color: theme.fg, fontSize: 14, lineHeight: 20 },
  bubbleTextUser: { color: theme.fg },
  tool: { color: theme.fgDim, fontFamily: theme.mono, fontSize: 11 },
  error: {
    color: theme.danger,
    fontSize: 12,
    backgroundColor: "rgba(239,68,68,0.1)",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    backgroundColor: theme.bg,
    paddingHorizontal: theme.pad,
    paddingTop: 8,
  },
  input: {
    flex: 1,
    color: theme.fg,
    fontSize: 15,
    maxHeight: 120,
    minHeight: 40,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.bgAlt,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.fg,
  },
  sendBtnOff: { opacity: 0.35 },
  stopBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(239,68,68,0.15)",
  },
});
