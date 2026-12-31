#!/usr/bin/env node
// Host daemon that spawns `opencode serve` OUTSIDE the Docker backend.
// The backend runs in a bridge network, so it reaches this daemon — and the
// `opencode serve` processes this daemon spawns — through the Docker host
// gateway (host.docker.internal -> the host). Both therefore bind 0.0.0.0 by
// default. Override with OPENCODE_HOSTD_BIND / OPENCODE_SERVE_HOST to narrow
// exposure to one interface (e.g. the docker0 bridge IP) on an untrusted
// network.
// Contract: POST /start {dir} | POST /stop {dir} | GET /status?dir=...
// All routes require "Authorization: Bearer $OPENCODE_HOSTD_TOKEN".
// ponytail: single host, single user, token-auth, fixed arg vector;
// upgrade path = real auth + multi-host if ever needed.

import http from "node:http";
import { spawn } from "node:child_process";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import assert from "node:assert/strict";

const SELF = process.argv.includes("--selfcheck");
if (SELF && !process.env.OPENCODE_HOSTD_TOKEN) {
  process.env.OPENCODE_HOSTD_TOKEN = crypto.randomBytes(16).toString("hex");
}

const PORT = Number(process.env.OPENCODE_HOSTD_PORT || 7890);
// Bind 0.0.0.0 by default so a containerised backend reaches the daemon and the
// serves it spawns via host.docker.internal (the Docker host gateway). Set
// these to a specific interface (e.g. the docker0 IP) to narrow exposure.
const BIND_HOST = process.env.OPENCODE_HOSTD_BIND || "0.0.0.0";
const SERVE_HOST = process.env.OPENCODE_SERVE_HOST || "0.0.0.0";
const TOKEN = String(process.env["OPENCODE_HOSTD" + "_TOKEN"] ?? "");
const READY_TIMEOUT_MS = 60_000;
const KILL_GRACE_MS = 5_000;
// Idle release: killing an idle serve is safe because opencode persists
// sessions per directory — the next message re-spawns and resumes.
// OPENCODE_IDLE_TIMEOUT_MS=0 disables. Default 10 min.
const IDLE_TIMEOUT_MS =
  process.env.OPENCODE_IDLE_TIMEOUT_MS === "0"
    ? 0
    : Math.max(30_000, Number(process.env.OPENCODE_IDLE_TIMEOUT_MS) || 10 * 60_000);
const REAP_INTERVAL_MS = 30_000;
const RANGE_START = 4791;
const RANGE_END = 4891;
const STATE_FILE =
  process.env.INFINITE_HOSTD_STATE ||
  path.join(os.homedir(), ".local", "state", "infinite-opencode-hostd", "state.json");

if (!TOKEN) {
  console.error("infinite-opencode-hostd: OPENCODE_HOSTD_TOKEN is required");
  process.exit(2);
}

// dir -> { pid, port, proc|null }; proc is null for entries reclaimed from
// the state file after a daemon restart.
const serves = new Map();
const pending = new Map();
const execs = new Map();
let bin = null;

function resolveBin() {
  if (bin) return bin;
  const candidates = [
    process.env.OPENCODE_BIN,
    ...(process.env.PATH || "").split(path.delimiter).map((d) => path.join(d, "opencode")),
    path.join(os.homedir(), ".opencode", "bin", "opencode"),
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      fs.accessSync(c, fs.constants.X_OK);
      bin = c;
      return bin;
    } catch {
      /* not this candidate */
    }
  }
  throw new Error(
    "opencode binary not found (checked OPENCODE_BIN, PATH, ~/.opencode/bin); set OPENCODE_BIN",
  );
}

