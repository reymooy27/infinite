import fs from "fs";

// Shared client for the host daemon (hostd/opencode-hostd.mjs). The Docker
// backend can't launch host binaries, so opencode/claude/codex are spawned by
// the daemon on the host and reached through the Docker host gateway. A loopback
// host in OPENCODE_HOSTD_URL means "the host's loopback": true when the server
// runs natively, but inside a container loopback is the container itself, so it
// is swapped for the Docker host gateway.
export const IN_CONTAINER =
  process.env.OPENCODE_IN_CONTAINER === "1" ||
  (() => {
    try {
      return fs.existsSync("/.dockerenv");
    } catch {
      return false;
    }
  })();

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]", "0.0.0.0"]);

function resolveHostdUrl(raw: string): string {
  if (!raw) return "";
  try {
    const u = new URL(raw);
    if (IN_CONTAINER && LOOPBACK_HOSTS.has(u.hostname)) u.hostname = "host.docker.internal";
    return u.toString().replace(/\/+$/, "");
  } catch {
    return raw;
  }
}

function urlHost(raw: string, fallback: string): string {
  try {
    return new URL(raw).hostname;
  } catch {
    return fallback;
  }
}

const RAW_HOSTD_URL = (process.env.OPENCODE_HOSTD_URL || "").replace(/\/+$/, "");
export const HOSTD_URL = resolveHostdUrl(RAW_HOSTD_URL);
// Where the backend reaches an `opencode serve` the daemon spawned.
export const HOSTD_HOST = HOSTD_URL ? urlHost(HOSTD_URL, "127.0.0.1") : "127.0.0.1";
export const HOSTD_TOKEN = String(process.env["OPENCODE_HOSTD" + "_TOKEN"] ?? "");
export const hostdConfigured = Boolean(HOSTD_URL);
export const HOSTD_UNREACHABLE =
  `opencode host daemon unreachable at ${HOSTD_URL} — is the host daemon running? ` +
  `on the host run "npm run setup:opencode" and restart the server`;

const DAEMON_TIMEOUT_MS = 90_000;

export interface HostdReply {
  status: number;
  // `password` is the per-serve opencode API password. Server-side only — never
  // forward it to browser/mobile clients.
  json: { running?: boolean; port?: number | null; password?: string; error?: string };
}

// Env keys the backend may pass to host-spawned processes. The daemon re-checks
// this allowlist; never let an arbitrary env (LD_PRELOAD, PATH, HOME, …) through.
export const HOSTD_ENV_KEY = /^(PORT|TASK_[A-Z0-9_]+|INFINITE_TASK_[A-Z0-9_]+)$/;

export async function hostdCall(
  pathname: string,
  opts: { method?: string; body?: unknown; query?: Record<string, string> } = {},
): Promise<HostdReply> {
  const url = new URL(HOSTD_URL + pathname);
  for (const [k, v] of Object.entries(opts.query || {})) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method: opts.method || "GET",
    headers: {
      authorization: `Bearer ${HOSTD_TOKEN}`,
      ...(opts.body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    signal: AbortSignal.timeout(DAEMON_TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => ({}))) as HostdReply["json"];
  return { status: res.status, json };
}

// One streamed frame from POST /exec: stdout/stderr chunks, the exit code, or a
// spawn/setup error the daemon reports before exiting.
export interface ExecFrame {
  t: "start" | "ping" | "out" | "err" | "exit" | "error";
  id?: string;
  d?: string;
  code?: number;
  message?: string;
}

// Runs a whitelisted harness CLI (claude|codex) on the host and yields its output
// frames. No overall timeout — a turn can run for minutes; abort via `signal`
// (e.g. the HTTP request closing) to kill the child.
export type HostdBin = "claude" | "codex" | "agy" | "omp" | "dsh" | "claude-agent-acp" | "codex-acp";

export async function* hostdExec(
  bin: HostdBin,
  args: string[],
  dir: string,
  signal?: AbortSignal,
  onStart?: (write: (line: string) => void, close: () => void) => void,
  env?: Record<string, string>,
): AsyncGenerator<ExecFrame> {
  const res = await fetch(HOSTD_URL + "/exec", {
    method: "POST",
    headers: { authorization: `Bearer ${HOSTD_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({
      bin,
      args,
      dir,
      interactive: Boolean(onStart),
      ...(env && Object.keys(env).length ? { env } : {}),
    }),
    signal,
  });
  if (!res.ok || !res.body) {
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    yield { t: "error", message: json.error || `host daemon exec failed (${res.status})` };
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      try {
        const frame = JSON.parse(line) as ExecFrame;
        if (frame.t === "start" && frame.id && onStart) {
          const id = frame.id;
          const post = (body: unknown) => {
            void fetch(HOSTD_URL + "/exec/" + encodeURIComponent(id) + "/input", {
              method: "POST",
              headers: {
                authorization: `Bearer ${HOSTD_TOKEN}`,
                "content-type": "application/json",
              },
              body: JSON.stringify(body),
            }).catch(() => {});
          };
          onStart((data) => post({ data }), () => post({ close: true }));
        }
        yield frame;
      } catch {
        /* skip malformed frame */
      }
    }
  }
}
