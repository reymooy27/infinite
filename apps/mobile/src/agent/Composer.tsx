import { Ionicons } from "@expo/vector-icons";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Text, TextInput } from "@/components/Text";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  buildMentionParts,
  formatTokens,
  type OcCommand,
  type OcFilePart,
} from "@/agent/opencode";
import { appendDraft } from "@/voice/protocol";
import { useVoiceInput } from "@/voice/useVoiceInput";
import { theme } from "@/theme";

const LEVEL_BARS = [0.45, 0.75, 1, 0.65, 0.4];

export interface ComposerContext {
  tokens: number;
  limit: number;
  pct: number | null;
}

export interface ComposerProps {
  mode: "plan" | "build";
  onToggleMode: () => void;
  modelLabel: string;
  modelsLoading: boolean;
  running: boolean;
  onOpenModel: () => void;
  busy: boolean;
  sending: boolean;
  aborting: boolean;
  compacting: boolean;
  context: ComposerContext | null;
  onCompact: () => void;
  onSend: (text: string, parts: OcFilePart[]) => void;
  onStop: () => void;
  findFiles: (query: string) => Promise<string[]>;
  directory: string | null;
  commands: OcCommand[];
  snack: string | null;
  attachments: { name: string; mime: string }[];
  onPickAttachments: () => void;
  onRemoveAttachment: (index: number) => void;
  canAttach: boolean;
  hideMode?: boolean;
  hideCompact?: boolean;
}

