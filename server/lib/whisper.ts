import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer, Socket } from "node:net";
import os from "node:os";
import path from "node:path";
import { cleanTranscript } from "./voice-audio.js";
import { CODING_PROMPT, applyCodingVocabulary } from "./voice-vocab.js";
import { logger } from "./logger.js";

const DEFAULT_MODEL = "ggml-small-id-q8_0.bin";
const ENGLISH_MODEL = "ggml-base.en-q5_1.bin";
const AUDIO_CTX = 512;
const STARTUP_TIMEOUT_MS = 15_000;
const REQUEST_TIMEOUT_MS = 45_000;
const STDERR_TAIL_CHARS = 2000;

interface WhisperEngine {
  child: ChildProcess;
  port: number;
  busy: number;
  lastUsedAt: number;
  exited: boolean;
  stderrTail: string;
  key: string;
  idleTimer: NodeJS.Timeout | null;
}

const engines = new Map<string, WhisperEngine>();
const starting = new Map<string, Promise<WhisperEngine>>();

function candidate(explicit: string | undefined, paths: string[]): string | null {
  if (explicit) return explicit;
  for (const candidatePath of paths) {
    if (existsSync(candidatePath)) return candidatePath;
  }
  return null;
}

function resolvePaths(language = defaultLanguage()) {
  const cwd = process.cwd();
  const binary = candidate(process.env.WHISPER_SERVER_BIN, [
    path.join(cwd, ".whisper-build", "bin", "whisper-server"),
    path.join(cwd, "vendor", "whisper.cpp", "build", "bin", "whisper-server"),
    "/app/whisper/whisper-server",
  ]);
  const modelCandidates =
    language === "en"
      ? [
          process.env.WHISPER_EN_MODEL_PATH,
          path.join(cwd, "server", "models", ENGLISH_MODEL),
          path.join("/app", "whisper", "models", ENGLISH_MODEL),
          process.env.WHISPER_MODEL_PATH,
          path.join(cwd, "server", "models", DEFAULT_MODEL),
          path.join("/app", "whisper", "models", DEFAULT_MODEL),
        ]
      : [
          process.env.WHISPER_MODEL_PATH,
          path.join(cwd, "server", "models", DEFAULT_MODEL),
          path.join("/app", "whisper", "models", DEFAULT_MODEL),
        ];
  const model = modelCandidates.find(
    (item): item is string => typeof item === "string" && existsSync(item),
  );
  if (!binary || !existsSync(binary)) {
    throw new Error(
      "Whisper engine belum tersedia. Jalankan `npm run setup:whisper` atau build image Docker.",
    );
  }
  if (!model || !existsSync(model)) {
    throw new Error(
      "Model Whisper belum tersedia. Jalankan `npm run setup:whisper` atau build image Docker.",
    );
  }
  return { binary, model };
}

function threads(): number {
  const configured = Number(process.env.WHISPER_THREADS);
  if (Number.isFinite(configured) && configured > 0) return Math.floor(configured);
  return Math.min(8, Math.max(2, Math.floor(os.availableParallelism() / 2)));
}

function idleTimeoutMs(): number {
  const raw = process.env.WHISPER_IDLE_TIMEOUT_MS;
  if (raw === undefined) return 10 * 60_000;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 10 * 60_000;
}

function defaultLanguage(): string {
  const language = process.env.WHISPER_LANGUAGE || "id";
  return /^(auto|[a-z]{2,3})$/.test(language) ? language : "id";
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
        reject(new Error("Could not allocate a local port for Whisper."));
        return;
      }
      const { port } = address;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

function waitForPort(port: number, child: ChildProcess, timeoutMs: number): Promise<void> {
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
      () => finish(new Error("Whisper server did not start in time.")),
      timeoutMs,
    );
    const onExit = (code: number | null, signal: NodeJS.Signals | null) =>
      finish(new Error(`Whisper server exited during startup (${signal ?? code ?? "unknown"}).`));
    child.once("exit", onExit);

    const attempt = () => {
      if (settled) return;
      const socket = createConnectionOnce(port)
        .then(() => finish())
        .catch(() => {
          if (Date.now() >= deadline) {
            finish(new Error("Whisper server did not start in time."));
          } else {
            setTimeout(attempt, 100);
          }
        });
      void socket;
    };
    attempt();
  });
}

function createConnectionOnce(port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = new Socket();
    socket.once("connect", () => {
      socket.destroy();
      resolve();
    });
    socket.once("error", (error: Error) => {
      socket.destroy();
      reject(error);
    });
    socket.connect(port, "127.0.0.1");
  });
}

function clearIdleTimer(target: WhisperEngine | null) {
  if (!target?.idleTimer) return;
  clearTimeout(target.idleTimer);
  target.idleTimer = null;
}

