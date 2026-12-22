import { Ionicons } from "@expo/vector-icons";
import {
  type TerminalViewRef,
  TerminalView as GhosttyTerminal,
} from "expo-libghostty";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { Text } from "@/components/Text";
import { Pressable, StyleSheet, View } from "react-native";
import { useSettingsStore } from "@/stores/useSettingsStore";
import { theme } from "@/theme";
import { buildSshUrl, SshSocket, type SshStatus } from "@/ws/sshClient";

export interface TerminalViewProps {
  connectionId: number;
  tabId: string;
  directory?: string;
  projectId?: string;
  useTmux?: boolean;
}

export interface TerminalViewHandle {
  cleanup: () => void;
  write: (data: string) => void;
}

export const TerminalView = forwardRef<TerminalViewHandle, TerminalViewProps>(
  function TerminalView(props, ref) {
    const { connectionId, tabId, directory, projectId, useTmux } = props;
    const termRef = useRef<TerminalViewRef>(null);
    const socketRef = useRef<SshSocket | null>(null);
    const [status, setStatus] = useState<SshStatus>("connecting");
    const [errorText, setErrorText] = useState<string | null>(null);
    const [connectKey, setConnectKey] = useState(0);
    const terminalFontSize = useSettingsStore((s) => s.terminalFontSize);
    const terminalBg = useSettingsStore((s) => s.terminalBg);

    const url = useMemo(
      () =>
        buildSshUrl({
          connectionId,
          tabId,
          directory,
          projectId,
          useTmux,
        }),
      [connectionId, tabId, directory, projectId, useTmux],
    );

    useEffect(() => {
      const socket = new SshSocket(url, {
        onData: (base64) => void termRef.current?.write(base64),
        onStatus: (next) => {
          setStatus(next);
          if (next === "connecting") setErrorText(null);
        },
        onError: (message) => {
          setErrorText(message);
          setStatus("disconnected");
        },
      });
      socketRef.current = socket;
      socket.connect();
      return () => {
        socketRef.current = null;
        socket.close();
      };
    }, [url, connectKey]);

    useImperativeHandle(
      ref,
      () => ({
        cleanup: () => socketRef.current?.send({ type: "cleanup" }),
        write: (data: string) => socketRef.current?.write(data),
      }),
      [],
    );

    return (
      <View style={[styles.root, { backgroundColor: terminalBg }]}>
        <GhosttyTerminal
          ref={termRef}
          style={styles.term}
          fontSize={terminalFontSize}
          theme={{
            background: terminalBg,
            foreground: theme.fg,
            cursorColor: theme.accent,
          }}
          onInput={(e) => socketRef.current?.write(e.nativeEvent.text)}
          onResize={(e) =>
            socketRef.current?.resize(e.nativeEvent.cols, e.nativeEvent.rows)
          }
        />
        {status !== "connected" ? (
          <View style={styles.overlay}>
            <Text style={styles.status}>
              {status === "connecting" ? "connecting…" : "Disconnected"}
            </Text>
            {errorText ? <Text style={styles.status}>{errorText}</Text> : null}
            {status === "disconnected" ? (
              <Pressable
                onPress={() => setConnectKey((k) => k + 1)}
                accessibilityRole="button"
                accessibilityLabel="Reconnect terminal"
                style={styles.refreshBtn}
              >
                <Ionicons name="refresh" size={14} color={theme.fg} />
                <Text style={styles.refreshText}>Refresh</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    );
  },
);

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.bg },
  term: { flex: 1 },
  overlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    backgroundColor: "rgba(0,0,0,0.6)",
  },
  status: { color: theme.fgDim, fontFamily: theme.mono, fontSize: 11 },
  refreshBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: theme.radius,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.bgElevated,
  },
  refreshText: { color: theme.fg, fontSize: 13 },
});
