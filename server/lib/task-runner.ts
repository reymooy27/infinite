import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Client, type ClientChannel } from "ssh2";
import { runRemote, quotePowerShellArg } from "./remote.js";
import { withTaskEnv } from "./task-env.js";
import type { SSHConnection } from "./ssh.js";

export type CommandKind = "test" | "lint" | "typecheck" | "build" | "dev";

export interface DetectedCommand {
  id: string;
  kind: CommandKind;
  label: string;
  command: string;
  source: string;
  script?: string;
}

export interface ProjectFs {
  readFile(rel: string): Promise<string | null>;
  exists(rel: string): Promise<boolean>;
}

const KIND_LABELS: Record<CommandKind, string> = {
  test: "Test",
  lint: "Lint",
  typecheck: "Typecheck",
  build: "Build",
  dev: "Dev",
};

const KIND_ORDER: CommandKind[] = ["test", "lint", "typecheck", "build", "dev"];

const SCRIPT_ALIASES: Record<CommandKind, string[]> = {
  test: ["test", "test:unit", "tests", "vitest", "jest"],
  lint: ["lint", "lint:check", "check:lint", "eslint"],
  typecheck: ["typecheck", "type-check", "check:types", "types", "tsc"],
  build: ["build", "compile"],
  dev: ["dev", "start", "serve", "develop"],
};

const MAKE_ALIASES: Record<CommandKind, string[]> = {
  test: ["test", "tests", "check"],
  lint: ["lint"],
  typecheck: ["typecheck", "type-check", "types"],
  build: ["build"],
  dev: ["dev", "run", "serve"],
};

