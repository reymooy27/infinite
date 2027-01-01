export type PreviewServerStatus = "starting" | "running" | "stopped" | "error";

export interface PreviewServerInfo {
  id: string;
  scopeId: string;
  name: string;
  command: string;
  port: number | null;
  url: string | null;
  /** Browser-reachable URL (SSH host + port); `url` can be a server-local tunnel. */
  directUrl?: string | null;
  browserPort?: number | null;
  browserReady?: boolean;
  status: PreviewServerStatus;
  pid: number | null;
  error: string | null;
  logs: string[];
  startedAt: string | null;
  stoppedAt: string | null;
  exitCode: number | null;
  connectionId: number | null;
  directory: string;
  remote: boolean;
}

export interface PreviewDetection {
  command: string | null;
  port: number | null;
  script: string | null;
  scripts: string[];
  project: string | null;
  projectFile: string | null;
}

export interface PreviewListResponse {
  servers: PreviewServerInfo[];
  detected: PreviewDetection;
  directory: string;
}

export function parsePreviewPort(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isInteger(value) && value >= 1 && value <= 65535 ? value : null;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d{1,5}$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return parsed >= 1 && parsed <= 65535 ? parsed : null;
}

/**
 * URLs worth trying for a preview, best first. The server may hand back a
 * tunnel bound to its own loopback (`127.0.0.1:<random>`), which a browser on
 * another machine cannot reach — the direct host URL comes first.
 */
export function previewUrlCandidates(
  server: Pick<PreviewServerInfo, "url" | "directUrl" | "browserPort">,
  hostname?: string,
): string[] {
  if (server.browserPort && hostname) {
    return [`http://${hostname}:${server.browserPort}`];
  }
  const urls = [server.directUrl, server.url].filter(
    (value): value is string => typeof value === "string" && value.length > 0,
  );
  return Array.from(new Set(urls));
}

export function isPreviewActive(status: PreviewServerStatus): boolean {
  return status === "starting" || status === "running";
}

export function shouldPollPreview(servers: PreviewServerInfo[]): boolean {
  return servers.some((server) => isPreviewActive(server.status));
}

export function formatPreviewStatus(status: PreviewServerStatus): string {
  switch (status) {
    case "starting":
      return "Starting…";
    case "running":
      return "Running";
    case "stopped":
      return "Stopped";
    case "error":
      return "Error";
  }
}

export function buildPreviewQuery(options: {
  connectionId?: number;
  directory?: string;
}): string {
  const params = new URLSearchParams();
  if (typeof options.connectionId === "number" && Number.isFinite(options.connectionId)) {
    params.set("connectionId", String(options.connectionId));
  }
  const dir = options.directory?.trim();
  if (dir) params.set("directory", dir);
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function previewStatusDotClass(status: PreviewServerStatus): string {
  switch (status) {
    case "running":
      return "bg-emerald-400";
    case "starting":
      return "bg-amber-400 animate-pulse";
    case "error":
      return "bg-rose-400";
    default:
      return "bg-neutral-600";
  }
}
