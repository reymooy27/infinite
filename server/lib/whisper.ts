import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { cleanTranscript } from "./voice-audio.js";
import { CODING_PROMPT, applyCodingVocabulary } from "./voice-vocab.js";
import { logger } from "./logger.js";

// tinyasr-serve keeps the model resident and answers one request per line on stdin:
//   <b64 language> \t <beam> \t <b64 context> \t <b64 audio>   ->   ok \t <b64 text>   |   err \t <b64 message>
const DEFAULT_MODEL = "id-ms.tzf";
const DEFAULT_VAD = "silero_vad.onnx";
const READY_TIMEOUT_MS = 30_000;
const REQUEST_TIMEOUT_MS = 60_000;
const STDERR_TAIL_CHARS = 2000;

interface AsrEngine {
  child: ChildProcess;
  busy: number;
  lastUsedAt: number;
  exited: boolean;
  stderrTail: string;
  pending: { resolve: (text: string) => void; reject: (error: Error) => void } | null;
  stdoutBuffer: string;
  onReady: (() => void) | null;
}

let engine: AsrEngine | null = null;
let starting: Promise<AsrEngine> | null = null;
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
    path.join(cwd, ".tinyasr-build", "tinyasr-serve"),
    "/app/tinyasr/tinyasr-serve",
  ]);
  const model = candidate(process.env.WHISPER_MODEL_PATH, [
    path.join(cwd, "server", "models", DEFAULT_MODEL),
    path.join("/app", "tinyasr", "models", DEFAULT_MODEL),
  ]);
  if (!binary || !existsSync(binary)) {
    throw new Error(
      "Mesin tinyasr belum tersedia. Jalankan `npm run setup:whisper` atau build image Docker.",
    );
  }
  if (!model || !existsSync(model)) {
    throw new Error(
      "Model tinyasr belum tersedia. Jalankan `npm run setup:whisper` atau build image Docker.",
    );
  }
  // The VAD sits beside the model: tinyasr needs both to load.
  const vad = path.join(path.dirname(model), DEFAULT_VAD);
  if (!existsSync(vad)) {
    throw new Error("Berkas VAD tinyasr (silero_vad.onnx) tidak ada di samping model.");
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

function clearIdleTimer() {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

function scheduleIdleUnload(target: AsrEngine) {
  clearIdleTimer();
  const timeout = idleTimeoutMs();
  if (timeout <= 0 || engine !== target || target.busy > 0) return;
  idleTimer = setTimeout(() => {
    if (engine === target && target.busy === 0) {
      logger.info("[TinyASR] Unloading idle engine");
      stopEngine(target);
    }
  }, timeout);
  idleTimer.unref?.();
}

function stopEngine(target: AsrEngine | null = engine) {
  if (!target) return;
  clearIdleTimer();
  if (engine === target) engine = null;
  if (target.exited) return;
  target.exited = true;
  target.pending?.reject(new Error("Mesin tinyasr berhenti saat memproses audio."));
  target.pending = null;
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

function waitForReady(target: AsrEngine, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      target.onReady = null;
      reject(new Error("Mesin tinyasr tidak siap dalam batas waktu."));
    }, timeoutMs);
    target.onReady = () => {
      clearTimeout(timer);
      target.onReady = null;
      resolve();
    };
  });
}

async function startEngine(): Promise<AsrEngine> {
  const { binary, model, vad } = resolvePaths();
  const count = threads();
  logger.info("[TinyASR] Starting local engine", {
    model: path.basename(model),
    threads: count,
  });
  const child = spawn(binary, [model, vad, String(count)], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  const target: AsrEngine = {
    child,
    busy: 0,
    lastUsedAt: Date.now(),
    exited: false,
    stderrTail: "",
    pending: null,
    stdoutBuffer: "",
    onReady: null,
  };
  child.stdout?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => {
    target.stdoutBuffer += chunk;
    for (;;) {
      const newline = target.stdoutBuffer.indexOf("\n");
      if (newline < 0) break;
      const line = target.stdoutBuffer.slice(0, newline);
      target.stdoutBuffer = target.stdoutBuffer.slice(newline + 1);
      if (line === "ready") {
        target.onReady?.();
        continue;
      }
      const pending = target.pending;
      target.pending = null;
      if (!pending) continue;
      const [status, encoded] = line.split("\t");
      const payload = Buffer.from(encoded || "", "base64").toString("utf8");
      if (status === "ok") pending.resolve(payload);
      else pending.reject(new Error(payload || "tinyasr gagal memproses audio."));
    }
  });
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (chunk: string) => {
    target.stderrTail = (target.stderrTail + chunk).slice(-STDERR_TAIL_CHARS);
  });
  child.on("error", (error) => {
    target.exited = true;
    logger.error("[TinyASR] Engine process error", { error: error.message });
    if (engine === target) engine = null;
  });
  child.on("exit", (code, signal) => {
    target.exited = true;
    target.pending?.reject(new Error("Mesin tinyasr berhenti saat memproses audio. Coba lagi."));
    target.pending = null;
    if (engine === target) engine = null;
    if (target.busy > 0) {
      logger.error("[TinyASR] Engine exited during request", {
        code,
        signal,
        stderr: target.stderrTail.trim(),
      });
    }
  });

  try {
    await waitForReady(target, READY_TIMEOUT_MS);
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
  beamSize?: number;
}

export async function transcribePcm(
  samples: Float32Array,
  options: TranscribeOptions = {},
): Promise<string> {
  await ensureWhisperServer();
  const target = engine;
  if (!target) throw new Error("Mesin tinyasr tidak berjalan.");
  clearIdleTimer();
  target.busy += 1;
  target.lastUsedAt = Date.now();
  try {
    const audio = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
    const fields = [
      Buffer.from(options.language || defaultLanguage()).toString("base64"),
      // beam >= 3 drops the first segment of long audio in tinyasr, so cap the default at 2.
      String(options.beamSize || 2),
      Buffer.from(`${CODING_PROMPT} ${options.prompt || ""}`.trim()).toString("base64"),
      audio.toString("base64"),
    ];
    const text = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error("tinyasr terlalu lama memproses audio."));
        stopEngine(target);
      }, REQUEST_TIMEOUT_MS);
      target.pending = {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      };
      target.child.stdin?.write(`${fields.join("\t")}\n`);
    });
    return applyCodingVocabulary(cleanTranscript(text));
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
    return {
      available: true,
      model: path.basename(model).replace(/\.tzf$/, ""),
      engine: path.basename(binary),
    };
  } catch (error) {
    return {
      available: false,
      model: null,
      engine: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function currentWhisperModel(): string {
  try {
    return path.basename(resolvePaths().model).replace(/\.tzf$/, "");
  } catch {
    return DEFAULT_MODEL.replace(/\.tzf$/, "");
  }
}

export function shutdownWhisperServer() {
  stopEngine(engine);
  engine = null;
}
