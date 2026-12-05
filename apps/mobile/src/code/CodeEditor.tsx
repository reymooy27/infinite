import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type ComponentType,
  type RefAttributes,
} from "react";
import { StyleSheet } from "react-native";
import {
  WebView as RNWebView,
  type WebViewMessageEvent,
  type WebViewProps,
} from "react-native-webview";
import { editorHtml } from "@/code/editorHtml";

const WebView = RNWebView as unknown as ComponentType<
  WebViewProps & RefAttributes<RNWebView>
>;

const ORIGIN_WHITELIST = ["*"];

interface CodeEditorProps {
  path: string;
  value: string;
  editable?: boolean;
  onChange: (value: string) => void;
}

export function CodeEditor({ path, value, editable = true, onChange }: CodeEditorProps) {
  const ref = useRef<RNWebView>(null);
  const ready = useRef(false);
  const current = useRef({ path, value, editable });
  current.current = { path, value, editable };
  const source = useMemo(() => ({ html: editorHtml }), []);

  const send = useCallback((msg: Record<string, unknown>) => {
    ref.current?.postMessage(JSON.stringify(msg));
  }, []);

  useEffect(() => {
    if (!ready.current) return;
    send({ type: "open", path, value: current.current.value });
  }, [path, send]);

  const handleMessage = useCallback(
    (event: WebViewMessageEvent) => {
      let msg: { type?: string; value?: string };
      try {
        msg = JSON.parse(event.nativeEvent.data);
      } catch {
        return;
      }
      if (msg.type === "ready") {
        ready.current = true;
        const { path: p, value: v, editable: e } = current.current;
        send({ type: "open", path: p, value: v });
        if (!e) send({ type: "editable", value: false });
      } else if (msg.type === "change" && typeof msg.value === "string") {
        onChange(msg.value);
      }
    },
    [onChange, send],
  );

  return (
    <WebView
      ref={ref}
      originWhitelist={ORIGIN_WHITELIST}
      source={source}
      onMessage={handleMessage}
      style={styles.fill}
      containerStyle={styles.fill}
      keyboardDisplayRequiresUserAction={false}
      hideKeyboardAccessoryView
      setSupportMultipleWindows={false}
      overScrollMode="never"
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: "#0a0a0a" },
});
