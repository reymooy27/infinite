import { useCallback, useEffect, useRef, useState } from "react";
import { buildWsUrl } from "@/lib/ws";
import workletUrl from "./pcmWorklet.ts?worker&url";

export type VoiceStatus =
  | "idle"
  | "connecting"
  | "recording"
  | "processing"
  | "editable"
  | "error";

export interface UseVoiceToTextOptions {
  lang?: string;
  onError?: (error: Error) => void;
}

interface SpeechStreamText {
  committed: string;
  tentative: string;
}

interface VoiceSession {
  id: number;
  ws: WebSocket | null;
  audioContext: AudioContext | null;
  stream: MediaStream | null;
  worklet: AudioWorkletNode | null;
  ready: boolean;
  pending: ArrayBuffer[];
  finished: boolean;
  intentional: boolean;
  finishTimer: ReturnType<typeof setTimeout> | null;
}

const MAX_SESSION_MS = 5 * 60_000;
const FINISH_TIMEOUT_MS = 30_000;

function floatToPcm16(samples: Float32Array): ArrayBuffer {
  const output = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0));
    output[i] = Math.round(clamped < 0 ? clamped * 32768 : clamped * 32767);
  }
  return output.buffer;
}

function microphoneError(error: unknown): Error {
  if (error instanceof Error) {
    if (error.name === "NotAllowedError" || error.name === "SecurityError") {
      return new Error("Izin mikrofon ditolak. Aktifkan mikrofon untuk situs ini.");
    }
    if (error.name === "NotFoundError") {
      return new Error("Mikrofon tidak ditemukan.");
    }
    return error;
  }
  return new Error(String(error));
}

