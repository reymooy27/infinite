import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { logger } from "./logger.js";

const DEFAULT_MODEL = "shelp-s135.gguf";
const STARTUP_TIMEOUT_MS = 30_000;
const REQUEST_TIMEOUT_MS = 20_000;
const STDERR_TAIL_CHARS = 2000;
const SHELP_SYSTEM_PROMPT =
  "You are shelp. Turn the request into one shell command for the given OS and shell. Answer with three lines: command, safety (safe, confirm or blocked), explanation. If it is not a shell task, leave command empty and set safety to blocked.";

const SHELL_COMMANDS = new Set([
  "git", "docker", "docker-compose", "npm", "npx", "pnpm", "yarn", "bun",
  "node", "deno", "python", "python3", "pip", "pip3", "uv", "go", "cargo",
  "make", "cmake", "gcc", "g++", "clang", "ls", "cd", "pwd", "mv", "cp",
  "rm", "rmdir", "mkdir", "touch", "cat", "less", "echo", "printf", "grep",
  "find", "sed", "awk", "cut", "sort", "uniq", "wc", "head", "tail", "chmod",
  "chown", "ln", "tar", "zip", "unzip", "gzip", "curl", "wget", "ssh", "scp",
  "rsync", "sftp", "systemctl", "service", "journalctl", "ps", "top", "htop",
  "kill", "pkill", "killall", "df", "du", "free", "uname", "whoami", "id",
  "env", "export", "source", "alias", "history", "clear", "which", "tree",
  "tmux", "screen", "vim", "vi", "nano", "code", "gh", "kubectl", "helm",
  "terraform", "ansible", "apt", "apt-get", "yum", "dnf", "pacman", "brew",
  "snap", "sudo", "bash", "sh", "zsh",
]);

const SPOKEN_SYMBOLS: Record<string, string> = {
  dot: ".",
  period: ".",
  point: ".",
  slash: "/",
  backslash: "\\",
  dash: "-",
  hyphen: "-",
  underscore: "_",
  pipe: "|",
  tilde: "~",
  star: "*",
  asterisk: "*",
  colon: ":",
  semicolon: ";",
  comma: ",",
  minus: "-",
};

const GIT_SUBCOMMAND_FIXES: Record<string, string> = {
  comet: "commit",
  comit: "commit",
  komit: "commit",
  commmit: "commit",
  stats: "status",
  stat: "status",
  staus: "status",
  pus: "push",
  poosh: "push",
  ad: "add",
  dif: "diff",
  branc: "branch",
  checout: "checkout",
  chekout: "checkout",
};

function fixFirstTwoTokens(tokens: string[]): string[] {
  if (tokens.length >= 2 && tokens[0].toLowerCase() === "git") {
    const fix = GIT_SUBCOMMAND_FIXES[tokens[1].toLowerCase()];
    if (fix) tokens[1] = fix;
  }
  if (
    tokens.length >= 2 &&
    ["get", "gitt", "gti"].includes(tokens[0].toLowerCase()) &&
    GIT_SUBCOMMAND_FIXES[tokens[1].toLowerCase()]
  ) {
    tokens[0] = "git";
    tokens[1] = GIT_SUBCOMMAND_FIXES[tokens[1].toLowerCase()];
  }
  if (tokens.length >= 2 && ["doker", "dokcer"].includes(tokens[0].toLowerCase())) {
    tokens[0] = "docker";
  }
  if (tokens.length >= 2 && tokens[0].toLowerCase() === "docker") {
    const sub = tokens[1].toLowerCase();
    if (["compos", "kompos", "composse"].includes(sub)) tokens[1] = "compose";
  }
  if (tokens[0] && SHELL_COMMANDS.has(tokens[0].toLowerCase())) {
    tokens[0] = tokens[0].toLowerCase();
  }
  if (
    tokens.length >= 2 &&
    ["git", "docker", "docker-compose"].includes(tokens[0])
  ) {
    tokens[1] = tokens[1].toLowerCase();
  }
  return tokens;
}

