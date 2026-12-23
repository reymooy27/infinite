import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer, Socket } from "node:net";
import os from "node:os";
import path from "node:path";
import { cleanTranscript, whisperAudioCtx } from "./voice-audio.js";
import { logger } from "./logger.js";

const DEFAULT_MODEL = "ggml-small-id-q8_0.bin";
const CODING_PROMPT =
  "Transkripsi perintah coding dan istilah teknis: git commit push pull merge rebase branch status remote pull request repository tag release GitHub checkout clone fetch diff docker build run compose container image Dockerfile kubernetes kubectl pod deployment service helm cluster deploy server cloud AWS Azure GCP HTTPS port endpoint API request response JSON YAML HTTP token JWT OAuth CORS frontend backend database SQL query migration schema Redis PostgreSQL MySQL MongoDB cache queue Kafka microservice compile debug log error exception lint coverage test unit refactor code review issue bug feature version dependency package library framework module import export function method class variable string integer boolean array loop async await memory architecture config environment variable CLI terminal shell bash script pipeline CI CD GitHub Actions Terraform Ansible React Next.js Node.js npm TypeScript JavaScript Python Java Kotlin Gradle Android Swift Flutter Go Rust PHP HTML CSS Tailwind Jest Playwright Claude ChatGPT OpenAI LLM prompt embedding AI model fine-tune RAG agent MCP";
const DEFAULT_VAD_MODEL = "ggml-silero-v6.2.0.bin";
const STARTUP_TIMEOUT_MS = 15_000;
const REQUEST_TIMEOUT_MS = 45_000;
const STDERR_TAIL_CHARS = 2000;

interface WhisperEngine {
  child: ChildProcess;
  port: number;
  modelPath: string;
  busy: number;
  lastUsedAt: number;
  exited: boolean;
  stderrTail: string;
}

let engine: WhisperEngine | null = null;
let starting: Promise<WhisperEngine> | null = null;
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
  const binary = candidate(process.env.WHISPER_SERVER_BIN, [
    path.join(cwd, ".whisper-build", "bin", "whisper-server"),
    path.join(cwd, "vendor", "whisper.cpp", "build", "bin", "whisper-server"),
    "/app/whisper/whisper-server",
  ]);
  const model = candidate(process.env.WHISPER_MODEL_PATH, [
    path.join(cwd, "server", "models", DEFAULT_MODEL),
    path.join("/app", "whisper", "models", DEFAULT_MODEL),
  ]);
  const vad = candidate(process.env.WHISPER_VAD_MODEL_PATH, [
    path.join(cwd, "server", "models", DEFAULT_VAD_MODEL),
    path.join("/app", "whisper", "models", DEFAULT_VAD_MODEL),
  ]);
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
  if (!vad || !existsSync(vad)) {
    throw new Error(
      "Model VAD Whisper belum tersedia. Jalankan `npm run setup:whisper` atau build image Docker.",
    );
  }
  return { binary, model, vad };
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

function clearIdleTimer() {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

function scheduleIdleUnload(target: WhisperEngine) {
  clearIdleTimer();
  const timeout = idleTimeoutMs();
  if (timeout <= 0 || engine !== target || target.busy > 0) return;
  idleTimer = setTimeout(() => {
    if (engine === target && target.busy === 0) {
      logger.info("[Whisper] Unloading idle engine");
      stopEngine(target);
    }
  }, timeout);
  idleTimer.unref?.();
}

function stopEngine(target: WhisperEngine | null = engine) {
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

async function startEngine(): Promise<WhisperEngine> {
  const { binary, model, vad } = resolvePaths();
  const port = await freePort();
  const language = defaultLanguage();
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
    "5",
    "-ml",
    "-1",
    "--vad",
    "-vm",
    vad,
    "--vad-min-silence-duration-ms",
    "500",
    "--vad-speech-pad-ms",
    "200",
  ];
  logger.info("[Whisper] Starting local engine", {
    port,
    model: path.basename(model),
    threads: threads(),
    language,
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
    modelPath: model,
    busy: 0,
    lastUsedAt: Date.now(),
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
    logger.error("[Whisper] Engine process error", { error: error.message });
    if (engine === target) engine = null;
  });
  child.on("exit", (code, signal) => {
    target.exited = true;
    if (engine === target) engine = null;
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
  engine = target;
  scheduleIdleUnload(target);
  return target;
}

export async function ensureWhisperServer(): Promise<void> {
  if (engine && !engine.exited) return;
  if (!starting) {
    starting = startEngine().finally(() => {
      starting = null;
    });
  }
  await starting;
}

export interface TranscribeOptions {
  language?: string;
  prompt?: string;
  signal?: AbortSignal;
  fresh?: boolean;
  beamSize?: number;
}

async function reloadWhisperModel(target: WhisperEngine, signal?: AbortSignal): Promise<void> {
  const form = new FormData();
  form.set("model", target.modelPath);
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const response = await fetch(`http://127.0.0.1:${target.port}/load`, {
    method: "POST",
    body: form,
    signal: combined,
  });
  const text = await response.text().catch(() => "");
  if (!response.ok) {
    throw new Error(text || `Whisper reload failed (${response.status})`);
  }
}

export async function transcribeWav(
  wav: Buffer,
  options: TranscribeOptions = {},
): Promise<string> {
  await ensureWhisperServer();
  const target = engine;
  if (!target) throw new Error("Whisper engine is not running.");
  clearIdleTimer();
  target.busy += 1;
  target.lastUsedAt = Date.now();
  try {
    if (options.fresh) await reloadWhisperModel(target, options.signal);
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "audio.wav");
    form.set("response_format", "json");
    form.set("language", options.language || defaultLanguage());
    form.set("no_timestamps", "true");
    form.set("suppress_non_speech", "true");
    form.set("temperature", "0");
    form.set("audio_ctx", String(whisperAudioCtx(Math.floor((wav.length - 44) / 2))));
    form.set("carry_initial_prompt", "true");
    if (options.beamSize) form.set("beam_size", String(options.beamSize));
    const context = options.prompt?.trim();
    form.set("prompt", context ? `${CODING_PROMPT} ${context}` : CODING_PROMPT);

    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    const response = await fetch(`http://127.0.0.1:${target.port}/inference`, {
      method: "POST",
      body: form,
      signal,
    });
    const payload = (await response.json().catch(() => null)) as
      | { text?: string; error?: string }
      | null;
    if (!response.ok) {
      throw new Error(payload?.error || `Whisper request failed (${response.status})`);
    }
    return cleanTranscript(payload?.text || "");
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (target.exited) {
      throw new Error("Whisper engine berhenti saat memproses audio. Coba lagi.");
    }
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new Error("Whisper terlalu lama memproses audio.");
    }
    throw error;
  } finally {
    target.busy -= 1;
    target.lastUsedAt = Date.now();
    scheduleIdleUnload(target);
  }
}

export function currentWhisperModel(): string {
  try {
    return path.basename(resolvePaths().model).replace(/^ggml-/, "").replace(/\.bin$/, "");
  } catch {
    return DEFAULT_MODEL.replace(/^ggml-/, "").replace(/\.bin$/, "");
  }
}

export function shutdownWhisperServer() {
  stopEngine(engine);
  engine = null;
}
