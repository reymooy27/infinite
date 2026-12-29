import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";

export type PreviewServerStatus = "starting" | "running" | "stopped" | "error";

export interface PreviewServerInfo {
  id: string;
  scopeId: string;
  name: string;
  command: string;
  port: number | null;
  url: string | null;
  /** Browser-reachable URL (SSH host + port). `url` may be a server-local tunnel. */
  directUrl: string | null;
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
}

type PackageManager = "npm" | "pnpm" | "yarn" | "bun";

interface PackageJsonLike {
  scripts?: Record<string, unknown>;
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
}

const SCRIPT_PRIORITY = ["dev", "start", "serve", "preview"];
const DEFAULT_MAX_LOG_LINES = 400;
const DEFAULT_STARTUP_GRACE_MS = 1200;

export function parsePort(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isInteger(value) && value >= 1 && value <= 65535 ? value : null;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d{1,5}$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return parsed >= 1 && parsed <= 65535 ? parsed : null;
}

export function previewUrl(port: number, host = "127.0.0.1"): string {
  return `http://${host}:${port}`;
}

function detectPackageManager(lockfiles: string[] | undefined): PackageManager {
  if (!lockfiles?.length) return "npm";
  if (lockfiles.includes("pnpm-lock.yaml")) return "pnpm";
  if (lockfiles.includes("yarn.lock")) return "yarn";
  if (lockfiles.includes("bun.lockb") || lockfiles.includes("bun.lock")) return "bun";
  return "npm";
}

function buildScriptCommand(script: string, packageManager: PackageManager): string {
  if (packageManager === "npm") return `npm run ${script}`;
  if (packageManager === "pnpm") return `pnpm run ${script}`;
  if (packageManager === "yarn") return `yarn ${script}`;
  return `bun run ${script}`;
}

function detectPortFromCommand(command: string): number | null {
  const explicit = /(?:--port(?:=|\s+)|-p\s+)(\d{2,5})\b/.exec(command);
  if (explicit) {
    const port = parsePort(explicit[1]);
    if (port) return port;
  }
  const lowered = command.toLowerCase();
  if (/\bvite(?:\s+preview)?\b/.test(lowered)) {
    return /\bpreview\b/.test(lowered) ? 4173 : 5173;
  }
  if (/\b(next|nuxt|react-scripts)\b.*\b(dev|start)\b/.test(lowered)) return 3000;
  if (/\bastro\b.*\bdev\b/.test(lowered)) return 4321;
  if (/\bng\s+serve\b/.test(lowered)) return 4200;
  if (/\b(webpack|webpack-dev-server)\b.*\bserve\b/.test(lowered)) return 8080;
  if (/\b(svelte-kit|remix)\b.*\bdev\b/.test(lowered)) return 5173;
  return null;
}

export function detectPreviewCommand(
  pkg: PackageJsonLike | null | undefined,
  options: {
    fallbackPort?: number | null;
    lockfiles?: string[];
    packageManager?: PackageManager;
  } = {},
): PreviewDetection {
  const rawScripts =
    pkg && typeof pkg === "object" && pkg.scripts && typeof pkg.scripts === "object"
      ? pkg.scripts
      : {};
  const scriptMap: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawScripts)) {
    if (typeof value === "string" && value.trim()) scriptMap[key] = value.trim();
  }
  const scripts = Object.keys(scriptMap);
  const packageManager = options.packageManager ?? detectPackageManager(options.lockfiles);
  const fallbackPort = parsePort(options.fallbackPort ?? null);

  let chosen: string | null = null;
  for (const name of SCRIPT_PRIORITY) {
    if (scriptMap[name]) {
      chosen = name;
      break;
    }
  }
  if (!chosen) {
    chosen =
      scripts.find((name) => /^(dev|start|serve)([:_-]|$)/i.test(name)) ?? null;
  }

  if (!chosen) {
    return { command: null, port: fallbackPort, script: null, scripts };
  }

  const command = buildScriptCommand(chosen, packageManager);
  const port = detectPortFromCommand(scriptMap[chosen]) ?? fallbackPort;
  return { command, port, script: chosen, scripts };
}

export function parsePortFromLogs(logs: string[]): number | null {
  const pattern =
    /(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[[0-9a-f:]+\]):(\d{2,5})\b/gi;
  for (let i = logs.length - 1; i >= 0; i -= 1) {
    const line = logs[i];
    let match: RegExpExecArray | null;
    pattern.lastIndex = 0;
    let found: number | null = null;
    while ((match = pattern.exec(line)) !== null) {
      const port = parsePort(match[1]);
      if (port) found = port;
    }
    if (found) return found;
  }
  return null;
}

export function isListeningLog(text: string): boolean {
  return (
    /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[[0-9a-f:]+\]):\d{2,5}/i.test(text) ||
    /\b(?:ready in|server running|listening on|local:)\b/i.test(text)
  );
}