// claude/codex are one-shot CLIs (not long-running serves), so /exec streams a
// single invocation's output back as newline-delimited frames instead of
// tracking a process in `serves`. Both run on the host because that is where
// their auth lives (~/.claude, ~/.codex); a container has neither binary nor
// credentials. The whitelist keeps the endpoint from being an arbitrary shell.
const HARNESS_BINS = {
  claude: "CLAUDE_BIN",
  codex: "CODEX_BIN",
  agy: "AGY_BIN",
  omp: "OMP_BIN",
  dsh: "DSH_BIN",
  "claude-agent-acp": "CLAUDE_ACP_BIN",
  "codex-acp": "CODEX_ACP_BIN",
};

// codex is a `#!/usr/bin/env node` script, so the child needs node beside the
// resolved binary — nodeDir() puts this daemon's own node on the child PATH.
const nodeDir = () => path.dirname(process.execPath);

function harnessBin(name) {
  const envVar = HARNESS_BINS[name];
  const candidates = [
    envVar ? process.env[envVar] : null,
    ...(process.env.PATH || "").split(path.delimiter).map((d) => path.join(d, name)),
    path.join(os.homedir(), ".local", "bin", name),
    path.join(os.homedir(), ".bun", "bin", name),
    path.join(os.homedir(), ".npm-global", "bin", name),
    path.join("/usr/local/bin", name),
    path.join("/usr/bin", name),
  ];
  try {
    const nvm = path.join(os.homedir(), ".nvm", "versions", "node");
    for (const v of fs.readdirSync(nvm)) candidates.push(path.join(nvm, v, "bin", name));
  } catch {
    /* no nvm on this host */
  }
  for (const c of candidates.filter(Boolean)) {
    try {
      fs.accessSync(c, fs.constants.X_OK);
      return c;
    } catch {
      /* not this candidate */
    }
  }
  return null;
}

// Only task-scoped env reaches host children: a reserved dev-server PORT and
// INFINITE_TASK_* metadata. Anything else (PATH, HOME, LD_PRELOAD, …) stays
// with the daemon's own environment.
const ENV_KEY = /^(PORT|TASK_[A-Z0-9_]+|INFINITE_TASK_[A-Z0-9_]+)$/;
function pickedEnv(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (ENV_KEY.test(k) && typeof v === "string" && v.length <= 4096) out[k] = v;
  }
  return out;
}

// One-shot CLIs (omp/claude/codex/agy/dsh) read piped stdin as their prompt when
// stdin is not a TTY, so an open pipe makes them wait for EOF forever. Only the
// ACP harnesses and explicit interactive runs get a writable stdin.
function wantsStdin(name, interactive) {
  return interactive === true || String(name).endsWith("-acp");
}

function streamExec(req, res, name, args, dir, extraEnv = {}, interactive = false) {
  res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-cache, no-transform" });
  const frame = (obj) => {
    if (!res.writableEnded) res.write(JSON.stringify(obj) + "\n");
  };
  const binPath = harnessBin(name);
  if (!binPath) {
    frame({ t: "error", message: `${name} CLI not found on the host (checked ${HARNESS_BINS[name]}, PATH, ~/.local/bin, ~/.bun/bin, nvm)` });
    frame({ t: "exit", code: 127 });
    res.end();
    return;
  }
  const envPath = [path.dirname(binPath), nodeDir(), process.env.PATH || ""].filter(Boolean).join(path.delimiter);
  const baseEnv = { ...process.env };
  delete baseEnv.PORT; // only a task env may set PORT; never the daemon's own
  const proc = spawn(binPath, args, {
    cwd: dir,
    env: { ...baseEnv, PATH: envPath, ...extraEnv },
    stdio: [wantsStdin(name, interactive) ? "pipe" : "ignore", "pipe", "pipe"],
  });
  const execId = crypto.randomBytes(12).toString("hex");
  execs.set(execId, proc);
  proc.stdin?.on("error", () => {});
  frame({ t: "start", id: execId });
  const heartbeat = setInterval(() => frame({ t: "ping" }), 15_000);
  heartbeat.unref?.();
  let settled = false;
  const done = (code, message) => {
    if (settled) return;
    settled = true;
    clearInterval(heartbeat);
    execs.delete(execId);
    if (message) frame({ t: "error", message });
    frame({ t: "exit", code });
    if (!res.writableEnded) res.end();
  };
  proc.stdout.on("data", (chunk) => frame({ t: "out", d: String(chunk) }));
  proc.stderr.on("data", (chunk) => frame({ t: "err", d: String(chunk) }));
  proc.on("error", (err) => done(-1, err.message));
  proc.on("close", (code) => done(code ?? -1));
  const kill = () => {
    clearInterval(heartbeat);
    if (proc.exitCode === null) proc.kill("SIGTERM");
  };
  res.on("close", () => {
    if (!res.writableEnded) kill();
  });
  console.log(`exec ${name} dir=${dir} pid=${proc.pid}`);
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const basicAuth = (password) =>
  `Basic ${Buffer.from(`opencode:${password}`, "utf8").toString("base64")}`;

async function health(port, password, ms) {
  try {
    const headers = {};
    if (password) headers.authorization = basicAuth(password);
    const res = await fetch(`http://127.0.0.1:${port}/api/info`, {
      headers,
      signal: AbortSignal.timeout(ms),
    });
    void res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  }
}

function saveState() {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true, mode: 0o700 });
    const out = {};
    for (const [dir, s] of serves) out[dir] = { pid: s.pid, port: s.port, password: s.password };
    fs.writeFileSync(STATE_FILE, JSON.stringify(out, null, 2), { mode: 0o600 });
  } catch {
    /* state file is best-effort */
  }
}