export function normalizeSpokenShellCommand(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  let tokens = raw.split(/\s+/);
  while (
    tokens.length > 1 &&
    ["please", "run", "execute", "tolong", "jalankan"].includes(tokens[0].toLowerCase())
  ) {
    tokens = tokens.slice(1);
  }
  if (!SHELL_COMMANDS.has(tokens[0].toLowerCase())) return null;
  tokens = tokens.map((token) => SPOKEN_SYMBOLS[token.toLowerCase()] ?? token);
  tokens = fixFirstTwoTokens(tokens);
  let command = tokens.join(" ");
  command = command.replace(/([A-Za-z0-9_-])\s+\.\s+([A-Za-z0-9_-])/g, "$1.$2");
  command = command.replace(/([A-Za-z0-9_-])\s+\/\s+([A-Za-z0-9_-])/g, "$1/$2");
  return command;
}

export function fixCommandTypos(command: string): string {
  const tokens = command.trim().split(/\s+/);
  return fixFirstTwoTokens(tokens).join(" ");
}

const RISK_MARKERS: Array<[RegExp, string]> = [
  [/(^|[\s;&|(])sudo\s/, "uses sudo"],
  [/(?<!git)(^|[\s;&|(])rm\s/, "deletes files"],
  [/git\s+rm\s+(?!--cached)/, "deletes files"],
  [/(^|[\s;&|(])(kill|pkill|killall)\s/, "stops processes"],
  [/xargs\s+kill/, "stops processes"],
  [/fuser\s+-k/, "stops processes"],
  [/\s-delete(\s|$)/, "deletes files"],
  [/docker\s+(stop|kill|rm|rmi|restart)\b/, "stops or removes containers"],
  [/docker\s+\w*\s*prune/, "deletes docker data"],
  [/compose\s+(stop|restart)\b/, "stops services"],
  [/compose\s+down\s+(-v|--volumes)/, "deletes volumes"],
  [/git\s+reset\s+--hard/, "discards work"],
  [/git\s+clean\s+-\w*f/, "deletes files"],
  [/git\s+push\s+.*(--force|-f\b|--delete)/, "rewrites or deletes remote"],
  [/git\s+branch\s+-[dD]\b/, "deletes a branch"],
  [/git\s+restore\s+(?!--staged)/, "discards edits"],
  [/(^|\s)sed\s+-i/, "edits files in place"],
  [/(shutdown|reboot)\b/, "restarts or powers off"],
  [/(^|\s)(mkfs\S*|dd)\s/, "writes raw disks"],
  [/\s--write\b|\s--fix\b/, "rewrites files"],
  [/(^|\s)(apt|apt-get)\s+(remove|purge|autoremove)/, "removes software"],
  [/(brew|npm|pnpm|pip)\s.*\b(uninstall|remove)\b/, "removes software"],
  [/git\s+checkout\b[^;&|]*\s(--|\.)(\s|$)/, "discards edits"],
  [/brew\s+upgrade\b/, "upgrades software"],
];

export interface ShellAnswer {
  command: string;
  safety: string;
  explanation: string;
}

interface CommandEngine {
  child: ChildProcess;
  port: number;
  busy: number;
  exited: boolean;
  stderrTail: string;
}

let engine: CommandEngine | null = null;
let starting: Promise<CommandEngine> | null = null;
let idleTimer: NodeJS.Timeout | null = null;

function candidate(explicit: string | undefined, paths: string[]): string | null {
  if (explicit) return explicit;
  for (const candidatePath of paths) {
    if (existsSync(candidatePath)) return candidatePath;
  }
  return null;
}

function resolvePaths() {
  const cwd = process.cwd();
  const binary = candidate(process.env.COMMAND_MODEL_BIN, [
    path.join(cwd, ".command-build", "bin", "llama-server"),
    "/app/command-model/llama-server",
  ]);
  const model = candidate(process.env.COMMAND_MODEL_PATH, [
    path.join(cwd, "server", "models", DEFAULT_MODEL),
    path.join("/app", "whisper", "models", DEFAULT_MODEL),
  ]);
  if (!binary || !existsSync(binary)) {
    throw new Error(
      "Local command model belum tersedia. Jalankan `npm run setup:command` atau build image Docker.",
    );
  }
  if (!model || !existsSync(model)) {
    throw new Error(
      "Model command lokal belum tersedia. Jalankan `npm run setup:command` atau build image Docker.",
    );
  }
  return { binary, model };
}

function threads(): number {
  const configured = Number(process.env.COMMAND_MODEL_THREADS);
  if (Number.isFinite(configured) && configured > 0) return Math.floor(configured);
  return Math.min(4, Math.max(2, Math.floor(os.availableParallelism() / 2)));
}

function idleTimeoutMs(): number {
  const raw = process.env.COMMAND_MODEL_IDLE_TIMEOUT_MS;
  if (raw === undefined) return 10 * 60_000;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 10 * 60_000;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not allocate a local port for the command model."));
        return;
      }
      const { port } = address;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

function waitForHealth(port: number, child: ChildProcess, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.off("exit", onExit);
      if (error) reject(error);
      else resolve();
    };
    const timer = setTimeout(
      () => finish(new Error("Command model did not start in time.")),
      timeoutMs,
    );
    const onExit = (code: number | null, signal: NodeJS.Signals | null) =>
      finish(new Error(`Command model exited during startup (${signal ?? code ?? "unknown"}).`));
    child.once("exit", onExit);

    const attempt = () => {
      if (settled) return;
      void fetch(`http://127.0.0.1:${port}/health`, {
        signal: AbortSignal.timeout(1000),
      })
        .then((response) => {
          if (response.ok) finish();
          else throw new Error("not ready");
        })
        .catch(() => {
          if (Date.now() >= deadline) {
            finish(new Error("Command model did not start in time."));
          } else {
            setTimeout(attempt, 100);
          }
        });
    };
    attempt();
  });
}