export function appendLogs(
  existing: string[],
  newLines: string[],
  maxLines = DEFAULT_MAX_LOG_LINES,
): string[] {
  const merged = [...existing, ...newLines];
  return merged.length > maxLines ? merged.slice(merged.length - maxLines) : merged;
}

export function quoteShellArg(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function buildRemotePreviewStartCommand(input: {
  directory: string;
  command: string;
  port: number;
  logFile: string;
}): string {
  const dir = quoteShellArg(input.directory);
  const log = quoteShellArg(input.logFile);
  const run = quoteShellArg(
    `PORT=${input.port} HOST=127.0.0.1 ${input.command}`,
  );
  return `cd -- ${dir} && (if command -v setsid >/dev/null 2>&1; then setsid nohup sh -c ${run} > ${log} 2>&1 < /dev/null & else nohup sh -c ${run} > ${log} 2>&1 < /dev/null & fi; echo $!)`;
}

export function parseRemotePid(stdout: string): number | null {
  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (/^\d+$/.test(lines[i])) {
      const pid = Number.parseInt(lines[i], 10);
      if (pid > 1) return pid;
    }
  }
  return null;
}

function requirePid(pid: number): void {
  if (!Number.isInteger(pid) || pid <= 1) {
    throw new Error("Invalid preview process id");
  }
}

export function buildRemotePreviewStatusCommand(pid: number): string {
  requirePid(pid);
  return `kill -0 ${pid} 2>/dev/null && echo running || echo stopped`;
}

export function parseRemoteStatus(stdout: string): "running" | "stopped" {
  return /\brunning\b/i.test(stdout) ? "running" : "stopped";
}

export function buildRemotePreviewLogsCommand(
  logFile: string,
  maxLines = 200,
): string {
  const lines = Math.max(1, Math.min(2000, Math.floor(maxLines)));
  return `tail -n ${lines} -- ${quoteShellArg(logFile)} 2>/dev/null || true`;
}

export function buildRemotePreviewStopCommand(pid: number): string {
  requirePid(pid);
  return [
    `kill -TERM -${pid} 2>/dev/null || kill -TERM ${pid} 2>/dev/null || true`,
    `kill -9 -${pid} 2>/dev/null || kill -9 ${pid} 2>/dev/null || true`,
  ].join("; ");
}

export const REMOTE_PREVIEW_PKG_MARKER = "@@INFINITE_PREVIEW_PKG";
export const REMOTE_PREVIEW_LOCK_MARKER = "@@INFINITE_PREVIEW_LOCK";

export function buildRemotePreviewDetectCommand(directory: string): string {
  const dir = quoteShellArg(directory);
  return [
    `cd -- ${dir} || exit 1`,
    `printf '${REMOTE_PREVIEW_PKG_MARKER}\\n'`,
    "cat -- package.json 2>/dev/null || true",
    `printf '\\n${REMOTE_PREVIEW_LOCK_MARKER}\\n'`,
    "for f in pnpm-lock.yaml yarn.lock bun.lockb bun.lock package-lock.json; do [ -f \"$f\" ] && echo \"$f\"; done",
    "true",
  ].join("; ");
}

export function parseRemotePreviewDetectOutput(stdout: string): {
  pkg: PackageJsonLike | null;
  lockfiles: string[];
} {
  const pkgIndex = stdout.indexOf(REMOTE_PREVIEW_PKG_MARKER);
  const lockIndex = stdout.indexOf(REMOTE_PREVIEW_LOCK_MARKER);
  if (pkgIndex === -1 || lockIndex === -1 || lockIndex < pkgIndex) {
    return { pkg: null, lockfiles: [] };
  }
  const pkgBody = stdout
    .slice(pkgIndex + REMOTE_PREVIEW_PKG_MARKER.length, lockIndex)
    .trim();
  const lockBody = stdout.slice(lockIndex + REMOTE_PREVIEW_LOCK_MARKER.length);
  let pkg: PackageJsonLike | null = null;
  if (pkgBody) {
    try {
      const parsed: unknown = JSON.parse(pkgBody);
      if (parsed && typeof parsed === "object") pkg = parsed as PackageJsonLike;
    } catch {
      pkg = null;
    }
  }
  const lockfiles = lockBody
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return { pkg, lockfiles };
}

export const REMOTE_PREVIEW_STATUS_MARKER = "@@INFINITE_PREVIEW_STATUS";
export const REMOTE_PREVIEW_LOG_MARKER = "@@INFINITE_PREVIEW_LOG";