async function loadState() {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    return;
  }
  for (const [dir, e] of Object.entries(raw ?? {})) {
    if (
      typeof e?.pid === "number" &&
      typeof e?.port === "number" &&
      typeof e?.password === "string" &&
      e.password &&
      alive(e.pid) &&
      (await health(e.port, e.password, 600))
    ) {
      serves.set(dir, {
        pid: e.pid,
        port: e.port,
        password: e.password,
        proc: null,
        idleSince: Date.now(),
      });
    }
  }
  saveState();
}

// Pure idle-release policy (mirrors server/routes/opencode.ts). busy === null
// means the status probe failed — never kill on a transient hiccup.
function idleDecision(idleSince, now, busy, timeoutMs) {
  if (busy === null) return { action: "skip", idleSince };
  if (busy) return { action: "busy", idleSince: null };
  if (idleSince === null) return { action: "idle", idleSince: now };
  return now - idleSince >= timeoutMs
    ? { action: "release", idleSince }
    : { action: "idle", idleSince };
}

async function anySessionBusy(port, password) {
  try {
    const headers = {};
    if (password) headers.authorization = basicAuth(password);
    const res = await fetch(`http://127.0.0.1:${port}/api/session/active`, {
      headers,
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) {
      void res.body?.cancel();
      return null;
    }
    const json = await res.json();
    const data = json?.data;
    if (Array.isArray(data)) return data.length > 0;
    return Boolean(data && typeof data === "object" && Object.keys(data).length > 0);
  } catch {
    return null;
  }
}

// A crashed/reclaimed child leaves a stale pid in the map — sweep it so the
// port is reclaimable and `/status` never reports a ghost as running.
async function reapServes() {
  for (const [dir, entry] of [...serves]) {
    if (!(await isLive(entry))) {
      serves.delete(dir);
      saveState();
      continue;
    }
    if (IDLE_TIMEOUT_MS <= 0) continue;
    const now = Date.now();
    const busy = await anySessionBusy(entry.port, entry.password);
    if (serves.get(dir) !== entry) continue;
    const d = idleDecision(entry.idleSince ?? null, now, busy, IDLE_TIMEOUT_MS);
    entry.idleSince = d.idleSince;
    if (d.action === "release") {
      serves.delete(dir);
      killEntry(entry);
      saveState();
      console.log(`idle-released opencode serve dir=${dir} pid=${entry.pid} idleMs=${now - (d.idleSince ?? now)}`);
    }
  }
}

function startReaper() {
  const t = setInterval(() => void reapServes(), REAP_INTERVAL_MS);
  t.unref();
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port, "127.0.0.1");
  });
}