export const Composer = memo(function Composer({
  mode,
  onToggleMode,
  modelLabel,
  modelsLoading,
  running,
  onOpenModel,
  busy,
  sending,
  aborting,
  compacting,
  context,
  onCompact,
  onSend,
  onStop,
  findFiles,
  directory,
  commands,
  snack,
  attachments,
  onPickAttachments,
  onRemoveAttachment,
  canAttach,
  hideMode,
  hideCompact,
}: ComposerProps) {
  const insets = useSafeAreaInsets();
  const [input, setInput] = useState("");
  const [mentions, setMentions] = useState<string[]>([]);
  const [fileHits, setFileHits] = useState<string[]>([]);
  const [mentionDismissed, setMentionDismissed] = useState(false);
  const pendingVoiceSubmitRef = useRef(false);
  const submitRef = useRef<(text?: string) => void>(() => {});

  const voice = useVoiceInput({
    lang: "id",
    onFinal: (text) => {
      if (pendingVoiceSubmitRef.current) {
        pendingVoiceSubmitRef.current = false;
        const combined = input.trim() ? `${input.trimEnd()} ${text}`.trim() : text;
        submitRef.current(combined);
        return;
      }
      setInput((prev) => appendDraft(prev, text));
    },
  });

  const voiceActive =
    voice.status === "connecting" ||
    voice.status === "recording" ||
    voice.status === "processing";

  const toggleVoice = () => {
    if (busy || voice.available !== true) return;
    if (voice.status === "recording") {
      voice.stop();
      return;
    }
    if (voice.status === "connecting" || voice.status === "processing") {
      voice.cancel();
      return;
    }
    voice.start();
  };

  const atQuery = /(?:^|\s)@([\w./@+-]*)$/.exec(input)?.[1];
  const slashQuery = /^\/(\S*)$/.exec(input)?.[1];

  const cmdList = useMemo(() => {
    if (slashQuery === undefined) return [];
    const q = slashQuery.toLowerCase();
    return commands.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 30);
  }, [slashQuery, commands]);

  useEffect(() => {
    if (atQuery === undefined || mentionDismissed) {
      setFileHits([]);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      findFiles(atQuery)
        .then((d) => {
          if (live) setFileHits(d.slice(0, 30));
        })
        .catch(() => {
          if (live) setFileHits([]);
        });
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [atQuery, mentionDismissed, findFiles]);

  const applyMention = (path: string) => {
    setInput((i) => i.replace(/@[\w./@+-]*$/, `@${path} `));
    setMentions((prev) => (prev.includes(path) ? prev : [...prev, path]));
    setFileHits([]);
  };

  const showSuggestions =
    !mentionDismissed && atQuery !== undefined
      ? fileHits
      : slashQuery !== undefined
        ? cmdList.map((c) => `/${c.name}`)
        : [];

  const submit = (overrideText?: string) => {
    const raw = overrideText ?? input;
    const text = raw.trim();
    if ((!text && mentions.length === 0 && attachments.length === 0) || busy) return;
    const parts = buildMentionParts(raw, mentions, directory);
    setInput("");
    setMentions([]);
    setFileHits([]);
    setMentionDismissed(false);
    onSend(text, parts);
  };
  submitRef.current = submit;

  useEffect(() => {
    if (voice.status === "error" || voice.status === "idle") {
      pendingVoiceSubmitRef.current = false;
    }
  }, [voice.status]);

  const handleVoiceSubmit = () => {
    if (!voiceActive) {
      submit();
      return;
    }
    if (voice.status === "connecting") {
      pendingVoiceSubmitRef.current = false;
      voice.cancel();
      if (input.trim()) submit();
      return;
    }
    pendingVoiceSubmitRef.current = true;
    if (voice.status === "recording") voice.stop();
  };

  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      {showSuggestions.length > 0 ? (
        <View style={styles.suggest}>
          <ScrollView keyboardShouldPersistTaps="always" style={styles.suggestList}>
            {showSuggestions.map((s) => (
              <Pressable
                key={s}
                style={styles.suggestRow}
                onPress={() =>
                  atQuery !== undefined ? applyMention(s) : setInput(`${s} `)
                }
              >
                <Ionicons
                  name={atQuery !== undefined ? "document-outline" : "terminal-outline"}
                  size={13}
                  color={theme.fgDim}
                />
                <Text style={styles.suggestText} numberOfLines={1}>
                  {s}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}

      {snack ? (
        <View style={styles.snack}>
          <Text style={styles.snackText}>{snack}</Text>
        </View>
      ) : null}

      {attachments.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.attachRow}
          keyboardShouldPersistTaps="always"
        >
          {attachments.map((f, i) => (
            <View key={`${f.name}-${i}`} style={styles.attachChip}>
              <Ionicons
                name={f.mime.startsWith("image/") ? "image-outline" : "document-outline"}
                size={13}
                color={theme.fgDim}
              />
              <Text style={styles.attachName} numberOfLines={1}>
                {f.name}
              </Text>
              <Pressable
                onPress={() => onRemoveAttachment(i)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${f.name}`}
              >
                <Ionicons name="close" size={13} color={theme.fgDim} />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      ) : null}

      {running && !hideCompact ? (
        <View style={styles.statusRow}>
          <Pressable
            style={[styles.compactBtn, (busy || compacting) && styles.compactBtnOff]}
            onPress={onCompact}
            disabled={busy || compacting}
            accessibilityRole="button"
            accessibilityLabel={compacting ? "Compacting context" : "Compact context"}
          >
            {compacting ? (
              <>
                <ActivityIndicator size="small" color={theme.accent} />
                <Text style={styles.compactText}>Compacting…</Text>
              </>
            ) : (
              <>
                <Ionicons name="contract-outline" size={13} color={theme.fgDim} />
                {context?.pct != null ? (
                  <View style={styles.ctxBar}>
                    <View
                      style={[
                        styles.ctxFill,
                        {
                          width: `${context.pct}%`,
                          backgroundColor:
                            context.pct >= 85
                              ? theme.danger
                              : context.pct >= 60
                                ? theme.warn
                                : theme.ok,
                        },
                      ]}
                    />
                  </View>
                ) : null}
                <Text style={styles.compactValue}>
                  {context
                    ? context.pct != null
                      ? `${context.pct}%`
                      : `${formatTokens(context.tokens)} tok`
                    : ""}
                </Text>
                <Text style={styles.compactLabel}>Compact</Text>
              </>
            )}
          </Pressable>
        </View>
      ) : null}

      {voice.status === "error" ? (
        <Pressable
          style={styles.voiceErrorRow}
          onPress={() => voice.start()}
          accessibilityRole="button"
          accessibilityLabel="Coba lagi voice input"
        >
          <Ionicons name="mic-off-outline" size={13} color={theme.danger} />
          <Text style={styles.voiceErrorText} numberOfLines={2}>
            {voice.error?.message || "Terjadi kesalahan voice input."}
          </Text>
        </Pressable>
      ) : null}

      <View style={styles.composer}>
        <Pressable
          style={styles.attachBtn}
          onPress={onPickAttachments}
          disabled={!canAttach || busy}
          accessibilityRole="button"
          accessibilityLabel="Attach files"
        >
          <Ionicons
            name="add"
            size={19}
            color={!canAttach || busy ? theme.fgDim : theme.fg}
          />
        </Pressable>
        {hideMode ? null : (
          <Pressable
            style={[styles.modeBtn, mode === "plan" && styles.modeBtnPlan]}
            onPress={onToggleMode}
            accessibilityRole="button"
            accessibilityLabel={`Mode ${mode}`}
          >
            <Ionicons
              name={mode === "plan" ? "list" : "hammer"}
              size={14}
              color={mode === "plan" ? theme.accent : theme.fgDim}
            />
          </Pressable>
        )}
        <Pressable
          style={styles.modelChip}
          onPress={onOpenModel}
          accessibilityRole="button"
          accessibilityLabel={`Model ${modelLabel}`}
        >
          {modelsLoading ? (
            <ActivityIndicator size="small" color={theme.fgDim} />
          ) : (
            <Ionicons name="cube-outline" size={14} color={theme.fgDim} />
          )}
        </Pressable>
        <View style={styles.inputWrap}>
          {voiceActive && (voice.committed || voice.tentative) ? (
            <Text style={styles.voiceInputText} numberOfLines={4}>
              {input.trim() ? `${input.trimEnd()} ` : ""}
              {voice.committed ? <Text>{voice.committed}</Text> : null}
              {voice.committed && voice.tentative ? " " : null}
              {voice.tentative ? <Text style={styles.voiceTentative}>{voice.tentative}</Text> : null}
            </Text>
          ) : (
            <>
              {!input ? (
                <Text pointerEvents="none" style={styles.placeholder}>
                  Ask anything
                </Text>
              ) : null}
              <TextInput
                value={input}
                onChangeText={(v) => {
                  setInput(v);
                  setMentionDismissed(false);
                }}
                multiline
                editable={!busy}
                style={styles.input}
              />
            </>
          )}
        </View>
        {busy ? (
          <Pressable
            style={styles.stopBtn}
            onPress={onStop}
            disabled={aborting}
            accessibilityRole="button"
            accessibilityLabel="Stop"
          >
            {aborting ? (
              <ActivityIndicator size="small" color={theme.danger} />
            ) : (
              <Ionicons name="stop" size={18} color={theme.danger} />
            )}
          </Pressable>
        ) : (
          <>
            <Pressable
              style={[
                styles.micBtn,
                voice.available !== true && styles.micBtnDisabled,
                voiceActive && styles.micBtnActive,
                voice.status === "recording" && styles.micBtnRecording,
              ]}
              onPress={toggleVoice}
              disabled={busy || voice.available !== true}
              accessibilityRole="button"
              accessibilityLabel={
                voice.available !== true
                  ? "Voice input belum tersedia — model Whisper belum terpasang"
                  : voice.status === "recording"
                    ? "Stop recording"
                    : "Voice input"
              }
            >
              {voice.available !== true ? (
                <Ionicons name="mic-off-outline" size={15} color={theme.fgDim} />
              ) : voice.status === "recording" ? (
                <View style={styles.voiceBars} accessibilityLabel="Audio level">
                  {LEVEL_BARS.map((weight, index) => (
                    <View
                      key={index}
                      style={[
                        styles.voiceBar,
                        { height: 3 + Math.min(1, voice.level * weight) * 15 },
                      ]}
                    />
                  ))}
                  <Ionicons name="stop" size={11} color={theme.danger} />
                </View>
              ) : voiceActive ? (
                <ActivityIndicator size="small" color={theme.danger} />
              ) : (
                <Ionicons name="mic-outline" size={15} color={theme.fgDim} />
              )}
            </Pressable>
            <Pressable
              style={[
                styles.sendBtn,
                !input.trim() && !voiceActive && styles.sendBtnDisabled,
              ]}
              onPress={handleVoiceSubmit}
              disabled={!voiceActive && !input.trim() && mentions.length === 0 && attachments.length === 0}
              accessibilityRole="button"
              accessibilityLabel={voiceActive ? "Stop and send" : "Send"}
            >
              <Ionicons name="arrow-up" size={18} color={theme.bg} />
            </Pressable>
          </>
        )}
      </View>

    </View>
  );
});

const styles = StyleSheet.create({
  wrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    backgroundColor: theme.bg,
    paddingHorizontal: theme.pad,
    paddingTop: 8,
  },
  suggest: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    borderRadius: theme.radius,
    backgroundColor: theme.bgAlt,
    marginBottom: 6,
    overflow: "hidden",
  },
  suggestList: { maxHeight: 168 },
  suggestRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  suggestText: { color: theme.fg, fontFamily: theme.mono, fontSize: 12, flex: 1 },
  snack: {
    alignSelf: "center",
    marginBottom: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: theme.bgElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
  },
  snackText: { color: theme.fg, fontSize: 12 },
  attachRow: { gap: 6, paddingBottom: 6 },
  attachChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    maxWidth: 180,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: theme.bgAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
  },
  attachName: { color: theme.fg, fontSize: 11, flexShrink: 1 },
  attachBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
  },
  statusRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    marginBottom: 5,
  },
  compactBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: theme.bgAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
  },
  compactBtnOff: { opacity: 0.5 },
  compactText: { color: theme.fgDim, fontSize: 11 },
  compactValue: { color: theme.fg, fontSize: 11, fontFamily: theme.mono },
  compactLabel: { color: theme.fgDim, fontSize: 11, fontWeight: "600" },
  ctxBar: {
    width: 56,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.border,
    overflow: "hidden",
  },
  ctxFill: { height: 6, borderRadius: 3 },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.bgAlt,
    borderRadius: 18,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  modeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 32,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: theme.bg,
  },
  modeBtnPlan: { backgroundColor: `${theme.accent}1f` },
  modelChip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    height: 32,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: theme.bg,
  },
  inputWrap: {
    flex: 1,
    justifyContent: "center",
    minHeight: 32,
  },
  placeholder: {
    position: "absolute",
    left: 0,
    top: 8,
    color: theme.fgDim,
    fontSize: 12,
  },
  input: {
    color: theme.fg,
    fontSize: 15,
    maxHeight: 120,
    paddingTop: 6,
    paddingBottom: 6,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.fg,
  },
  sendBtnDisabled: { opacity: 0.35 },
  micBtn: {
    minWidth: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.bg,
  },
  micBtnDisabled: { opacity: 0.4 },
  micBtnActive: { backgroundColor: `${theme.danger}1f` },
  micBtnRecording: { paddingHorizontal: 10 },
  voiceBars: { flexDirection: "row", alignItems: "center", gap: 3 },
  voiceBar: { width: 3, borderRadius: 2, backgroundColor: theme.danger },
  voiceErrorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 4,
    paddingBottom: 6,
  },
  voiceErrorText: { color: theme.danger, fontSize: 11, flex: 1 },
  voiceInputText: { color: theme.fg, fontSize: 15, lineHeight: 21 },
  voiceTentative: { color: theme.fgDim, fontStyle: "italic" },
  stopBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(239,68,68,0.15)",
  },
});