export function useVoiceToText(options: UseVoiceToTextOptions = {}) {
  const { lang = "id", onError } = options;
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [finalTranscript, setFinalTranscript] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [error, setError] = useState<Error | null>(null);
  const [level, setLevel] = useState(0);

  const statusRef = useRef<VoiceStatus>("idle");
  const sessionRef = useRef<VoiceSession | null>(null);
  const sessionCounterRef = useRef(0);
  const stopRef = useRef<(() => void) | null>(null);

  const updateStatus = useCallback(
    (next: VoiceStatus) => {
      statusRef.current = next;
      setStatus(next);
    },
    [],
  );

  const clearTimers = useCallback(() => {
    const session = sessionRef.current;
    if (session?.finishTimer) {
      clearTimeout(session.finishTimer);
      session.finishTimer = null;
    }
  }, []);

  const cleanupAudio = useCallback((session: VoiceSession) => {
    const { worklet, audioContext, stream } = session;
    if (worklet) {
      try {
        worklet.port.onmessage = null;
        worklet.disconnect();
        worklet.port.close();
      } catch {
        session.worklet = null;
      }
      session.worklet = null;
    }
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      session.stream = null;
    }
    if (audioContext) {
      void audioContext.close().catch(() => {});
      session.audioContext = null;
    }
  }, []);

  const endSession = useCallback(
    (session: VoiceSession, sendCancel = false) => {
      if (sessionRef.current?.id !== session.id) return;
      session.intentional = true;
      cleanupAudio(session);
      if (session.ws) {
        const ws = session.ws;
        session.ws = null;
        try {
          if (sendCancel && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "cancel" }));
          }
        } catch {
          session.ws = null;
        }
        try {
          ws.close();
        } catch {
          session.ws = null;
        }
      }
      if (session.finishTimer) {
        clearTimeout(session.finishTimer);
        session.finishTimer = null;
      }
      if (sessionRef.current?.id === session.id) sessionRef.current = null;
    },
    [cleanupAudio],
  );

  const reset = useCallback(() => {
    const session = sessionRef.current;
    if (session) endSession(session, true);
    clearTimers();
    setLevel(0);
    setFinalTranscript("");
    setInterimTranscript("");
    setError(null);
    updateStatus("idle");
  }, [clearTimers, endSession, updateStatus]);

  const cancel = useCallback(() => {
    const session = sessionRef.current;
    if (session) endSession(session, true);
    clearTimers();
    setLevel(0);
    setInterimTranscript("");
    updateStatus("idle");
  }, [clearTimers, endSession, updateStatus]);

  const failSession = useCallback(
    (session: VoiceSession, cause: unknown) => {
      if (sessionRef.current?.id !== session.id) return;
      const nextError = cause instanceof Error ? cause : new Error(String(cause));
      endSession(session, false);
      setError(nextError);
      setLevel(0);
      setInterimTranscript("");
      updateStatus("error");
      onError?.(nextError);
    },
    [endSession, onError, updateStatus],
  );

  const start = useCallback(() => {
    const current = sessionRef.current;
    if (current) endSession(current, true);
    clearTimers();
    const id = ++sessionCounterRef.current;
    const session: VoiceSession = {
      id,
      ws: null,
      audioContext: null,
      stream: null,
      worklet: null,
      ready: false,
      pending: [],
      finished: false,
      intentional: false,
      finishTimer: null,
    };
    sessionRef.current = session;
    setFinalTranscript("");
    setInterimTranscript("");
    setError(null);
    setLevel(0);
    updateStatus("connecting");

    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Browser tidak mendukung akses mikrofon.");
        }
        const streamPromise = navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });

        const AudioContextCtor =
          window.AudioContext ||
          (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioContextCtor) throw new Error("Browser tidak mendukung AudioContext.");
        let audioContext: AudioContext;
        try {
          audioContext = new AudioContextCtor({ sampleRate: 16000 });
        } catch {
          audioContext = new AudioContextCtor();
        }
        session.audioContext = audioContext;
        let stream: MediaStream;
        try {
          await audioContext.audioWorklet.addModule(workletUrl);
          stream = await streamPromise;
        } catch (cause) {
          void streamPromise
            .then((late) => {
              for (const track of late.getTracks()) track.stop();
            })
            .catch(() => {});
          throw cause;
        }
        if (sessionRef.current?.id !== id) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }
        session.stream = stream;

        const worklet = new AudioWorkletNode(audioContext, "infinite-pcm-capture", {
          channelCount: 1,
        });
        session.worklet = worklet;
        const ws = new WebSocket(buildWsUrl("/ws/voice", {}));
        session.ws = ws;

        const sendAudio = (buffer: ArrayBuffer) => {
          if (session.ready && ws.readyState === WebSocket.OPEN) {
            ws.send(buffer);
          } else {
            session.pending.push(buffer);
          }
        };

        worklet.port.onmessage = (
          event: MessageEvent<{ type?: string; pcm?: Float32Array; value?: number }>,
        ) => {
          if (sessionRef.current?.id !== id) return;
          const message = event.data;
          if (message?.type === "chunk" && message.pcm) {
            sendAudio(floatToPcm16(message.pcm));
          } else if (message?.type === "level" && typeof message.value === "number") {
            setLevel(message.value);
          }
        };
        worklet.onprocessorerror = () => failSession(session, new Error("Pemrosesan mikrofon gagal."));
        for (const track of stream.getTracks()) {
          track.addEventListener(
            "ended",
            () => failSession(session, new Error("Mikrofon terputus.")),
            { once: true },
          );
        }
        audioContext.createMediaStreamSource(stream).connect(worklet);
        worklet.connect(audioContext.destination);
        await audioContext.resume();
        if (sessionRef.current?.id !== id) return;
        worklet.port.postMessage("start");

        const finish = () => {
          if (sessionRef.current?.id !== id) return;
          if (session.finished) return;
          session.finished = true;
          endSession(session, false);
          setLevel(0);
          setInterimTranscript("");
          updateStatus("editable");
        };

        ws.onopen = () => {
          if (sessionRef.current?.id !== id) return;
          ws.send(
            JSON.stringify({
              type: "start",
              language: lang,
              sampleRate: 16000,
              audioEncoding: "pcm16",
              partialText: true,
            }),
          );
        };
        ws.onmessage = (event) => {
          if (sessionRef.current?.id !== id) return;
          let message: {
            type?: string;
            message?: string;
            text?: string | SpeechStreamText;
          };
          try {
            message = JSON.parse(String(event.data));
          } catch {
            failSession(session, new Error("Balasan voice server tidak valid."));
            return;
          }
          if (message.type === "ready") {
            session.ready = true;
            updateStatus("recording");
            const queued = session.pending;
            session.pending = [];
            for (const buffer of queued) {
              if (ws.readyState === WebSocket.OPEN) ws.send(buffer);
            }
            session.finishTimer = setTimeout(() => {
              if (sessionRef.current?.id === id && statusRef.current === "recording") {
                stopRef.current?.();
              }
            }, MAX_SESSION_MS);
            return;
          }
          if (message.type === "update" && message.text && typeof message.text === "object") {
            setFinalTranscript(message.text.committed);
            setInterimTranscript(message.text.tentative);
            return;
          }
          if (message.type === "finished" && typeof message.text === "string") {
            setFinalTranscript(message.text);
            setInterimTranscript("");
            finish();
            return;
          }
          if (message.type === "error") {
            failSession(session, new Error(message.message || "Voice transcription gagal."));
          }
        };
        ws.onclose = () => {
          if (sessionRef.current?.id !== id || session.intentional || session.finished) return;
          if (statusRef.current === "editable" || statusRef.current === "error" || statusRef.current === "idle") {
            return;
          }
          failSession(session, new Error("Koneksi voice server terputus."));
        };
        ws.onerror = () => {
          if (sessionRef.current?.id !== id || session.intentional || session.finished) return;
          failSession(session, new Error("Gagal terhubung ke voice server."));
        };
      } catch (cause) {
        if (sessionRef.current?.id !== id) return;
        failSession(session, microphoneError(cause));
      }
    })();
  }, [clearTimers, endSession, failSession, lang, updateStatus]);

  const stop = useCallback(() => {
    const session = sessionRef.current;
    if (!session) return;
    if (statusRef.current !== "recording") return;
    updateStatus("processing");
    if (session.finishTimer) {
      clearTimeout(session.finishTimer);
      session.finishTimer = null;
    }
    const ws = session.ws;
    const worklet = session.worklet;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      failSession(session, new Error("Koneksi voice server sudah tertutup."));
      return;
    }
    const sendFinish = () => {
      if (sessionRef.current?.id !== session.id) return;
      cleanupAudio(session);
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "finish" }));
        session.finishTimer = setTimeout(() => {
          if (sessionRef.current?.id === session.id) {
            failSession(session, new Error("Voice server tidak merespons saat menyelesaikan transkrip."));
          }
        }, FINISH_TIMEOUT_MS);
      } else {
        failSession(session, new Error("Koneksi voice server terputus."));
      }
    };
    if (worklet) {
      let done = false;
      const previous = worklet.port.onmessage;
      const timeout = setTimeout(() => {
        if (done) return;
        done = true;
        sendFinish();
      }, 1_500);
      worklet.port.onmessage = (event) => {
        const message = event.data as { type?: string; pcm?: Float32Array; value?: number };
        if (message?.type === "stopped") {
          if (done) return;
          done = true;
          clearTimeout(timeout);
          sendFinish();
          return;
        }
        if (previous) previous.call(worklet.port, event);
      };
      worklet.port.postMessage("stop");
    } else {
      sendFinish();
    }
  }, [cleanupAudio, failSession, updateStatus]);
  stopRef.current = stop;

  useEffect(() => {
    return () => {
      const session = sessionRef.current;
      if (session) endSession(session, true);
      clearTimers();
    };
  }, [clearTimers, endSession]);

  const transcript = finalTranscript + (interimTranscript ? `${finalTranscript ? " " : ""}${interimTranscript}` : "");

  return {
    status,
    transcript,
    finalTranscript,
    interimTranscript,
    error,
    level,
    start,
    stop,
    cancel,
    reset,
  };
}
