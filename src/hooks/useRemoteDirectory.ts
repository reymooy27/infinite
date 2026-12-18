import { useCallback, useEffect, useRef, useState } from "react";
import { buildWsUrl } from "@/lib/ws";

export interface RemoteDirEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
}

export function useRemoteDirectory(connectionId: number | null, enabled: boolean) {
  const [currentPath, setCurrentPath] = useState(".");
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [entries, setEntries] = useState<RemoteDirEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const connectedRef = useRef(false);
  const pendingPathRef = useRef(".");

  useEffect(() => {
    if (!enabled || connectionId == null) return;
    const url = buildWsUrl("/ws/sftp", { connectionId, b: Date.now() });
    const ws = new WebSocket(url);
    wsRef.current = ws;
    connectedRef.current = false;
    setLoading(true);
    ws.onmessage = (e) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(e.data as string);
      } catch {
        return;
      }
      if (msg.type === "connected") {
        connectedRef.current = true;
        ws.send(JSON.stringify({ type: "list_request", requestPath: pendingPathRef.current }));
      } else if (msg.type === "list_response") {
        setCurrentPath(String(msg.currentPath ?? "."));
        setParentPath((msg.parentPath as string | null) ?? null);
        setEntries((msg.entries as RemoteDirEntry[]) ?? []);
        setLoading(false);
        setError(null);
      } else if (msg.type === "list_error") {
        setError(String(msg.message ?? "Failed to list directory"));
        setLoading(false);
      } else if (msg.type === "error") {
        setError(String(msg.message ?? "Connection error"));
        setLoading(false);
      }
    };
    ws.onerror = () => {
      setError("Socket error");
      setLoading(false);
    };
    return () => {
      ws.close();
      wsRef.current = null;
      connectedRef.current = false;
    };
  }, [enabled, connectionId]);

  const list = useCallback((path: string) => {
    const target = path.trim() || ".";
    pendingPathRef.current = target;
    setLoading(true);
    setError(null);
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN && connectedRef.current) {
      ws.send(JSON.stringify({ type: "list_request", requestPath: target }));
    }
  }, []);

  return { currentPath, parentPath, entries, loading, error, list };
}
