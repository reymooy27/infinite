import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Text, TextInput } from "@/components/Text";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { theme } from "@/theme";
import type { OcPermission, OcQuestion, PermissionReply } from "./opencode";

export function PermissionBar({
  permission,
  onReply,
}: {
  permission: OcPermission;
  onReply: (reply: PermissionReply) => void;
}) {
  return (
    <View style={styles.perm}>
      <Text style={styles.permText} numberOfLines={3}>
        <Text style={styles.permLabel}>Permission: </Text>
        {permission.label}
        {permission.detail ? ` ${permission.detail}` : ""}
      </Text>
      <View style={styles.permActions}>
        <Pressable style={[styles.permBtn, styles.permPrimary]} onPress={() => onReply("once")}>
          <Text style={styles.permPrimaryText}>Once</Text>
        </Pressable>
        <Pressable style={styles.permBtn} onPress={() => onReply("always")}>
          <Text style={styles.permBtnText}>Always</Text>
        </Pressable>
        <Pressable style={styles.permBtn} onPress={() => onReply("reject")}>
          <Text style={[styles.permBtnText, { color: theme.danger }]}>Reject</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function QuestionBar({
  question,
  onAnswer,
  onClose,
}: {
  question: OcQuestion;
  onAnswer: (answers: string[][]) => void;
  onClose: () => void;
}) {
  const [open, setOpen] = useState(true);
  const [selected, setSelected] = useState<string[][]>(() =>
    question.questions.map(() => []),
  );
  const [custom, setCustom] = useState<string[]>(() =>
    question.questions.map(() => ""),
  );

  const toggle = (qi: number, label: string) => {
    setSelected((prev) =>
      prev.map((cur, i) => {
        if (i !== qi) return cur;
        if (cur.includes(label)) return cur.filter((l) => l !== label);
        return question.questions[i]?.multiple ? [...cur, label] : [label];
      }),
    );
  };

  const answered = question.questions.filter(
    (_q, i) => selected[i].length > 0 || custom[i].trim().length > 0,
  ).length;
  const ready = answered === question.questions.length;

  const submit = () => {
    const answers = question.questions.map((q, i) => {
      const picked = [...selected[i]];
      const typed = custom[i].trim();
      if (typed && q.custom !== false && !picked.includes(typed)) picked.push(typed);
      return picked;
    });
    if (answers.some((a) => a.length === 0)) return;
    onAnswer(answers);
  };

  return (
    <View style={styles.qBar}>
      <View style={styles.qHead}>
        <Pressable
          style={styles.qHeadToggle}
          onPress={() => setOpen((o) => !o)}
          accessibilityRole="button"
          accessibilityLabel="Toggle question"
        >
          <Ionicons name="help-circle" size={14} color={theme.warn} />
          <Text style={styles.qTitle}>
            {question.questions.length > 1 ? "Questions" : "Question"}
          </Text>
          <Text style={styles.qCount}>
            {answered}/{question.questions.length}
          </Text>
          <Ionicons
            name={open ? "chevron-down" : "chevron-up"}
            size={14}
            color={theme.fgDim}
          />
        </Pressable>
        <Pressable
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Close question"
          style={styles.qClose}
        >
          <Ionicons name="close" size={16} color={theme.fgDim} />
        </Pressable>
      </View>
      {open ? (
        <>
          <ScrollView
            style={styles.qList}
            contentContainerStyle={styles.qBody}
            keyboardShouldPersistTaps="handled"
          >
            {question.questions.map((q, qi) => (
              <View key={qi} style={styles.qBlock}>
                <Text style={styles.qText}>
                  {q.header ? <Text style={styles.qTag}>{q.header} </Text> : null}
                  {q.question}
                </Text>
                {q.options.map((o) => {
                  const active = selected[qi]?.includes(o.label);
                  return (
                    <Pressable
                      key={o.label}
                      onPress={() => toggle(qi, o.label)}
                      accessibilityRole={q.multiple ? "checkbox" : "radio"}
                      accessibilityLabel={o.label}
                      accessibilityState={{ checked: active }}
                      style={[styles.opt, active && styles.optActive]}
                    >
                      <Ionicons
                        name={
                          active
                            ? q.multiple
                              ? "checkbox"
                              : "radio-button-on"
                            : q.multiple
                              ? "square-outline"
                              : "radio-button-off"
                        }
                        size={16}
                        color={active ? theme.warn : theme.fgDim}
                      />
                      <View style={styles.optText}>
                        <Text style={styles.optLabel}>{o.label}</Text>
                        {o.description ? (
                          <Text style={styles.optDesc}>{o.description}</Text>
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}
                {q.custom !== false ? (
                  <TextInput
                    value={custom[qi]}
                    onChangeText={(v) =>
                      setCustom((prev) => prev.map((x, i) => (i === qi ? v : x)))
                    }
                    placeholder="Type your own answer…"
                    placeholderTextColor={theme.fgDim}
                    style={styles.qInput}
                  />
                ) : null}
              </View>
            ))}
          </ScrollView>
          <View style={styles.qFooter}>
            <Pressable
              onPress={submit}
              disabled={!ready}
              accessibilityRole="button"
              accessibilityLabel="Submit answers"
              accessibilityState={{ disabled: !ready }}
              style={[styles.submit, !ready && styles.submitDisabled]}
            >
              <Text style={styles.submitText}>Submit</Text>
            </Pressable>
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  perm: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    backgroundColor: theme.bgAlt,
    paddingHorizontal: theme.pad,
    paddingVertical: 8,
    gap: 8,
  },
  permText: { color: theme.fgDim, fontSize: 12, lineHeight: 17 },
  permLabel: { color: theme.warn, fontWeight: "700" },
  permActions: { flexDirection: "row", gap: 8, alignSelf: "flex-end" },
  permBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.bg,
  },
  permPrimary: { backgroundColor: theme.fg, borderColor: theme.fg },
  permPrimaryText: { color: theme.bg, fontSize: 12, fontWeight: "600" },
  permBtnText: { color: theme.fg, fontSize: 12 },
  qBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    backgroundColor: theme.bgAlt,
  },
  qHead: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: theme.pad,
  },
  qHeadToggle: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
  },
  qTitle: { color: theme.warn, fontSize: 11, fontWeight: "700", textTransform: "uppercase", letterSpacing: 1 },
  qCount: { color: theme.fgDim, fontSize: 11 },
  qClose: { paddingLeft: 10, paddingVertical: 8 },
  qList: { maxHeight: 260 },
  qBody: { paddingHorizontal: theme.pad, paddingBottom: 8, gap: 16 },
  qBlock: { gap: 8 },
  qText: { color: theme.fg, fontSize: 14, lineHeight: 20 },
  qTag: {
    color: theme.fgDim,
    fontSize: 10,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  opt: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: theme.radius,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.bg,
  },
  optActive: { borderColor: theme.warn, backgroundColor: "rgba(245,158,11,0.1)" },
  optText: { flex: 1 },
  optLabel: { color: theme.fg, fontSize: 13 },
  optDesc: { color: theme.fgDim, fontSize: 11, marginTop: 2 },
  qInput: {
    color: theme.fg,
    fontSize: 13,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: theme.radius,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.bg,
  },
  qFooter: { paddingVertical: 10, alignItems: "flex-end" },
  submit: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: theme.fg,
  },
  submitDisabled: { opacity: 0.4 },
  submitText: { color: theme.bg, fontSize: 13, fontWeight: "600" },
});