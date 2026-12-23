import { Ionicons } from "@expo/vector-icons";
import { memo, useState } from "react";
import { Text } from "@/components/Text";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { CopyButton } from "@/components/CopyButton";
import { theme } from "@/theme";
import { Markdown } from "./Markdown";
import { softWrap } from "./markdown";
import {
  ocErrorMessage,
  relTime,
  type OcMessageEntry,
  type OcPart,
} from "./opencode";

const USER_FG = theme.accent;

function StatusIcon({ part }: { part: OcPart }) {
  const status = part.state?.status;
  if (status === "running" || status === "pending") {
    return <ActivityIndicator size="small" color={theme.accent} />;
  }
  if (status === "error") {
    return <Ionicons name="alert-circle" size={13} color={theme.danger} />;
  }
  return <Ionicons name="checkmark-circle" size={13} color={theme.ok} />;
}

function ToolRow({ part }: { part: OcPart }) {
  const [open, setOpen] = useState(false);
  const st = part.state;
  return (
    <View>
      <Pressable style={styles.toolHead} onPress={() => setOpen((o) => !o)}>
        <Ionicons
          name={open ? "chevron-down" : "chevron-forward"}
          size={12}
          color={theme.fgDim}
        />
        <Text style={styles.toolName}>{part.tool ?? "tool"}</Text>
        <StatusIcon part={part} />
        {st?.title ? (
          <Text style={styles.toolTitle} numberOfLines={1}>
            {st.title}
          </Text>
        ) : null}
      </Pressable>
      {open ? (
        <View style={styles.toolBody}>
          <Text style={styles.toolJson} selectable>
            {softWrap(JSON.stringify(st?.input ?? {}, null, 2))}
          </Text>
          {st?.status === "completed" && st.output ? (
            <Text style={styles.toolJson} selectable>
              {softWrap(st.output)}
            </Text>
          ) : null}
          {st?.status === "error" && st.error ? (
            <Text style={[styles.toolJson, { color: theme.danger }]} selectable>
              {softWrap(st.error)}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function ReasoningRow({ part }: { part: OcPart }) {
  if (!part.text) return null;
  return (
    <View style={styles.reasoning}>
      <Text style={styles.reasoningLabel}>reasoning</Text>
      <Text style={styles.reasoningText} selectable>
        {softWrap(part.text)}
      </Text>
    </View>
  );
}

function Activity({ parts }: { parts: OcPart[] }) {
  const [open, setOpen] = useState(false);
  const running = parts.some(
    (p) => p.state?.status === "running" || p.state?.status === "pending",
  );
  const failed = parts.some((p) => p.state?.status === "error");
  const toolCount = parts.filter((p) => p.type === "tool").length;
  const reasoningCount = parts.filter((p) => p.type === "reasoning").length;
  const summary = [
    reasoningCount > 0 ? `${reasoningCount} reasoning` : "",
    toolCount > 0 ? `${toolCount} tool${toolCount === 1 ? "" : "s"}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const active =
    [...parts].reverse().find(
      (p) =>
        p.type === "tool" &&
        (p.state?.status === "running" || p.state?.status === "pending"),
    ) ?? parts[parts.length - 1];
  const current =
    active?.type === "tool"
      ? [active.tool, active.state?.title].filter(Boolean).join(" · ")
      : active?.type === "reasoning"
        ? (active.text ?? "").trim().split("\n")[0]
        : "";
  return (
    <View style={styles.activity}>
      <Pressable style={styles.activityHead} onPress={() => setOpen((o) => !o)}>
        <Ionicons
          name={open ? "chevron-down" : "chevron-forward"}
          size={12}
          color={theme.fgDim}
          style={styles.activityIcon}
        />
        {failed ? (
          <Ionicons
            name="alert-circle"
            size={12}
            color={theme.danger}
            style={styles.activityIcon}
          />
        ) : running ? (
          <ActivityIndicator size="small" color={theme.accent} />
        ) : (
          <Ionicons
            name="checkmark-circle"
            size={12}
            color={theme.fgDim}
            style={styles.activityIcon}
          />
        )}
        <View style={styles.activityContent}>
          <View style={styles.activityTopRow}>
            <Text style={styles.activityLabel}>Worked</Text>
            <Text style={styles.activityMeta} numberOfLines={1}>
              {summary}
            </Text>
          </View>
          {current ? (
            <Text style={styles.activityCurrent} numberOfLines={1}>
              {current}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {open ? (
        <View style={styles.activityBody}>
          {parts.map((p) =>
            p.type === "reasoning" ? (
              <ReasoningRow key={p.id} part={p} />
            ) : (
              <ToolRow key={p.id} part={p} />
            ),
          )}
        </View>
      ) : null}
    </View>
  );
}

type Block =
  | { kind: "part"; part: OcPart }
  | { kind: "activity"; parts: OcPart[] };

function groupBlocks(parts: OcPart[]): Block[] {
  const out: Block[] = [];
  for (const p of parts) {
    if (p.type === "reasoning" || p.type === "tool") continue;
    if (p.type === "text" && !p.text) continue;
    if (p.type !== "text" && p.type !== "file" && p.type !== "compaction") continue;
    out.push({ kind: "part", part: p });
  }
  return out;
}

function CompactionDivider({ auto }: { auto?: boolean }) {
  return (
    <View style={styles.compHr}>
      <View style={styles.compHrLine} />
      <Ionicons name="contract-outline" size={11} color={theme.fgDim} />
      <Text style={styles.compLabel}>{auto ? "Auto-compacted" : "Context compacted"}</Text>
      <View style={styles.compHrLine} />
    </View>
  );
}

function FileChip({
  part,
  onOpen,
}: {
  part: OcPart;
  onOpen?: (path: string) => void;
}) {
  if (part.mime?.startsWith("image/") && part.url) {
    return (
      <Text style={styles.fileChip}>
        [image] {part.filename ?? "image"}
      </Text>
    );
  }
  const name = part.filename ?? "file";
  return (
    <Pressable
      style={styles.fileChipRow}
      onPress={onOpen && part.filename ? () => onOpen(part.filename!) : undefined}
      disabled={!onOpen || !part.filename}
    >
      <Ionicons name="document-outline" size={12} color={theme.fgDim} />
      <Text style={styles.fileChip} numberOfLines={1}>
        {name}
      </Text>
    </Pressable>
  );
}

export const ChatMessage = memo(function ChatMessage({
  entry,
  onOpenFile,
  activityParts,
  hideActivity = false,
}: {
  entry: OcMessageEntry;
  onOpenFile?: (path: string) => void;
  activityParts?: OcPart[];
  hideActivity?: boolean;
}) {
  const isUser = entry.info.role === "user";
  const ownActivity = entry.parts.filter(
    (p) => p.type === "reasoning" || p.type === "tool",
  );
  const activity = hideActivity ? [] : (activityParts ?? ownActivity);
  const blocks = groupBlocks(entry.parts);
  const compactions = entry.parts.filter((p) => p.type === "compaction");
  const error = isUser ? null : entry.info.error;
  const copyText = entry.parts
    .filter((p) => p.type === "text")
    .map((p) => p.text ?? "")
    .filter(Boolean)
    .join("\n\n");
  if (compactions.length > 0 && compactions.length === entry.parts.length) {
    return (
      <>
        {compactions.map((p) => (
          <CompactionDivider key={p.id} auto={p.auto} />
        ))}
      </>
    );
  }
  return (
    <View style={isUser ? styles.userRow : styles.assistantRow}>
      <View style={isUser ? styles.userBubble : undefined}>
        {isUser ? (
          <View style={styles.head}>
            <Text style={[styles.author, { color: USER_FG }]}>You</Text>
            {entry.info.time?.created ? (
              <Text style={styles.time}>{relTime(entry.info.time.created)}</Text>
            ) : null}
          </View>
        ) : null}
        {blocks.map((b) =>
          b.kind === "activity" ? null : b.part.type === "compaction" ? (
            <CompactionDivider key={b.part.id} auto={b.part.auto} />
          ) : b.part.type === "file" ? (
            <FileChip key={b.part.id} part={b.part} onOpen={onOpenFile} />
          ) : (
            <Markdown
              key={b.part.id}
              text={b.part.text ?? ""}
              color={theme.fg}
              onOpenFile={onOpenFile}
            />
          ),
        )}
        {activity.length > 0 ? <Activity parts={activity} /> : null}
        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle" size={13} color={theme.danger} />
            <Text style={styles.errorText} selectable>
              {softWrap(ocErrorMessage(error) ?? "Model error")}
            </Text>
          </View>
        ) : null}
      </View>
      {copyText ? (
        <View style={[styles.copyRow, isUser && styles.copyRowUser]}>
          <CopyButton text={copyText} label="Copy" />
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  userRow: { alignItems: "flex-end" },
  assistantRow: { alignItems: "stretch" },
  userBubble: {
    maxWidth: "88%",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: `${theme.accent}59`,
    backgroundColor: `${theme.accent}14`,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  head: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4 },
  author: {
    color: theme.fgDim,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },
  time: { color: theme.fgDim, fontSize: 10 },
  activity: { marginVertical: 4 },
  activityHead: { flexDirection: "row", alignItems: "flex-start", gap: 6, paddingVertical: 3 },
  activityIcon: { marginTop: 2 },
  activityContent: { flex: 1, minWidth: 0 },
  activityTopRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  activityLabel: {
    color: theme.fgDim,
    fontSize: 11,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  activityMeta: { color: theme.fgDim, fontSize: 11, flexShrink: 1 },
  activityCurrent: { color: theme.fg, fontSize: 13, marginTop: 1 },
  activityBody: {
    marginLeft: 6,
    marginTop: 4,
    paddingLeft: 10,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: theme.border,
    gap: 6,
  },
  toolHead: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 2 },
  toolName: { color: theme.fg, fontFamily: theme.mono, fontSize: 12 },
  toolTitle: { color: theme.fgDim, fontSize: 11, flex: 1 },
  toolBody: { marginLeft: 18, paddingVertical: 4, gap: 4 },
  toolJson: { color: theme.fgDim, fontFamily: theme.mono, fontSize: 10 },
  reasoning: { gap: 2 },
  reasoningLabel: {
    color: theme.fgDim,
    fontSize: 9,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  reasoningText: { color: theme.fgDim, fontSize: 12, fontStyle: "italic" },
  fileChipRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  fileChip: {
    color: theme.accent,
    fontFamily: theme.mono,
    fontSize: 12,
    flexShrink: 1,
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginTop: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(239,68,68,0.4)",
    backgroundColor: "rgba(239,68,68,0.1)",
    borderRadius: 8,
    padding: 8,
  },
  errorText: { color: theme.danger, fontSize: 12, flex: 1 },
  copyRow: { marginTop: 4, alignItems: "flex-start" },
  copyRowUser: { alignItems: "flex-end" },
  compHr: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginVertical: 8,
  },
  compHrLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: theme.border },
  compLabel: {
    color: theme.fgDim,
    fontSize: 10,
    textTransform: "uppercase",
    letterSpacing: 1.2,
  },
});