function scheduleIdleUnload(target: WhisperEngine) {
  clearIdleTimer(target);
  const timeout = idleTimeoutMs();
  if (timeout <= 0 || engines.get(target.key) !== target || target.busy > 0) return;
  target.idleTimer = setTimeout(() => {
    target.idleTimer = null;
    if (engines.get(target.key) === target && target.busy === 0) {
      logger.info("[Whisper] Unloading idle engine");
      stopEngine(target);
    }
  }, timeout);
  target.idleTimer.unref?.();
}

function stopEngine(target: WhisperEngine | null) {
  if (!target) return;
  clearIdleTimer(target);
  if (engines.get(target.key) === target) engines.delete(target.key);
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

async function startEngine(language: string): Promise<WhisperEngine> {
  const { binary, model } = resolvePaths(language);
  const port = await freePort();
  const args = [
    "-m",
    model,
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "-t",
    String(threads()),
    "-l",
    language,
    "-nt",
    "-sns",
    "-bs",
    "2",
    "-ml",
    "-1",
  ];
  logger.info("[Whisper] Starting local engine", {
    port,
    model: path.basename(model),
    threads: threads(),
    language,
    beam: 2,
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
  const target: WhisperEngine = {
    child,
    port,
    busy: 0,
    lastUsedAt: Date.now(),
    exited: false,
    stderrTail: "",
    key: model,
    idleTimer: null,
  };
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (chunk: string) => {
    target.stderrTail = (target.stderrTail + chunk).slice(-STDERR_TAIL_CHARS);
  });
  child.stdout?.resume();
  child.on("error", (error) => {
    target.exited = true;
    logger.error("[Whisper] Engine process error", { error: error.message });
    if (engines.get(target.key) === target) engines.delete(target.key);
  });
  child.on("exit", (code, signal) => {
    target.exited = true;
    if (engines.get(target.key) === target) engines.delete(target.key);
    if (target.busy > 0) {
      logger.error("[Whisper] Engine exited during request", {
        code,
        signal,
        stderr: target.stderrTail.trim(),
      });
    }
  });

  try {
    await waitForPort(port, child, STARTUP_TIMEOUT_MS);
  } catch (error) {
    stopEngine(target);
    const tail = target.stderrTail.trim();
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}${tail ? ` ${tail}` : ""}`,
    );
  }
  engines.set(target.key, target);
  scheduleIdleUnload(target);
  return target;
}

export async function ensureWhisperServer(
  language = defaultLanguage(),
): Promise<WhisperEngine> {
  const { model } = resolvePaths(language);
  const existing = engines.get(model);
  if (existing && !existing.exited) return existing;
  let pending = starting.get(model);
  if (!pending) {
    pending = startEngine(language).finally(() => {
      starting.delete(model);
    });
    starting.set(model, pending);
  }
  return pending;
}

export interface TranscribeOptions {
  language?: string;
  prompt?: string;
  beamSize?: number;
}

export async function transcribeWav(
  wav: Buffer,
  options: TranscribeOptions = {},
): Promise<string> {
  const language = options.language || defaultLanguage();
  const target = await ensureWhisperServer(language);
  if (!target) throw new Error("Whisper engine is not running.");
  clearIdleTimer(target);
  target.busy += 1;
  target.lastUsedAt = Date.now();
  try {
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "audio.wav");
    form.set("response_format", "json");
    form.set("language", language);
    form.set("no_timestamps", "true");
    form.set("suppress_non_speech", "true");
    form.set("temperature", "0");
    form.set("audio_ctx", String(AUDIO_CTX));
    if (options.beamSize) form.set("beam_size", String(options.beamSize));
    const context = options.prompt?.trim();
    form.set("prompt", context ? `${CODING_PROMPT} ${context}` : CODING_PROMPT);

    const response = await fetch(`http://127.0.0.1:${target.port}/inference`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const payload = (await response.json().catch(() => null)) as
      | { text?: string; error?: string }
      | null;
    if (!response.ok) {
      throw new Error(payload?.error || `Whisper request failed (${response.status})`);
    }
    return applyCodingVocabulary(cleanTranscript(payload?.text || ""));
  } catch (error) {
    if (target.exited) {
      throw new Error("Whisper engine berhenti saat memproses audio. Coba lagi.");
    }
    if (error instanceof Error && error.name === "TimeoutError") {
      stopEngine(target);
      throw new Error("Whisper terlalu lama memproses audio.");
    }
    throw error;
  } finally {
    target.busy -= 1;
    target.lastUsedAt = Date.now();
    scheduleIdleUnload(target);
  }
}

export function whisperStatus(): {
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

export function currentWhisperModel(language = defaultLanguage()): string {
  try {
    const { model } = resolvePaths(language);
    return path.basename(model).replace(/^ggml-/, "").replace(/\.bin$/, "");
  } catch {
    return (language === "en" ? ENGLISH_MODEL : DEFAULT_MODEL)
      .replace(/^ggml-/, "")
      .replace(/\.bin$/, "");
  }
}

export function shutdownWhisperServer() {
  for (const target of [...engines.values()]) stopEngine(target);
  engines.clear();
  starting.clear();
}