export function buildRemotePreviewInspectCommand(
  pid: number,
  logFile: string,
  maxLines = 200,
): string {
  requirePid(pid);
  return [
    `printf '${REMOTE_PREVIEW_STATUS_MARKER}\\n'`,
    `(${buildRemotePreviewStatusCommand(pid)})`,
    `printf '\\n${REMOTE_PREVIEW_LOG_MARKER}\\n'`,
    `(${buildRemotePreviewLogsCommand(logFile, maxLines)})`,
  ].join("; ");
}

export function parseRemotePreviewInspect(stdout: string): {
  status: "running" | "stopped";
  logs: string[];
} {
  const statusIndex = stdout.indexOf(REMOTE_PREVIEW_STATUS_MARKER);
  const logIndex = stdout.indexOf(REMOTE_PREVIEW_LOG_MARKER);
  if (statusIndex === -1 || logIndex === -1 || logIndex < statusIndex) {
    return { status: parseRemoteStatus(stdout), logs: [] };
  }
  const statusBody = stdout
    .slice(statusIndex + REMOTE_PREVIEW_STATUS_MARKER.length, logIndex)
    .trim();
  const logBody = stdout.slice(logIndex + REMOTE_PREVIEW_LOG_MARKER.length);
  const logs = logBody.split(/\r?\n/);
  if (logs.length > 0 && logs[0] === "") logs.shift();
  if (logs.length > 0 && logs[logs.length - 1] === "") logs.pop();
  return { status: parseRemoteStatus(statusBody), logs };
}

export interface LocalPreviewManagerOptions {
  id?: () => string;
  startupGraceMs?: number;
  maxLogLines?: number;
}

interface LocalEntry {
  info: PreviewServerInfo;
  child: ChildProcess | null;
  userStopped: boolean;
  stdoutBuffer: string;
  stderrBuffer: string;
  startupTimer: ReturnType<typeof setTimeout> | null;
}

function snapshot(entry: LocalEntry): PreviewServerInfo {
  return { ...entry.info, logs: [...entry.info.logs] };
}

function isProcessGroupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function isLocalChildAlive(
  child: ChildProcess,
  groupKill: boolean,
  pid: number | null,
): boolean {
  if (groupKill && pid) return isProcessGroupAlive(pid);
  return child.exitCode === null && child.signalCode === null;
}

function signalLocalChildTree(child: ChildProcess, signal: NodeJS.Signals): void {
  const pid = child.pid;
  if (pid && process.platform !== "win32") {
    try {
      process.kill(-pid, signal);
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") return;
    }
  }
  try {
    child.kill(signal);
  } catch {
    // already exited
  }
}

export class LocalPreviewManager {
  private readonly entries = new Map<string, LocalEntry>();
  private readonly id: () => string;
  private readonly startupGraceMs: number;
  private readonly maxLogLines: number;

  constructor(options: LocalPreviewManagerOptions = {}) {
    this.id = options.id ?? (() => randomUUID());
    this.startupGraceMs = options.startupGraceMs ?? DEFAULT_STARTUP_GRACE_MS;
    this.maxLogLines = options.maxLogLines ?? DEFAULT_MAX_LOG_LINES;
  }

  list(scopeId: string): PreviewServerInfo[] {
    return [...this.entries.values()]
      .filter((entry) => entry.info.scopeId === scopeId)
      .map(snapshot)
      .sort((a, b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? ""));
  }

  get(id: string): PreviewServerInfo | null {
    const entry = this.entries.get(id);
    return entry ? snapshot(entry) : null;
  }

