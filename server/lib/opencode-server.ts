import { spawn, type ChildProcess } from "child_process";
import crypto from "crypto";
import net from "net";
import { logger } from "./logger.js";
import { HOSTD_URL, HOSTD_HOST, HOSTD_UNREACHABLE, hostdCall } from "./hostd.js";
import { agentPreflight, missingBinaryMessage } from "./agent-preflight.js";
import { basicAuthHeader } from "./opencode-v2.js";
import { resolveScope } from "./scope.js";
import { scopeEnv, withTaskEnv } from "./task-env.js";

const PORT_RANGE_START = 4791;
const PORT_RANGE_END = 4891;
const READY_TIMEOUT_MS = 60_000;
const KILL_GRACE_MS = 5_000;
const IDLE_TIMEOUT_MS =
  process.env.OPENCODE_IDLE_TIMEOUT_MS === "0"
    ? 0
    : Math.max(30_000, Number(process.env.OPENCODE_IDLE_TIMEOUT_MS) || 10 * 60_000);
const IDLE_REAP_INTERVAL_MS = 30_000;

// Two execution modes: local spawn, or remote control of the host daemon
// (OPENCODE_HOSTD_URL set), in which case the opencode API is proxied to the
// serve the daemon spawned. See server/lib/hostd.ts for the URL resolution and
// the daemon client.
export const OPENCODE_PROXY_HOST = HOSTD_URL ? HOSTD_HOST : "127.0.0.1";

export interface OpencodeScope {
  id: string;
  directory: string;
  connectionId: number | null;
}

export interface OpencodeResult {
  running: boolean;
  port?: number | null;
  status?: number;
  error?: string;
}

const remotePorts = new Map<string, number>();
const remotePasswords = new Map<string, string>();

interface Managed {
  proc: ChildProcess;
  port: number;
  password: string;
  idleSince: number | null;
}

const managed = new Map<string, Managed>();

// In-flight starts: /stop arriving during the readiness wait must cancel the
// spawn instead of silently no-op'ing (entry lands in `managed` only once
// ready, so without it the process starts *after* the UI said "stopped").
const starting = new Map<string, { proc: ChildProcess; cancelled: boolean }>();

// Children are spawned detached (own process group) so a group kill takes
// down wrapper children too — including whatever actually holds the port.
function killTree(pid: number, signal: NodeJS.Signals) {
  try {
    process.kill(-pid, signal);
  } catch {
    try {
      process.kill(pid, signal);
    } catch {
      /* already gone */
    }
  }
}

function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port, "127.0.0.1");
  });
}

async function findFreePort(): Promise<number | null> {
  for (let port = PORT_RANGE_START; port <= PORT_RANGE_END; port++) {
    if (await isPortFree(port)) return port;
  }
  return null;
}

async function waitUntilReady(
  proc: ChildProcess,
  port: number,
  password: string,
  timeoutMs: number,
  isDead: () => boolean,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (proc.exitCode !== null || isDead()) return false;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/info`, {
        headers: { authorization: basicAuthHeader(password) },
        signal: AbortSignal.timeout(1200),
      });
      void res.body?.cancel();
      if (res.ok) return true;
    } catch {}
    if (Date.now() > deadline) return false;
    await new Promise((r) => setTimeout(r, 500));
  }
}

function stopOne(proc: ChildProcess) {
  if (proc.exitCode === null && proc.pid) {
    killTree(proc.pid, "SIGTERM");
    setTimeout(() => {
      if (proc.exitCode === null && proc.pid) killTree(proc.pid, "SIGKILL");
    }, KILL_GRACE_MS);
  }
}

// Kill every managed child when the API server dies, whatever the signal.
function killAll() {
  for (const entry of managed.values()) stopOne(entry.proc);
  managed.clear();
}
for (const signal of ["exit", "SIGINT", "SIGTERM"] as const) {
  process.on(signal, killAll);
}

// Pure idle-release policy (mirrors hostd/opencode-hostd.mjs). busy === null
// means the status probe failed — never kill on a transient hiccup.
function idleDecision(
  idleSince: number | null,
  now: number,
  busy: boolean | null,
  timeoutMs: number,
): { action: "busy" | "idle" | "skip" | "release"; idleSince: number | null } {
  if (busy === null) return { action: "skip", idleSince };
  if (busy) return { action: "busy", idleSince: null };
  if (idleSince === null) return { action: "idle", idleSince: now };
  return now - idleSince >= timeoutMs
    ? { action: "release", idleSince }
    : { action: "idle", idleSince };
}

async function anySessionBusy(port: number, password: string): Promise<boolean | null> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/session/active`, {
      headers: { authorization: basicAuthHeader(password) },
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) {
      void res.body?.cancel();
      return null;
    }
    const json = (await res.json()) as { data?: Record<string, unknown> | unknown[] };
    const data = json?.data;
    if (Array.isArray(data)) return data.length > 0;
    return Boolean(data && typeof data === "object" && Object.keys(data).length > 0);
  } catch {
    return null;
  }
}