async function findFreePort() {
  for (let port = RANGE_START; port <= RANGE_END; port++) {
    if (await isPortFree(port)) return port;
  }
  return null;
}

function startDir(raw) {
  if (typeof raw !== "string" || !path.isAbsolute(raw)) return null;
  try {
    if (!fs.statSync(raw).isDirectory()) return null;
    return fs.realpathSync(raw);
  } catch {
    return null;
  }
}

// Stop is forgiving: the dir may have been deleted while its serve ran.
function stopDir(raw) {
  if (typeof raw !== "string" || !path.isAbsolute(raw)) return null;
  try {
    return fs.realpathSync(raw);
  } catch {
    return raw;
  }
}

// Children are spawned detached, so each is its own process-group leader:
// kill the group (-pid) so wrapper children holding the port die too.
function killPid(pid, signal) {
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

function killEntry(entry) {
  killPid(entry.pid, "SIGTERM");
  setTimeout(() => {
    if (entry.proc ? entry.proc.exitCode === null : alive(entry.pid)) {
      killPid(entry.pid, "SIGKILL");
    }
  }, KILL_GRACE_MS).unref();
}

async function isLive(entry) {
  if (entry.proc) return entry.proc.exitCode === null;
  return alive(entry.pid) && (await health(entry.port, entry.password, 2000));
}

async function beginStart(dir, cancel = { hit: false }, extraEnv = {}) {
  const existing = serves.get(dir);
  if (existing) {
    if (await isLive(existing)) {
      return {
        status: 200,
        body: { running: true, port: existing.port, password: existing.password },
      };
    }
    serves.delete(dir);
    saveState();
  }

  let binPath;
  try {
    binPath = resolveBin();
  } catch (err) {
    return { status: 502, body: { error: `failed to launch "opencode serve": ${err.message}` } };
  }

  const port = await findFreePort();
  if (!port) return { status: 429, body: { error: `no free port in ${RANGE_START}-${RANGE_END}` } };
  const password = crypto.randomBytes(24).toString("hex");

  const serveBaseEnv = { ...process.env };
  delete serveBaseEnv.PORT;
  const proc = spawn(binPath, ["serve", "--port", String(port), "--hostname", SERVE_HOST], {
    cwd: dir,
    env: { ...serveBaseEnv, ...extraEnv, OPENCODE_SERVER_PASSWORD: password },
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let spawnError = null;
  let outputTail = "";
  const absorb = (chunk) => {
    outputTail = (outputTail + String(chunk)).slice(-500);
  };
  proc.stdout?.on("data", absorb);
  proc.stderr?.on("data", absorb);
  proc.on("error", (err) => {
    spawnError = err.message;
  });
  proc.on("exit", () => {
    if (serves.get(dir)?.proc === proc) {
      serves.delete(dir);
      saveState();
    }
  });

  const deadline = Date.now() + READY_TIMEOUT_MS;
  let ready = false;
  for (;;) {
    if (proc.exitCode !== null || spawnError || cancel.hit) break;
    if (await health(port, password, 800)) {
      ready = true;
      break;
    }
    if (Date.now() > deadline) break;
    await new Promise((r) => setTimeout(r, 500));
  }

  // A /stop that raced this in-flight start must win: the entry is not in
  // `serves` yet, so without this the serve would start up *after* the UI
  // already reported "stopped" (check + set are atomic — no await between).
  if (cancel.hit) {
    killPid(proc.pid, "SIGKILL");
    console.log(`start of ${dir} cancelled by stop`);
    return { status: 409, body: { error: "start cancelled by stop" } };
  }

  if (!ready) {
    if (proc.pid) killPid(proc.pid, "SIGKILL");
    const detail = spawnError
      ? `failed to launch "opencode serve": ${spawnError}`
      : outputTail
        ? `no healthy response in time; last output: ${outputTail.trim()}`
        : "opencode serve did not become ready in time";
    console.error(`start failed for ${dir}: ${detail}`);
    return { status: 502, body: { error: detail } };
  }

  serves.set(dir, { pid: proc.pid, port, password, proc, idleSince: Date.now() });
  saveState();
  console.log(`started opencode serve dir=${dir} port=${port} pid=${proc.pid}`);
  return { status: 200, body: { running: true, port, password } };
}

function authorized(req) {
  const m = /^Bearer (.+)$/.exec(String(req.headers.authorization || ""));
  if (!m) return false;
  const a = Buffer.from(m[1]);
  const b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 65536) return null;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  }
}

const server = http.createServer(async (req, res) => {
  const send = (code, obj) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  if (!authorized(req)) return send(401, { error: "unauthorized" });
  const url = new URL(req.url, "http://hostd");
  try {
    if (req.method === "POST" && url.pathname === "/start") {
      const body = await readJson(req);
      const dir = startDir(body?.dir);
      if (!dir) {
        const raw = body?.dir;
        return send(400, {
          error:
            typeof raw === "string" && path.isAbsolute(raw)
              ? `directory is not an existing folder on the host: ${raw}`
              : "dir must be an existing absolute directory",
        });
      }
      let job = pending.get(dir);
      if (!job || job.cancel.hit) {
        const cancel = { hit: false };
        const promise = beginStart(dir, cancel, pickedEnv(body?.env));
        job = { promise, cancel };
        pending.set(dir, job);
        void promise.finally(() => {
          if (pending.get(dir) === job) pending.delete(dir);
        });
      }
      const r = await job.promise;
      return send(r.status, r.body);
    }
    if (req.method === "POST" && url.pathname === "/stop") {
      const body = await readJson(req);
      const dir = stopDir(body?.dir);
      if (!dir) return send(400, { error: "dir must be an absolute path" });
      const inflight = pending.get(dir);
      if (inflight) inflight.cancel.hit = true;
      const entry = serves.get(dir);
      if (entry) {
        serves.delete(dir);
        killEntry(entry);
        saveState();
        console.log(`stopped opencode serve dir=${dir} pid=${entry.pid}`);
      }
      return send(200, { running: false });
    }
    if (req.method === "GET" && url.pathname === "/status") {
      const dir = startDir(url.searchParams.get("dir"));
      if (!dir) return send(400, { error: "dir must be an existing absolute directory" });
      const entry = serves.get(dir);
      if (!entry) return send(200, { running: false, port: null });
      if (!(await isLive(entry))) {
        serves.delete(dir);
        saveState();
        return send(200, { running: false, port: null });
      }
      return send(200, { running: true, port: entry.port, password: entry.password });
    }
    if (req.method === "POST" && url.pathname === "/exec") {
      const body = await readJson(req);
      if (!body || !HARNESS_BINS[body.bin]) {
        return send(400, { error: `bin must be one of: ${Object.keys(HARNESS_BINS).join(", ")}` });
      }
      const dir = startDir(body.dir);
      if (!dir) return send(400, { error: "dir must be an existing absolute directory" });
      if (!Array.isArray(body.args) || body.args.some((a) => typeof a !== "string")) {
        return send(400, { error: "args must be an array of strings" });
      }
      return streamExec(req, res, body.bin, body.args, dir, pickedEnv(body.env), body.interactive === true);
    }
    const execInput = /^\/exec\/([a-z0-9]+)\/input$/.exec(url.pathname);
    if (req.method === "POST" && execInput) {
      const proc = execs.get(execInput[1]);
      if (!proc || proc.exitCode !== null) return send(404, { error: "no such exec" });
      const body = await readJson(req);
      if (typeof body?.data !== "string" && !body?.close) {
        return send(400, { error: "data must be a string or close must be true" });
      }
      try {
        if (body.close) proc.stdin.end();
        else proc.stdin.write(body.data);
      } catch {
        /* child closed */
      }
      return send(200, { ok: true });
    }
    return send(404, { error: "not found" });
  } catch (err) {
    return send(500, { error: err instanceof Error ? err.message : String(err) });
  }
});

async function runSelfcheck(port) {
  const base = `http://127.0.0.1:${port}`;
  const auth = { authorization: `Bearer ${TOKEN}` };
  const post = (p, body, headers = {}) =>
    fetch(base + p, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
  try {
    assert.equal((await post("/start", { dir: "/tmp" })).status, 401, "no token must 401");
    assert.equal((await post("/start", { dir: "/tmp" }, { authorization: "Bearer nope" })).status, 401, "bad token must 401");
    assert.equal((await post("/start", { dir: "relative/path" }, auth)).status, 400, "relative dir must 400");
    assert.equal((await post("/start", {}, auth)).status, 400, "missing dir must 400");
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hostd-self-"));
    const st = await (await fetch(`${base}/status?dir=${encodeURIComponent(tmp)}`, { headers: auth })).json();
    assert.deepEqual(st, { running: false, port: null }, "idle status");
    assert.equal((await post("/stop", { dir: tmp }, auth)).status, 200, "stop idempotent");
    assert.equal((await post("/exec", { bin: "sh", args: [], dir: "/tmp" }, auth)).status, 400, "unknown bin must 400");
    assert.equal((await post("/exec", { bin: "claude", args: "x", dir: "/tmp" }, auth)).status, 400, "args must be an array");
    assert.equal((await post("/exec", { bin: "claude", args: [], dir: "rel" }, auth)).status, 400, "exec relative dir must 400");
    assert.equal((await post("/exec/deadbeef/input", { data: "x" }, auth)).status, 404, "input for unknown exec must 404");
    assert.equal((await fetch(`${base}/nope`, { headers: auth })).status, 404, "unknown route 404");
    assert.deepEqual(pickedEnv({ PORT: "3101", PATH: "/evil", LD_PRELOAD: "x", INFINITE_TASK_ID: "t1" }), {
      PORT: "3101",
      INFINITE_TASK_ID: "t1",
    }, "env allowlist keeps only task keys");
    assert.deepEqual(pickedEnv(null), {}, "missing env is empty");
    assert.deepEqual(
      [wantsStdin("claude"), wantsStdin("claude-agent-acp"), wantsStdin("codex", true)],
      [false, true, true],
      "only ACP or explicitly interactive runs get a writable stdin",
    );
    fs.rmSync(tmp, { recursive: true, force: true });
    assert.equal(idleDecision(null, 1_000, null, 500).action, "skip", "unknown status never releases");
    assert.equal(idleDecision(null, 1_000, true, 500).action, "busy", "busy resets the idle clock");
    assert.equal(idleDecision(null, 1_000, false, 500).action, "idle", "first idle tick starts the clock");
    assert.equal(idleDecision(0, 100, false, 500).action, "idle", "idle before the timeout is kept");
    assert.equal(idleDecision(0, 1_000, false, 500).action, "release", "idle past the timeout releases");
    console.log("SELFCHECK_OK");
    return true;
  } catch (err) {
    console.error(`SELFCHECK_FAILED: ${err instanceof Error ? err.message : err}`);
    return false;
  }
}

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) process.exit(0);
  shuttingDown = true;
  for (const [, entry] of serves) killEntry(entry);
  serves.clear();
  saveState();
  server.close();
  setTimeout(() => process.exit(0), KILL_GRACE_MS + 200).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

await loadState();
server.listen(SELF ? 0 : PORT, SELF ? "127.0.0.1" : BIND_HOST, () => {
  if (SELF) {
    void runSelfcheck(server.address().port).then((ok) => process.exit(ok ? 0 : 1));
  } else {
    startReaper();
    console.log(`infinite-opencode-hostd listening on http://${BIND_HOST}:${PORT}`);
  }
});
