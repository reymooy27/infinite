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
import { StyleSheet, Text, View } from "react-native";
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
}

export const TerminalView = forwardRef<TerminalViewHandle, TerminalViewProps>(
  function TerminalView(props, ref) {
    const { connectionId, tabId, directory, projectId, useTmux } = props;
    const termRef = useRef<TerminalViewRef>(null);
    const socketRef = useRef<SshSocket | null>(null);
    const [status, setStatus] = useState<SshStatus>("connecting");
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
        onStatus: setStatus,
        onError: () => setStatus("disconnected"),
      });
      socketRef.current = socket;
      socket.connect();
      return () => {
        socketRef.current = null;
        socket.close();
      };
    }, [url]);

    useImperativeHandle(
      ref,
      () => ({
        cleanup: () => socketRef.current?.send({ type: "cleanup" }),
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
          <View style={styles.overlay} pointerEvents="none">
            <Text style={styles.status}>status: {status}</Text>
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
    top: 6,
    right: 8,
  },
  status: { color: theme.fgDim, fontFamily: theme.mono, fontSize: 11 },
});
