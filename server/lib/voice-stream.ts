import type { IncomingMessage } from "node:http";
import { WebSocket, type RawData } from "ws";
import { logger } from "./logger.js";
import {
  appendTranscript,
  encodeWav,
  findQuietCut,
  pcm16ToFloat32,
  rms,
  TARGET_SAMPLE_RATE,
} from "./voice-audio.js";
import { currentWhisperModel, ensureWhisperServer, transcribeWav } from "./whisper.js";

const MAX_SESSION_SAMPLES = 5 * 60 * TARGET_SAMPLE_RATE;
const MAX_FRAME_BYTES = 64_000;
const MIN_PARTIAL_SAMPLES = 1.2 * TARGET_SAMPLE_RATE;
const MAX_SEGMENT_SAMPLES = 20 * TARGET_SAMPLE_RATE;
const PARTIAL_INTERVAL_MS = 2_500;
const SILENCE_RMS = 0.0015;
const MAX_START_BYTES = 4_096;

function envInt(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

const FINAL_BEAM_SIZE = envInt("WHISPER_BEAM_SIZE", 5);
const TENTATIVE_BEAM_SIZE = envInt("WHISPER_TENTATIVE_BEAM_SIZE", 1);

type AudioEncoding = "pcm16" | "float32";

interface StartCommand {
  type: "start";
  language?: string;
  sampleRate?: number;
  audioEncoding?: AudioEncoding;
  partialText?: boolean;
}

function toBytes(data: RawData): Uint8Array {
  if (Array.isArray(data)) return Buffer.concat(data);
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

function defaultLanguage(): string {
  const language = process.env.WHISPER_LANGUAGE || "id";
  return /^(auto|[a-z]{2,3})$/.test(language) ? language : "id";
}

function messageFromError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function handleVoiceSocket(ws: WebSocket, _req: IncomingMessage) {
  let started = false;
  let starting = false;
  let closed = false;
  let finishing = false;
  let processing = false;
  let dirty = false;
  let allowPartial = true;
  let language = defaultLanguage();
  let encoding: AudioEncoding = "pcm16";
  let totalSamples = 0;
  let segmentChunks: Float32Array[] = [];
  let segmentLength = 0;
  let committed = "";
  let tentative = "";
  let lastEmittedCommitted = "";
  let lastEmittedTentative = "";
  let revision = 0;
  let lastPartialAt = 0;
  const abort = new AbortController();
  let tentativeAbort: AbortController | null = null;

  const safeSend = (payload: unknown) => {
    if (closed || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      return;
    }
  };

  const fail = (message: string) => {
    if (closed) return;
    abort.abort();
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: "error", message }));
      } catch {
        closed = true;
      }
    }
    closed = true;
    try {
      ws.close(1011, "voice error");
    } catch {
      return;
    }
  };

  const allSamples = (): Float32Array => {
    const output = new Float32Array(segmentLength);
    let offset = 0;
    for (const chunk of segmentChunks) {
      output.set(chunk, offset);
      offset += chunk.length;
    }
    return output;
  };

  const replaceSegment = (samples: Float32Array) => {
    segmentChunks = samples.length > 0 ? [samples] : [];
    segmentLength = samples.length;
  };

  const appendSamples = (samples: Float32Array) => {
    if (samples.length === 0) return;
    segmentChunks.push(samples);
    segmentLength += samples.length;
    totalSamples += samples.length;
  };

  const emitUpdate = () => {
    if (closed) return;
    if (committed === lastEmittedCommitted && tentative === lastEmittedTentative) return;
    lastEmittedCommitted = committed;
    lastEmittedTentative = tentative;
    revision += 1;
    safeSend({ type: "update", revision, text: { committed, tentative } });
  };

  const transcribeChunk = async (
    samples: Float32Array,
    options: { fresh?: boolean; beamSize?: number; signal?: AbortSignal } = {},
  ): Promise<string> => {
    if (samples.length === 0 || rms(samples) < SILENCE_RMS) return "";
    const wav = encodeWav(samples, TARGET_SAMPLE_RATE);
    const signal = options.signal
      ? AbortSignal.any([abort.signal, options.signal])
      : abort.signal;
    return transcribeWav(wav, {
      language,
      prompt: committed ? committed.slice(-200) : undefined,
      signal,
      fresh: options.fresh,
      beamSize: options.beamSize,
    });
  };

  const transcribeTentative = async (samples: Float32Array): Promise<string> => {
    const controller = new AbortController();
    tentativeAbort = controller;
    try {
      return await transcribeChunk(samples, {
        beamSize: TENTATIVE_BEAM_SIZE,
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted || finishing || closed) return "";
      throw error;
    } finally {
      if (tentativeAbort === controller) tentativeAbort = null;
    }
  };

  const pump = async () => {
    if (processing || closed) return;
    processing = true;
    try {
      while (!closed) {
        if (finishing) {
          while (segmentLength > 0 && !closed) {
            const samples = allSamples();
            const cut =
              samples.length > MAX_SEGMENT_SAMPLES
                ? findQuietCut(samples, MAX_SEGMENT_SAMPLES, TARGET_SAMPLE_RATE)
                : samples.length;
            const chunk = samples.subarray(0, cut);
            replaceSegment(samples.subarray(cut));
            const text = await transcribeChunk(chunk, { fresh: true, beamSize: FINAL_BEAM_SIZE });
            if (closed) return;
            if (text) committed = appendTranscript(committed, text);
            tentative = "";
            emitUpdate();
            if (cut >= samples.length) break;
          }
          if (closed) return;
          if (ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(JSON.stringify({ type: "finished", text: committed.trim() }));
            } catch {
              closed = true;
            }
          }
          closed = true;
          try {
            ws.close(1000, "done");
          } catch {
            return;
          }
          return;
        }

        if (segmentLength >= MAX_SEGMENT_SAMPLES) {
          const samples = allSamples();
          const cut = findQuietCut(samples, MAX_SEGMENT_SAMPLES, TARGET_SAMPLE_RATE);
          const chunk = samples.subarray(0, cut);
          replaceSegment(samples.subarray(cut));
          const text = await transcribeChunk(chunk, { fresh: true, beamSize: FINAL_BEAM_SIZE });
          if (closed) return;
          if (text) committed = appendTranscript(committed, text);
          tentative = "";
          emitUpdate();
          continue;
        }

        if (
          allowPartial &&
          segmentLength >= MIN_PARTIAL_SAMPLES &&
          Date.now() - lastPartialAt >= PARTIAL_INTERVAL_MS
        ) {
          lastPartialAt = Date.now();
          const snapshot = allSamples();
          if (rms(snapshot) >= SILENCE_RMS) {
            const text = await transcribeTentative(snapshot);
            if (closed) return;
            if (text !== tentative) {
              tentative = text;
              emitUpdate();
            }
          }
        }
        break;
      }
    } catch (error) {
      if (closed || abort.signal.aborted) return;
      logger.warn("[Voice] Transcription session failed", { error: messageFromError(error) });
      fail(messageFromError(error));
    } finally {
      processing = false;
      if (!closed && (dirty || finishing)) {
        dirty = false;
        queueMicrotask(() => void pump());
      }
    }
  };

  const handleStart = (command: StartCommand) => {
    if (started || starting) {
      fail("Voice session already started.");
      return;
    }
    if (command.sampleRate !== undefined && command.sampleRate !== TARGET_SAMPLE_RATE) {
      fail("Voice audio must be 16000 Hz mono.");
      return;
    }
    if (
      command.audioEncoding !== undefined &&
      command.audioEncoding !== "pcm16" &&
      command.audioEncoding !== "float32"
    ) {
      fail("Unsupported audio encoding.");
      return;
    }
    if (command.language !== undefined) {
      if (typeof command.language !== "string" || !/^(auto|[a-z]{2,3})$/.test(command.language)) {
        fail("Unsupported language.");
        return;
      }
      language = command.language;
    }
    if (command.audioEncoding) encoding = command.audioEncoding;
    if (command.partialText === false) allowPartial = false;
    starting = true;
    void (async () => {
      try {
        await ensureWhisperServer();
        if (closed) return;
        started = true;
        starting = false;
        safeSend({ type: "ready", language, model: currentWhisperModel() });
      } catch (error) {
        starting = false;
        if (!closed) {
          logger.warn("[Voice] Engine unavailable", { error: messageFromError(error) });
          fail(messageFromError(error));
        }
      }
    })();
  };

  const handleCommand = (raw: string) => {
    if (raw.length > MAX_START_BYTES) {
      fail("Voice command is too large.");
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      fail("Invalid voice command.");
      return;
    }
    if (!parsed || typeof parsed !== "object" || !("type" in parsed)) {
      fail("Invalid voice command.");
      return;
    }
    const command = parsed as { type?: unknown };
    if (command.type === "start") {
      handleStart(parsed as StartCommand);
      return;
    }
    if (command.type === "finish") {
      if (!started) {
        fail("Start voice transcription before finishing.");
        return;
      }
      if (finishing) return;
      finishing = true;
      tentativeAbort?.abort();
      dirty = true;
      void pump();
      return;
    }
    if (command.type === "cancel") {
      closed = true;
      abort.abort();
      try {
        ws.close(1000, "cancelled");
      } catch {
        return;
      }
      return;
    }
    fail("Unknown voice command.");
  };

  const handleAudio = (data: RawData) => {
    if (!started) {
      fail("Start voice transcription before sending audio.");
      return;
    }
    if (finishing) return;
    const bytes = toBytes(data);
    if (bytes.byteLength > MAX_FRAME_BYTES) {
      fail("Voice audio chunk is too large.");
      return;
    }
    let samples: Float32Array;
    if (encoding === "pcm16") {
      if (bytes.byteLength % 2 !== 0) {
        fail("Invalid PCM16 audio chunk.");
        return;
      }
      samples = pcm16ToFloat32(bytes);
    } else {
      if (bytes.byteLength % 4 !== 0) {
        fail("Invalid Float32 audio chunk.");
        return;
      }
      samples = new Float32Array(bytes.slice().buffer);
    }
    appendSamples(samples);
    if (totalSamples > MAX_SESSION_SAMPLES) {
      fail("Rekaman terlalu panjang (maksimal 5 menit).");
      return;
    }
    dirty = true;
    void pump();
  };

  ws.on("message", (data, isBinary) => {
    if (closed) return;
    if (isBinary) {
      handleAudio(data);
      return;
    }
    const raw = typeof data === "string" ? data : Buffer.from(toBytes(data)).toString("utf8");
    handleCommand(raw);
  });

  ws.on("close", () => {
    closed = true;
    abort.abort();
  });
  ws.on("error", () => {
    closed = true;
    abort.abort();
  });
}