async function reapIdle() {
  for (const [id, entry] of [...managed]) {
    if (entry.proc.exitCode !== null) {
      managed.delete(id);
      continue;
    }
    if (IDLE_TIMEOUT_MS <= 0) continue;
    const now = Date.now();
    const d = idleDecision(entry.idleSince, now, await anySessionBusy(entry.port, entry.password), IDLE_TIMEOUT_MS);
    if (managed.get(id) !== entry) continue;
    entry.idleSince = d.idleSince;
    if (d.action === "release") {
      managed.delete(id);
      logger.info("[OpenCode] idle release", { projectId: id, idleMs: now - (d.idleSince ?? now) });
      stopOne(entry.proc);
    }
  }
}
setInterval(() => void reapIdle(), IDLE_REAP_INTERVAL_MS).unref();

export async function startOpencode(project: OpencodeScope): Promise<OpencodeResult> {
  try {
    const existing = managed.get(project.id);
    if (existing && existing.proc.exitCode === null) {
      return { running: true, port: existing.port };
    }
    managed.delete(project.id);

    const problem = agentPreflight(project, "opencode", { checkLocalDirectory: !HOSTD_URL });
    if (problem) return { running: false, status: 400, error: problem };

    const env = await scopeEnv(project.id);

    if (HOSTD_URL) {
      try {
        const r = await hostdCall("/start", {
          method: "POST",
          body: { dir: project.directory, ...(Object.keys(env).length ? { env } : {}) },
        });
        if (r.status === 200 && typeof r.json.port === "number") {
          remotePorts.set(project.id, r.json.port);
          if (typeof r.json.password === "string" && r.json.password) {
            remotePasswords.set(project.id, r.json.password);
          } else {
            remotePasswords.delete(project.id);
          }
          logger.info("[OpenCode] started via host daemon", { projectId: project.id, port: r.json.port });
          return { running: true, port: r.json.port };
        }
        return {
          running: false,
          status: r.json.error ? r.status : 502,
          error: r.json.error || "host daemon start failed",
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error("[OpenCode] host daemon unreachable", { url: HOSTD_URL, error: message });
        return { running: false, status: 502, error: HOSTD_UNREACHABLE };
      }
    }

    const port = await findFreePort();
    if (!port) return { running: false, status: 502, error: "No free port in 4791-4891" };
    const password = crypto.randomBytes(24).toString("hex");

    const proc = spawn("opencode", ["serve", "--port", String(port), "--hostname", "127.0.0.1"], {
      cwd: project.directory,
      env: { ...withTaskEnv(process.env, env), OPENCODE_SERVER_PASSWORD: password },
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    // stdio piped (not "ignore") so spawn ENOENT + crash output reach the 502 body.
    let spawnError: string | null = null;
    let outputTail = "";
    const absorb = (chunk: Buffer) => {
      outputTail = (outputTail + String(chunk)).slice(-500);
    };
    proc.stdout?.on("data", absorb);
    proc.stderr?.on("data", absorb);
    proc.on("error", (err) => {
      spawnError = err.message.includes("ENOENT") ? missingBinaryMessage("opencode") : err.message;
    });
    proc.on("exit", () => {
      if (managed.get(project.id)?.proc === proc) managed.delete(project.id);
    });

    const job = { proc, cancelled: false };
    starting.set(project.id, job);
    const ready = await waitUntilReady(
      proc,
      port,
      password,
      READY_TIMEOUT_MS,
      () => spawnError !== null || job.cancelled,
    );
    if (starting.get(project.id) === job) starting.delete(project.id);
    if (job.cancelled) {
      stopOne(proc);
      return { running: false };
    }
    if (!ready) {
      if (proc.pid) killTree(proc.pid, "SIGKILL");
      const detail = spawnError
        ? `failed to launch "opencode serve": ${spawnError}`
        : outputTail
          ? `no healthy response in time; last output: ${outputTail.trim()}`
          : "opencode serve did not become ready in time";
      logger.error("[OpenCode] start failed", { projectId: project.id, port, detail });
      return { running: false, status: 502, error: detail };
    }

    managed.set(project.id, { proc, port, password, idleSince: Date.now() });
    logger.info("[OpenCode] started", { projectId: project.id, port, pid: proc.pid });
    return { running: true, port };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to start opencode";
    logger.error("[OpenCode] start error", { error: message });
    return { running: false, status: 500, error: message };
  }
}

export async function stopOpencode(id: string): Promise<void> {
  if (HOSTD_URL) {
    remotePorts.delete(id);
    remotePasswords.delete(id);
    try {
      const scope = await resolveScope(id);
      if (scope?.directory) await hostdCall("/stop", { method: "POST", body: { dir: scope.directory } });
    } catch (err) {
      logger.warn("[OpenCode] host daemon stop failed", {
        projectId: id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }
  const inflight = starting.get(id);
  if (inflight) {
    inflight.cancelled = true;
    if (inflight.proc.pid) killTree(inflight.proc.pid, "SIGTERM");
  }
  const entry = managed.get(id);
  if (entry) {
    managed.delete(id);
    stopOne(entry.proc);
  }
}

export async function statusOpencode(id: string): Promise<OpencodeResult> {
  if (HOSTD_URL) {
    const scope = await resolveScope(id);
    if (!scope?.directory) return { running: false, port: null };
    // Unknown != stopped: a daemon hiccup must 502 so the UI keeps its last
    // known state instead of flickering to "stopped".
    try {
      const r = await hostdCall("/status", { query: { dir: scope.directory } });
      if (r.status !== 200) {
        return { running: false, port: null, status: 502, error: r.json.error || "host daemon status failed" };
      }
      const running = Boolean(r.json.running);
      const port = typeof r.json.port === "number" ? r.json.port : null;
      if (running && port) {
        remotePorts.set(id, port);
        if (typeof r.json.password === "string" && r.json.password) {
          remotePasswords.set(id, r.json.password);
        }
      } else {
        remotePorts.delete(id);
        remotePasswords.delete(id);
      }
      return { running, port };
    } catch {
      return { running: false, port: null, status: 502, error: HOSTD_UNREACHABLE };
    }
  }
  const entry = managed.get(id);
  const running = Boolean(entry && entry.proc.exitCode === null && !entry.proc.killed);
  if (entry && !running) managed.delete(id);
  return { running, port: running && entry ? entry.port : null };
}

export function currentOpencodePort(id: string): number | null {
  const entry = managed.get(id);
  if (entry && entry.proc.exitCode !== null) managed.delete(id);
  const port =
    entry && entry.proc.exitCode === null ? entry.port : remotePorts.get(id);
  return port ?? null;
}

export function currentOpencodePassword(id: string): string | null {
  const entry = managed.get(id);
  if (entry && entry.proc.exitCode !== null) managed.delete(id);
  if (entry && entry.proc.exitCode === null) return entry.password;
  return remotePasswords.get(id) ?? null;
}

export async function ensureOpencodePort(id: string): Promise<number> {
  const existing = currentOpencodePort(id);
  if (existing) return existing;
  const scope = await resolveScope(id);
  if (!scope || !scope.directory) throw new Error("Project not found or has no directory");
  const result = await startOpencode({
    id: scope.id,
    directory: scope.directory,
    connectionId: scope.connectionId,
  });
  if (!result.running || typeof result.port !== "number") {
    throw new Error(result.error || "opencode is not running");
  }
  return result.port;
}

export async function patchOpencodeSession(
  port: number,
  sessionId: string,
  title: string,
  password?: string | null,
): Promise<void> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (password) headers.authorization = basicAuthHeader(password);
  const res = await fetch(
    `http://${OPENCODE_PROXY_HOST}:${port}/api/session/${encodeURIComponent(sessionId)}`,
    {
      method: "PATCH",
      headers,
      body: JSON.stringify({ title }),
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`opencode rename failed (${res.status})${detail ? `: ${detail.slice(0, 200)}` : ""}`);
  }
  void res.body?.cancel();
}

export async function renameOpencodeSession(id: string, sessionId: string, title: string): Promise<void> {
  const port = await ensureOpencodePort(id);
  await patchOpencodeSession(port, sessionId, title, currentOpencodePassword(id));
}