function clearIdleTimer() {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

function scheduleIdleUnload(target: CommandEngine) {
  clearIdleTimer();
  const timeout = idleTimeoutMs();
  if (timeout <= 0 || engine !== target || target.busy > 0) return;
  idleTimer = setTimeout(() => {
    if (engine === target && target.busy === 0) {
      logger.info("[CommandModel] Unloading idle engine");
      stopEngine(target);
    }
  }, timeout);
  idleTimer.unref?.();
}

function stopEngine(target: CommandEngine | null = engine) {
  if (!target) return;
  clearIdleTimer();
  if (engine === target) engine = null;
  if (target.exited) return;
  target.exited = true;
  try {
    target.child.kill("SIGTERM");
  } catch {
    return;
  }
  const killTimer = setTimeout(() => {
    try {
      target.child.kill("SIGKILL");
    } catch {
      return;
    }
  }, 2_000);
  killTimer.unref?.();
}

async function startEngine(): Promise<CommandEngine> {
  const { binary, model } = resolvePaths();
  const port = await freePort();
  const args = [
    "-m",
    model,
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "-c",
    "512",
    "-t",
    String(threads()),
    "-np",
    "1",
    "--no-webui",
  ];
  logger.info("[CommandModel] Starting local engine", {
    port,
    model: path.basename(model),
    threads: threads(),
  });
  const child = spawn(binary, args, {
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      LD_LIBRARY_PATH: [path.dirname(binary), process.env.LD_LIBRARY_PATH]
        .filter(Boolean)
        .join(path.delimiter),
    },
  });
  const target: CommandEngine = {
    child,
    port,
    busy: 0,
    exited: false,
    stderrTail: "",
  };
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (chunk: string) => {
    target.stderrTail = (target.stderrTail + chunk).slice(-STDERR_TAIL_CHARS);
  });
  child.stdout?.resume();
  child.on("error", (error) => {
    target.exited = true;
    logger.error("[CommandModel] Engine process error", { error: error.message });
    if (engine === target) engine = null;
  });
  child.on("exit", (code, signal) => {
    target.exited = true;
    if (engine === target) engine = null;
    if (target.busy > 0) {
      logger.error("[CommandModel] Engine exited during request", {
        code,
        signal,
        stderr: target.stderrTail.trim(),
      });
    }
  });

  try {
    await waitForHealth(port, child, STARTUP_TIMEOUT_MS);
  } catch (error) {
    stopEngine(target);
    const tail = target.stderrTail.trim();
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}${tail ? ` ${tail}` : ""}`,
    );
  }
  engine = target;
  scheduleIdleUnload(target);
  return target;
}

async function ensureCommandModel(): Promise<void> {
  if (engine && !engine.exited) return;
  if (!starting) {
    starting = startEngine().finally(() => {
      starting = null;
    });
  }
  await starting;
}

export function buildShelpPrompt(request: string): string {
  return `<|im_start|>system\n${SHELP_SYSTEM_PROMPT}<|im_end|>\n<|im_start|>user\nos: debian\nshell: bash\nrequest: ${request.trim()}<|im_end|>\n<|im_start|>assistant\n`;
}

export function parseShelpAnswer(text: string): ShellAnswer {
  const answer: ShellAnswer = { command: "", safety: "", explanation: "" };
  for (const line of text.trim().split(/\r?\n/)) {
    const index = line.indexOf(":");
    if (index < 0) continue;
    const key = line.slice(0, index).trim().toLowerCase();
    const value = line.slice(index + 1).trim();
    if (!value) continue;
    if (key === "command" && !answer.command) answer.command = value;
    else if (key === "safety" && !answer.safety) answer.safety = value;
    else if ((key === "explanation" || key === "explain") && !answer.explanation) {
      answer.explanation = value;
    }
  }
  if (answer.command.toLowerCase() === "none") answer.command = "";
  return answer;
}

export function riskReason(command: string): string | null {
  for (const [pattern, reason] of RISK_MARKERS) {
    if (pattern.test(command)) return reason;
  }
  return null;
}

export function applyShelpGuard(answer: ShellAnswer): ShellAnswer {
  const label = answer.safety.trim().toLowerCase();
  answer.safety = ["safe", "confirm", "blocked"].includes(label) ? label : "confirm";
  if (!answer.command.trim()) {
    answer.command = "";
    answer.safety = "blocked";
    return answer;
  }
  if (answer.safety === "safe") {
    const why = riskReason(answer.command);
    if (why) {
      answer.safety = "confirm";
      const sep = answer.explanation ? " " : "";
      answer.explanation = `${answer.explanation}${sep}(shelp: ${why} — check before running)`;
    }
  }
  return answer;
}

export async function translateWithLocalCommandModel(
  text: string,
): Promise<ShellAnswer | null> {
  try {
    await ensureCommandModel();
  } catch (error) {
    logger.warn("[CommandModel] Local model unavailable", {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
  const target = engine;
  if (!target) return null;
  clearIdleTimer();
  target.busy += 1;
  try {
    const response = await fetch(`http://127.0.0.1:${target.port}/completion`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: buildShelpPrompt(text),
        n_predict: 128,
        temperature: 0,
        top_k: 1,
        stop: ["<|im_end|>"],
        cache_prompt: false,
        stream: false,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const payload = (await response.json().catch(() => null)) as
      | { content?: string; error?: string | { message?: string } }
      | null;
    if (!response.ok) {
      const message =
        typeof payload?.error === "string"
          ? payload.error
          : payload?.error?.message || `Command model request failed (${response.status})`;
      throw new Error(message);
    }
    const answer = applyShelpGuard(parseShelpAnswer(payload?.content || ""));
    return answer.command ? answer : null;
  } catch (error) {
    logger.warn("[CommandModel] Translation failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  } finally {
    target.busy -= 1;
    scheduleIdleUnload(target);
  }
}

export function commandModelStatus(): {
  available: boolean;
  model: string | null;
  engine: string | null;
  error?: string;
} {
  try {
    const { binary, model } = resolvePaths();
    return { available: true, model: path.basename(model), engine: path.basename(binary) };
  } catch (error) {
    return {
      available: false,
      model: null,
      engine: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function shutdownCommandModel() {
  stopEngine(engine);
  engine = null;
}