function quotePosixArg(value: string) {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function createLocalFs(directory: string): ProjectFs {
  return {
    async readFile(rel) {
      try {
        return await fs.readFile(path.join(directory, rel), "utf8");
      } catch {
        return null;
      }
    },
    async exists(rel) {
      try {
        await fs.access(path.join(directory, rel));
        return true;
      } catch {
        return false;
      }
    },
  };
}

export function createRemoteFs(connection: SSHConnection, directory: string): ProjectFs {
  const base = directory.replace(/\\/g, "/").replace(/\/+$/, "");
  const remotePath = (rel: string) => `${base}/${rel}`;
  return {
    async readFile(rel) {
      const target = remotePath(rel);
      const { stdout, code } = await runRemote(
        connection,
        {
          posix: `cat -- ${quotePosixArg(target)}`,
          powershell: `Get-Content -Raw -LiteralPath ${quotePowerShellArg(target)}`,
        },
        { timeoutMs: 15000 },
      );
      return code === 0 ? stdout : null;
    },
    async exists(rel) {
      const target = remotePath(rel);
      const { code } = await runRemote(
        connection,
        {
          posix: `test -f ${quotePosixArg(target)}`,
          powershell: `if (Test-Path -LiteralPath ${quotePowerShellArg(target)} -PathType Leaf) { exit 0 } else { exit 1 }`,
        },
        { timeoutMs: 15000 },
      );
      return code === 0;
    },
  };
}

async function detectPackageManager(fsImpl: ProjectFs): Promise<string> {
  if (await fsImpl.exists("pnpm-lock.yaml")) return "pnpm";
  if (await fsImpl.exists("yarn.lock")) return "yarn";
  if (await fsImpl.exists("bun.lockb") || await fsImpl.exists("bun.lock")) return "bun";
  return "npm";
}

async function readFirst(fsImpl: ProjectFs, names: string[]) {
  for (const name of names) {
    const content = await fsImpl.readFile(name);
    if (content != null) return content;
  }
  return null;
}

export async function detectCommands(fsImpl: ProjectFs): Promise<DetectedCommand[]> {
  const commands: DetectedCommand[] = [];
  const seenKinds = new Set<CommandKind>();

  const add = (kind: CommandKind, id: string, command: string, source: string, extra?: Partial<DetectedCommand>) => {
    if (seenKinds.has(kind)) return;
    seenKinds.add(kind);
    commands.push({
      id,
      kind,
      label: KIND_LABELS[kind],
      command,
      source,
      ...extra,
    });
  };

  // package.json scripts take priority; lockfile picks the runner binary.
  const pkgRaw = await fsImpl.readFile("package.json");
  if (pkgRaw) {
    let pkg: { scripts?: Record<string, unknown> } | null = null;
    try {
      pkg = JSON.parse(pkgRaw) as { scripts?: Record<string, unknown> };
    } catch {
      pkg = null;
    }
    const scripts = pkg && pkg.scripts && typeof pkg.scripts === "object" ? pkg.scripts : null;
    if (scripts) {
      const pm = await detectPackageManager(fsImpl);
      const runPrefix = pm === "npm" ? "npm run" : `${pm} run`;
      for (const kind of KIND_ORDER) {
        for (const alias of SCRIPT_ALIASES[kind]) {
          const value = scripts[alias];
          if (typeof value !== "string" || !value.trim()) continue;
          if (kind === "test" && /^echo\s+"Error: no test specified/i.test(value.trim())) continue;
          add(kind, `package:${kind}`, `${runPrefix} ${alias}`, "package.json", { script: alias });
          break;
        }
      }
    }
  }

  // Fallbacks fill in any kind package.json did not define.
  const makefile = await readFirst(fsImpl, ["Makefile", "makefile", "GNUmakefile"]);
  if (makefile) {
    const targets = new Set<string>();
    for (const line of makefile.split(/\r?\n/)) {
      const match = /^([A-Za-z0-9_.-]+)\s*:(?!=)/.exec(line);
      if (match) targets.add(match[1]);
    }
    for (const kind of KIND_ORDER) {
      for (const alias of MAKE_ALIASES[kind]) {
        if (targets.has(alias)) {
          add(kind, `make:${kind}`, `make ${alias}`, "Makefile");
          break;
        }
      }
    }
  }

  const pyproject = (await fsImpl.readFile("pyproject.toml")) ?? "";
  const setupCfg = (await fsImpl.readFile("setup.cfg")) ?? "";
  const hasPytestIni = await fsImpl.exists("pytest.ini");
  const isPython =
    Boolean(pyproject || setupCfg) || hasPytestIni || await fsImpl.exists("requirements.txt");
  if (isPython) {
    const pyText = `${pyproject}\n${setupCfg}`;
    if (hasPytestIni || /\bpytest\b/.test(pyText)) {
      add("test", "python:test", "pytest", "Python");
    }
    if (/\[tool\.ruff/.test(pyText)) {
      add("lint", "python:lint", "ruff check .", "pyproject.toml");
    }
    if (/\[tool\.mypy/.test(pyText)) {
      add("typecheck", "python:typecheck", "mypy .", "pyproject.toml");
    }
  }

  if (await fsImpl.exists("Cargo.toml")) {
    add("test", "cargo:test", "cargo test", "Cargo.toml");
    add("lint", "cargo:lint", "cargo clippy --all-targets", "Cargo.toml");
    add("typecheck", "cargo:typecheck", "cargo check", "Cargo.toml");
    add("build", "cargo:build", "cargo build", "Cargo.toml");
    add("dev", "cargo:dev", "cargo run", "Cargo.toml");
  }

  if (await fsImpl.exists("go.mod")) {
    add("test", "go:test", "go test ./...", "go.mod");
    add("lint", "go:lint", "go vet ./...", "go.mod");
    add("build", "go:build", "go build ./...", "go.mod");
    add("dev", "go:dev", "go run .", "go.mod");
  }

  return commands.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
}

export interface ExecutorOptions {
  command: string;
  directory: string;
  env: Record<string, string>;
  onOutput: (chunk: string) => void;
  signal: AbortSignal;
}

export interface ExecutorResult {
  exitCode: number | null;
  error?: string;
}

export type RunExecutor = (options: ExecutorOptions) => Promise<ExecutorResult>;

const LOCAL_KILL_TIMEOUT_MS = 3000;

export function createLocalExecutor(): RunExecutor {
  return ({ command, directory, env, onOutput, signal }) =>
    new Promise((resolve) => {
      if (signal.aborted) {
        resolve({ exitCode: null, error: "Cancelled" });
        return;
      }
      const child = spawn(command, {
        cwd: directory,
        shell: true,
        env: withTaskEnv(process.env, env),
        stdio: ["ignore", "pipe", "pipe"],
        detached: process.platform !== "win32",
      });
      let settled = false;
      let aborted = false;
      const killChild = (sig: NodeJS.Signals) => {
        try {
          if (process.platform !== "win32" && child.pid) process.kill(-child.pid, sig);
          else child.kill(sig);
        } catch {}
      };
      const onAbort = () => {
        aborted = true;
        killChild("SIGTERM");
        const timer = setTimeout(() => killChild("SIGKILL"), LOCAL_KILL_TIMEOUT_MS);
        timer.unref?.();
      };
      const finish = (result: ExecutorResult) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        resolve(result);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      child.stdout?.on("data", (data: Buffer) => onOutput(data.toString("utf8")));
      child.stderr?.on("data", (data: Buffer) => onOutput(data.toString("utf8")));
      child.on("error", (err) => finish({ exitCode: null, error: err.message }));
      child.on("close", (code, sig) => {
        if (aborted) finish({ exitCode: code, error: "Cancelled" });
        else if (code === null && sig) finish({ exitCode: null, error: `Terminated by ${sig}` });
        else finish({ exitCode: code });
      });
    });
}

function sshConnectConfig(connection: SSHConnection) {
  return {
    host: connection.host,
    port: connection.port || 22,
    username: connection.username,
    readyTimeout: 15000,
    keepaliveInterval: 30000,
    keepaliveCountMax: 10,
    ...(connection.authType === "key" && connection.privateKey
      ? { privateKey: connection.privateKey }
      : { password: connection.password }),
  };
}

export function createRemoteExecutor(connection: SSHConnection): RunExecutor {
  return ({ command, directory, env, onOutput, signal }) =>
    new Promise((resolve) => {
      if (signal.aborted) {
        resolve({ exitCode: null, error: "Cancelled" });
        return;
      }
      const conn = new Client();
      let stream: ClientChannel | null = null;
      let settled = false;
      const finish = (result: ExecutorResult) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        try {
          conn.end();
        } catch {}
        resolve(result);
      };
      const onAbort = () => {
        try {
          stream?.close();
        } catch {}
        finish({ exitCode: null, error: "Cancelled" });
      };
      signal.addEventListener("abort", onAbort, { once: true });
      conn.on("ready", () => {
        const envPrefix = Object.entries(env)
          .map(([key, value]) => `${key}=${quotePosixArg(value)}`)
          .join(" ");
        const script = `cd ${quotePosixArg(directory)} && ${envPrefix ? `env ${envPrefix} ` : ""}${command}`;
        conn.exec(script, (err, channel) => {
          if (err) {
            finish({ exitCode: 1, error: err.message });
            return;
          }
          stream = channel;
          channel.on("data", (data: Buffer) => onOutput(data.toString("utf8")));
          channel.stderr.on("data", (data: Buffer) => onOutput(data.toString("utf8")));
          channel.on("close", (code: number | null) => finish({ exitCode: code }));
          channel.on("error", (errChannel: Error) => finish({ exitCode: 1, error: errChannel.message }));
        });
      });
      conn.on("error", (err) => finish({ exitCode: 1, error: err.message }));
      try {
        conn.connect(sshConnectConfig(connection));
      } catch (err) {
        finish({ exitCode: 1, error: err instanceof Error ? err.message : String(err) });
      }
    });
}

export type RunStatus = "running" | "passed" | "failed" | "cancelled";

export interface RunRecord {
  id: string;
  scopeId: string;
  commandId: string;
  kind: CommandKind;
  label: string;
  command: string;
  status: RunStatus;
  exitCode: number | null;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  output: string;
  truncated: boolean;
  error: string | null;
}

export type RunEvent =
  | { type: "snapshot"; run: RunRecord }
  | { type: "output"; chunk: string; truncated: boolean }
  | { type: "status"; run: RunRecord };

export class RunActiveError extends Error {
  activeRunId: string;

  constructor(activeRunId: string) {
    super("A run is already active for this scope");
    this.name = "RunActiveError";
    this.activeRunId = activeRunId;
  }
}

interface RunManagerOptions {
  maxOutputBytes?: number;
  historyLimit?: number;
}

export class RunManager {
  private runs = new Map<string, RunRecord>();
  private activeByScope = new Map<string, string>();
  private controllers = new Map<string, AbortController>();
  private listeners = new Map<string, Set<(event: RunEvent) => void>>();
  private scopeRuns = new Map<string, string[]>();

  constructor(private options: RunManagerOptions = {}) {}

  private emit(id: string, event: RunEvent) {
    const set = this.listeners.get(id);
    if (!set) return;
    for (const listener of [...set]) {
      try {
        listener(event);
      } catch {}
    }
  }

  get(id: string): RunRecord | null {
    const run = this.runs.get(id);
    return run ? { ...run } : null;
  }

  activeRunForScope(scopeId: string): RunRecord | null {
    const id = this.activeByScope.get(scopeId);
    return id ? this.get(id) : null;
  }

  listForScope(scopeId: string): RunRecord[] {
    const ids = this.scopeRuns.get(scopeId) ?? [];
    return [...ids]
      .reverse()
      .map((id) => this.runs.get(id))
      .filter((run): run is RunRecord => Boolean(run))
      .map((run) => ({ ...run }));
  }

  subscribe(id: string, listener: (event: RunEvent) => void): () => void {
    const run = this.runs.get(id);
    if (!run) return () => {};
    if (run.status !== "running") {
      listener({ type: "snapshot", run: { ...run } });
      return () => {};
    }
    let set = this.listeners.get(id);
    if (!set) {
      set = new Set();
      this.listeners.set(id, set);
    }
    set.add(listener);
    listener({ type: "snapshot", run: { ...run } });
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(id);
    };
  }

  async start(input: {
    scopeId: string;
    command: DetectedCommand;
    directory: string;
    env?: Record<string, string>;
    executor: RunExecutor;
  }): Promise<RunRecord> {
    const activeId = this.activeByScope.get(input.scopeId);
    if (activeId) throw new RunActiveError(activeId);

    const id = randomUUID();
    const startedAt = new Date();
    const record: RunRecord = {
      id,
      scopeId: input.scopeId,
      commandId: input.command.id,
      kind: input.command.kind,
      label: input.command.label,
      command: input.command.command,
      status: "running",
      exitCode: null,
      startedAt: startedAt.toISOString(),
      finishedAt: null,
      durationMs: null,
      output: "",
      truncated: false,
      error: null,
    };
    this.runs.set(id, record);
    this.activeByScope.set(input.scopeId, id);

    const history = this.scopeRuns.get(input.scopeId) ?? [];
    history.push(id);
    const limit = this.options.historyLimit ?? 25;
    while (history.length > limit) {
      const dropped = history.shift();
      if (!dropped) continue;
      const stillActive = [...this.activeByScope.values()].includes(dropped);
      const stillListening = Boolean(this.listeners.get(dropped)?.size);
      if (!stillActive && !stillListening) this.runs.delete(dropped);
    }
    this.scopeRuns.set(input.scopeId, history);

    const controller = new AbortController();
    this.controllers.set(id, controller);
    const maxBytes = this.options.maxOutputBytes ?? 512 * 1024;
    let outputBytes = 0;

    const append = (chunk: string) => {
      if (!chunk || record.truncated) return;
      const remaining = maxBytes - outputBytes;
      if (remaining <= 0) {
        record.truncated = true;
        this.emit(id, { type: "output", chunk: "", truncated: true });
        return;
      }
      const buffer = Buffer.from(chunk, "utf8");
      let piece = chunk;
      if (buffer.length > remaining) {
        piece = buffer.subarray(0, remaining).toString("utf8");
        record.truncated = true;
      }
      outputBytes += Buffer.byteLength(piece, "utf8");
      record.output += piece;
      this.emit(id, { type: "output", chunk: piece, truncated: record.truncated });
    };

    void (async () => {
      let result: ExecutorResult;
      try {
        result = await input.executor({
          command: input.command.command,
          directory: input.directory,
          env: input.env ?? {},
          onOutput: append,
          signal: controller.signal,
        });
      } catch (err) {
        result = { exitCode: null, error: err instanceof Error ? err.message : String(err) };
      }
      const finishedAt = new Date();
      record.finishedAt = finishedAt.toISOString();
      record.durationMs = Math.max(0, finishedAt.getTime() - startedAt.getTime());
      record.exitCode = result.exitCode;
      if (controller.signal.aborted) {
        record.status = "cancelled";
      } else if (result.error && result.exitCode === null) {
        record.status = "failed";
        record.error = result.error;
        append(`\n${result.error}\n`);
      } else {
        record.status = result.exitCode === 0 ? "passed" : "failed";
        if (result.error) record.error = result.error;
      }
      if (record.truncated && !record.output.endsWith("[output truncated]\n")) {
        record.output += "\n[output truncated]\n";
      }
      this.activeByScope.delete(input.scopeId);
      this.controllers.delete(id);
      const snapshot = { ...record };
      this.emit(id, { type: "status", run: snapshot });
      this.listeners.delete(id);
    })();

    return { ...record };
  }

  cancel(id: string): RunRecord | null {
    const record = this.runs.get(id);
    if (!record) return null;
    if (record.status !== "running") return { ...record };
    this.controllers.get(id)?.abort();
    return { ...record };
  }
}

export const runManager = new RunManager();
