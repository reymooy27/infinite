import { getWsBase } from "../config";

export interface SshSessionParams {
  connectionId: number;
  tabId: string;
  directory?: string;
  projectId?: string;
  useTmux?: boolean;
}

export function buildSshUrl(p: SshSessionParams): string {
  const params = new URLSearchParams({
    connectionId: String(p.connectionId),
    tabId: p.tabId,
    directory: p.directory ?? "",
    projectId: p.projectId ?? "",
    replay: "1",
    useTmux: p.useTmux ? "1" : "0",
  });
  return `${getWsBase()}/ws/ssh?${params.toString()}`;
}

export type SshStatus = "connecting" | "connected" | "disconnected";

export interface SshSocketHandlers {
  onData: (chunk: ArrayBuffer) => void;
  onError?: (message: string) => void;
  onStatus?: (status: SshStatus) => void;
}

/**
 * WebSocket client for `/ws/ssh`. Protocol mirrors the web app
 * (src/apps/registry.tsx): data/resize/ping/cleanup out, binary PTY bytes in.
 */
export class SshSocket {
  private ws: WebSocket | null = null;
  private ping: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly url: string,
    private readonly handlers: SshSocketHandlers,
  ) {}

  connect(): void {
    const ws = new WebSocket(this.url);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    this.handlers.onStatus?.("connecting");

    ws.onopen = () => {
      this.handlers.onStatus?.("connected");
      this.ping = setInterval(() => this.send({ type: "ping" }), 20000);
    };
    ws.onmessage = (e) => {
      if (e.data instanceof ArrayBuffer) {
        this.handlers.onData(e.data);
        return;
      }
      try {
        const msg = JSON.parse(e.data as string);
        if (msg?.type === "error") this.handlers.onError?.(msg.message);
      } catch {
        // ignore non-JSON text frames
      }
    };
    ws.onerror = () => this.handlers.onError?.("socket error");
    ws.onclose = () => {
      this.handlers.onStatus?.("disconnected");
      if (this.ping) clearInterval(this.ping);
      this.ping = null;
    };
  }

  send(message: unknown): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    }
  }

  write(data: string): void {
    this.send({ type: "data", data });
  }

  resize(cols: number, rows: number): void {
    this.send({ type: "resize", cols, rows });
  }

  close(): void {
    if (this.ping) clearInterval(this.ping);
    this.ping = null;
    this.ws?.close();
    this.ws = null;
  }
}
