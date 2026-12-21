import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/Text";
import { Sheet } from "@/components/Sheet";
import { Spinner } from "@/components/Spinner";
import { theme } from "@/theme";
import { formatDuration } from "@/voice/protocol";
import type { VoiceInputStatus } from "@/voice/useVoiceInput";

interface VoiceInputSheetProps {
  visible: boolean;
  status: VoiceInputStatus;
  committed: string;
  tentative: string;
  level: number;
  elapsed: number;
  error: Error | null;
  onStop: () => void;
  onRetry: () => void;
  onClose: () => void;
}

const LEVEL_BARS = [0.45, 0.75, 1, 0.65, 0.4];

export function VoiceInputSheet({
  visible,
  status,
  committed,
  tentative,
  level,
  elapsed,
  error,
  onStop,
  onRetry,
  onClose,
}: VoiceInputSheetProps) {
  const listening = status === "recording";
  const busyState = status === "connecting" || status === "processing";

  return (
    <Sheet visible={visible} onClose={onClose} detents={[0.7, 0.92]}>
      <View style={styles.container}>
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <View style={styles.iconWrap}>
              <Ionicons
                name={status === "error" ? "mic-off-outline" : "mic-outline"}
                size={18}
                color={status === "error" ? theme.danger : theme.accent}
              />
            </View>
            <View>
              <Text style={styles.title}>Voice input</Text>
              <Text style={styles.subtitle}>
                {status === "connecting"
                  ? "Menyiapkan Whisper lokal…"
                  : status === "recording"
                    ? "Mendengarkan…"
                    : status === "processing"
                      ? "Menyelesaikan transkripsi…"
                      : status === "error"
                        ? "Gagal"
                        : "Siap"}
              </Text>
            </View>
          </View>
          <Pressable
            onPress={onClose}
            hitSlop={12}
            style={styles.close}
            accessibilityRole="button"
            accessibilityLabel="Tutup voice input"
          >
            <Ionicons name="close" size={18} color={theme.fgDim} />
          </Pressable>
        </View>

        {busyState ? (
          <View style={styles.center}>
            <Spinner size={26} color={theme.accent} />
            <Text style={styles.centerText}>
              {status === "connecting" ? "Menyiapkan model dan mikrofon…" : "Memproses audio…"}
            </Text>
          </View>
        ) : null}

        {listening ? (
          <View style={styles.center}>
            <View style={styles.levelRow} accessibilityLabel="Audio level">
              {LEVEL_BARS.map((weight, index) => (
                <View
                  key={index}
                  style={[
                    styles.levelBar,
                    { height: 6 + Math.min(1, level * weight) * 34 },
                  ]}
                />
              ))}
            </View>
            <Text style={styles.timer}>{formatDuration(elapsed)}</Text>
            <Text style={styles.hint}>Bicara sekarang, lalu tekan Selesai.</Text>
          </View>
        ) : null}

        {status === "error" ? (
          <View style={styles.center}>
            <Text style={styles.error}>{error?.message || "Terjadi kesalahan voice input."}</Text>
            {error && /server|whisper|terhubung|respons/i.test(error.message) ? (
              <Text style={styles.hint}>
                Pastikan server Infinite aktif dan npm run setup:whisper sudah
                dijalankan di host.
              </Text>
            ) : null}
            <View style={styles.errorActions}>
              <Pressable
                onPress={onRetry}
                style={styles.retryBtn}
                accessibilityRole="button"
                accessibilityLabel="Coba lagi"
              >
                <Ionicons name="refresh" size={15} color={theme.onPrimary} />
                <Text style={styles.retryText}>Coba Lagi</Text>
              </Pressable>
              <Pressable
                onPress={onClose}
                style={styles.secondaryBtn}
                accessibilityRole="button"
                accessibilityLabel="Tutup"
              >
                <Text style={styles.secondaryText}>Tutup</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {status === "recording" || status === "processing" ? (
          <View style={styles.transcriptBox}>
            {committed || tentative ? (
              <Text style={styles.transcript}>
                {committed ? <Text style={styles.committed}>{committed}</Text> : null}
                {committed && tentative ? " " : null}
                {tentative ? <Text style={styles.tentative}>{tentative}</Text> : null}
              </Text>
            ) : (
              <Text style={styles.placeholder}>Teks akan muncul di sini…</Text>
            )}
          </View>
        ) : null}

        {listening ? (
          <Pressable
            onPress={onStop}
            style={styles.stopBtn}
            accessibilityRole="button"
            accessibilityLabel="Selesai merekam"
          >
            <Ionicons name="stop" size={18} color={theme.onPrimary} />
            <Text style={styles.stopText}>Selesai</Text>
          </Pressable>
        ) : null}

        {status === "connecting" ? (
          <Pressable
            onPress={onClose}
            style={styles.secondaryBtn}
            accessibilityRole="button"
            accessibilityLabel="Batal"
          >
            <Text style={styles.secondaryText}>Batal</Text>
          </Pressable>
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: theme.pad,
    paddingTop: 8,
    paddingBottom: 20,
    gap: 14,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.bg,
  },
  title: { color: theme.fg, fontSize: 18, fontWeight: "700" },
  subtitle: { color: theme.fgDim, fontSize: 12, marginTop: 2 },
  close: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  center: { alignItems: "center", gap: 10, paddingVertical: 8 },
  centerText: { color: theme.fgDim, fontSize: 13 },
  levelRow: { flexDirection: "row", alignItems: "flex-end", gap: 5, height: 44 },
  levelBar: { width: 7, borderRadius: 4, backgroundColor: theme.accent },
  timer: { color: theme.fg, fontSize: 26, fontFamily: theme.mono, fontWeight: "700" },
  hint: { color: theme.fgDim, fontSize: 12, textAlign: "center", lineHeight: 18 },
  error: { color: theme.danger, fontSize: 14, textAlign: "center", lineHeight: 20 },
  errorActions: { flexDirection: "row", gap: 10, marginTop: 4 },
  retryBtn: {
    minHeight: theme.hit,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: theme.primary,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  retryText: { color: theme.onPrimary, fontSize: 13, fontWeight: "700" },
  secondaryBtn: {
    minHeight: theme.hit,
    paddingHorizontal: 18,
    borderRadius: 12,
    backgroundColor: theme.bg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: { color: theme.fg, fontSize: 13, fontWeight: "600" },
  transcriptBox: {
    flex: 1,
    minHeight: 120,
    maxHeight: 220,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.bg,
    padding: 12,
  },
  transcript: { color: theme.fg, fontSize: 15, lineHeight: 22 },
  committed: { color: theme.fg },
  tentative: { color: theme.fgDim, fontStyle: "italic" },
  placeholder: { color: theme.fgDim, fontSize: 13, fontStyle: "italic" },
  stopBtn: {
    minHeight: theme.hit,
    borderRadius: 14,
    backgroundColor: theme.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  stopText: { color: theme.onPrimary, fontSize: 15, fontWeight: "700" },
});