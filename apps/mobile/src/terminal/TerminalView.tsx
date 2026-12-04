import { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { theme } from "@/theme";
import { buildSshUrl, SshSocket, type SshStatus } from "@/ws/sshClient";

export interface TerminalViewProps {
  connectionId: number;
  tabId: string;
  directory?: string;
  projectId?: string;
  useTmux?: boolean;
}

/**
 * SSH terminal surface.
 *
 * Transport is wired to `/ws/ssh` (same protocol as the web app). The render
 * surface is `expo-libghostty` (BYO-PTY: it renders bytes and reports
 * input/resize; we own the socket). The native view is not mounted yet — the
 * placeholder below is the single integration point.
 *
 * Integration (when landing):
 *   import { TerminalView as GhosttyTerminal, type TerminalViewRef } from "expo-libghostty";
 *   const termRef = useRef<TerminalViewRef>(null);
 *   onData      -> termRef.current?.write(toBase64(chunk))
 *   onInput     -> socket.write(e.nativeEvent.data)
 *   onResize    -> socket.resize(e.nativeEvent.cols, e.nativeEvent.rows)
 */
export function TerminalView(props: TerminalViewProps) {
  const { connectionId, tabId, directory, projectId, useTmux } = props;
  const [status, setStatus] = useState<SshStatus>("connecting");
  const [bytes, setBytes] = useState(0);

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
      onData: (chunk) => setBytes((n) => n + chunk.byteLength),
      onStatus: setStatus,
      onError: () => setStatus("disconnected"),
    });
    socket.connect();
    return () => socket.close();
  }, [url]);

  return (
    <View style={styles.root}>
      <View style={styles.placeholder}>
        <Text style={styles.mono}>expo-libghostty mounts here</Text>
        <Text style={styles.dim}>status: {status}</Text>
        <Text style={styles.dim}>pty bytes received: {bytes}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0a0a0a" },
  placeholder: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  mono: { color: theme.fg, fontFamily: theme.mono, fontSize: 14 },
  dim: { color: theme.fgDim, fontFamily: theme.mono, fontSize: 12 },
});
