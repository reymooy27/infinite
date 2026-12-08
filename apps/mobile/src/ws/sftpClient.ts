import { getWsBase } from "../config";

export function buildSftpUrl(connectionId: number, sessionKey = 0): string {
  const params = new URLSearchParams({ connectionId: String(connectionId) });
  params.set("r", String(sessionKey));
  return `${getWsBase()}/ws/sftp?${params.toString()}`;
}

export type SftpStatus = "connecting" | "connected" | "closed" | "error";

export interface SftpHandlers {
  onMessage: (msg: Record<string, unknown>) => void;
  onStatus?: (status: SftpStatus, message?: string) => void;
}

export class SftpSocket {
  private ws: WebSocket | null = null;
  private readonly url: string;
  private readonly handlers: SftpHandlers;

  constructor(url: string, handlers: SftpHandlers) {
    this.url = url;
    this.handlers = handlers;
  }

  connect(): void {
    const ws = new WebSocket(this.url);
    this.ws = ws;
    this.handlers.onStatus?.("connecting");

    ws.onopen = () => this.handlers.onStatus?.("connected");
    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data as string) as Record<string, unknown>;
        if (msg?.type === "error") {
          this.handlers.onStatus?.("error", String(msg.message ?? ""));
        }
        this.handlers.onMessage(msg);
      } catch {
        // ignore non-JSON frames
      }
    };
    ws.onerror = () => this.handlers.onStatus?.("error", "socket error");
    ws.onclose = () => this.handlers.onStatus?.("closed");
  }

  get isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  send(message: unknown): void {
    if (this.isOpen) this.ws?.send(JSON.stringify(message));
  }

  close(): void {
    this.ws?.close();
    this.ws = null;
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