  async start(input: {
    scopeId: string;
    directory: string;
    command: string;
    port: number | string;
    name?: string | null;
    connectionId?: number | null;
  }): Promise<PreviewServerInfo> {
    const command = input.command.trim();
    if (!command) throw new Error("Command is required");
    const port = parsePort(input.port);
    if (!port) throw new Error("Invalid port");

    let info;
    try {
      info = await stat(input.directory);
    } catch {
      throw new Error("Project directory not found");
    }
    if (!info.isDirectory()) throw new Error("Project directory not found");

    for (const entry of this.entries.values()) {
      const active =
        entry.info.status === "starting" || entry.info.status === "running";
      if (active && entry.info.port === port) {
        throw new Error(
          `Port ${port} is already used by preview "${entry.info.name}"`,
        );
      }
    }

    const id = this.id();
    const startedAt = new Date().toISOString();
    const name = input.name?.trim() || `Preview ${port}`;
    const child = spawn(command, [], {
      cwd: input.directory,
      env: {
        ...process.env,
        PORT: String(port),
        HOST: "127.0.0.1",
      },
      shell: true,
      // Own process group so stop() can signal the shell and every child it spawned.
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });

    const entry: LocalEntry = {
      info: {
        id,
        scopeId: input.scopeId,
        name,
        command,
        port,
        url: previewUrl(port),
        directUrl: previewUrl(port),
        status: "starting",
        pid: child.pid ?? null,
        error: null,
        logs: [],
        startedAt,
        stoppedAt: null,
        exitCode: null,
        connectionId: input.connectionId ?? null,
        directory: input.directory,
        remote: false,
      },
      child,
      userStopped: false,
      stdoutBuffer: "",
      stderrBuffer: "",
      startupTimer: null,
    };
    this.entries.set(id, entry);

    const markRunning = (entryToMark: LocalEntry) => {
      if (entryToMark.info.status === "starting") {
        entryToMark.info.status = "running";
      }
    };

    const handleChunk = (stream: "stdout" | "stderr", chunk: Buffer | string) => {
      const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
      const key = stream === "stdout" ? "stdoutBuffer" : "stderrBuffer";
      const combined = entry[key] + text;
      const lines = combined.split(/\r?\n/);
      entry[key] = lines.pop() ?? "";
      if (lines.length > 0) {
        entry.info.logs = appendLogs(entry.info.logs, lines, this.maxLogLines);
      }
      if (isListeningLog(text)) markRunning(entry);
      const logPort = parsePortFromLogs([text]);
      if (logPort && logPort !== entry.info.port) {
        entry.info.port = logPort;
        entry.info.url = previewUrl(logPort);
        entry.info.directUrl = previewUrl(logPort);
      }
    };

    child.stdout?.on("data", (chunk: Buffer | string) => handleChunk("stdout", chunk));
    child.stderr?.on("data", (chunk: Buffer | string) => handleChunk("stderr", chunk));

    entry.startupTimer = setTimeout(() => {
      entry.startupTimer = null;
      if (entry.info.status === "starting") markRunning(entry);
    }, this.startupGraceMs);
    entry.startupTimer.unref?.();

    child.on("error", (error: Error) => {
      if (entry.startupTimer) {
        clearTimeout(entry.startupTimer);
        entry.startupTimer = null;
      }
      entry.info.status = "error";
      entry.info.error = error.message;
      entry.info.stoppedAt = new Date().toISOString();
    });

    child.on("exit", (code: number | null, signal: NodeJS.Signals | null) => {
      if (entry.startupTimer) {
        clearTimeout(entry.startupTimer);
        entry.startupTimer = null;
      }
      entry.child = null;
      entry.info.pid = null;
      entry.info.exitCode = code;
      entry.info.stoppedAt = new Date().toISOString();
      for (const key of ["stdoutBuffer", "stderrBuffer"] as const) {
        if (entry[key]) {
          entry.info.logs = appendLogs(entry.info.logs, [entry[key]], this.maxLogLines);
          entry[key] = "";
        }
      }
      if (entry.userStopped || code === 0 || signal) {
        entry.info.status = "stopped";
      } else {
        entry.info.status = "error";
        entry.info.error = `Exited with code ${code ?? "unknown"}`;
      }
    });

    return snapshot(entry);
  }

  async stop(id: string): Promise<PreviewServerInfo | null> {
    const entry = this.entries.get(id);
    if (!entry) return null;
    entry.userStopped = true;
    if (entry.startupTimer) {
      clearTimeout(entry.startupTimer);
      entry.startupTimer = null;
    }
    const child = entry.child;
    const pid = child?.pid ?? null;
    const groupKill = process.platform !== "win32" && pid !== null && pid > 1;
    if (child && isLocalChildAlive(child, groupKill, pid)) {
      const alive = () => isLocalChildAlive(child, groupKill, pid);
      signalLocalChildTree(child, "SIGTERM");
      const graceDeadline = Date.now() + 1500;
      while (Date.now() < graceDeadline && alive()) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      if (alive()) {
        signalLocalChildTree(child, "SIGKILL");
        const killDeadline = Date.now() + 500;
        while (Date.now() < killDeadline && alive()) {
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
      }
    }
    if (entry.info.status !== "stopped") {
      entry.info.status = "stopped";
      entry.info.stoppedAt = new Date().toISOString();
      entry.info.pid = null;
      entry.child = null;
    }
    return snapshot(entry);
  }

  async restart(id: string): Promise<PreviewServerInfo> {
    const existing = this.entries.get(id);
    if (!existing) throw new Error("Preview server not found");
    const { scopeId, directory, command, port, name, connectionId } = existing.info;
    await this.stop(id);
    if (!port) throw new Error("Invalid port");
    return this.start({ scopeId, directory, command, port, name, connectionId });
  }

  stopAll(): void {
    for (const entry of this.entries.values()) {
      if (entry.startupTimer) {
        clearTimeout(entry.startupTimer);
        entry.startupTimer = null;
      }
      if (entry.child && entry.child.exitCode === null) {
        entry.userStopped = true;
        signalLocalChildTree(entry.child, "SIGTERM");
      }
    }
  }
}

export const localPreviewManager = new LocalPreviewManager();
