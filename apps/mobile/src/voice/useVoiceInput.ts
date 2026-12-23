import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import {
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioStream,
  type AudioStream,
  type AudioStreamBuffer,
} from "expo-audio";
import { getApiBase, getWsBase } from "@/config";
import { normalizePcm16, pcm16Level } from "./audio";
import { parseVoiceMessage } from "./protocol";

export type VoiceInputStatus =
  | "idle"
  | "connecting"
  | "recording"
  | "processing"
  | "error";

export interface VoiceInputOptions {
  lang?: string;
  onFinal?: (text: string) => void;
}

interface Session {
  id: number;
  ws: WebSocket | null;
  ready: boolean;
  audioStarted: boolean;
  active: boolean;
  pending: ArrayBuffer[];
  startedAt: number;
  tickTimer: ReturnType<typeof setInterval> | null;
  maxTimer: ReturnType<typeof setTimeout> | null;
  finishTimer: ReturnType<typeof setTimeout> | null;
}

const MAX_SESSION_MS = 5 * 60_000;
const FINISH_TIMEOUT_MS = 30_000;
const MAX_PENDING_CHUNKS = 300;

export function useVoiceInput(options: VoiceInputOptions = {}) {
  const { lang = "id", onFinal } = options;
  const [status, setStatus] = useState<VoiceInputStatus>("idle");
  const [committed, setCommitted] = useState("");
  const [tentative, setTentative] = useState("");
  const [error, setError] = useState<Error | null>(null);
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [available, setAvailable] = useState<boolean | null>(null);

  const statusRef = useRef<VoiceInputStatus>("idle");
  const sessionRef = useRef<Session | null>(null);
  const streamRef = useRef<AudioStream | null>(null);
  const counterRef = useRef(0);
  const stopRef = useRef<(() => void) | null>(null);
  const onFinalRef = useRef(onFinal);
  onFinalRef.current = onFinal;

  const updateStatus = useCallback((next: VoiceInputStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const clearTimers = useCallback((session: Session) => {
    if (session.tickTimer) {
      clearInterval(session.tickTimer);
      session.tickTimer = null;
    }
    if (session.maxTimer) {
      clearTimeout(session.maxTimer);
      session.maxTimer = null;
    }
    if (session.finishTimer) {
      clearTimeout(session.finishTimer);
      session.finishTimer = null;
    }
  }, []);

  const restoreAudioMode = useCallback(() => {
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
  }, []);

  const endSession = useCallback(
    (session: Session, sendCancel: boolean) => {
      if (sessionRef.current?.id !== session.id) return;
      session.active = false;
      clearTimers(session);
      try {
        if (sendCancel && session.ws?.readyState === WebSocket.OPEN) {
          session.ws.send(JSON.stringify({ type: "cancel" }));
        }
      } catch {
        session.ws = null;
      }
      try {
        session.ws?.close();
      } catch {
        session.ws = null;
      }
      session.ws = null;
      session.pending = [];
      streamRef.current?.stop();
      restoreAudioMode();
      setLevel(0);
      if (sessionRef.current?.id === session.id) sessionRef.current = null;
    },
    [clearTimers, restoreAudioMode],
  );

  const failSession = useCallback(
    (session: Session, cause: unknown) => {
      if (sessionRef.current?.id !== session.id) return;
      const nextError = cause instanceof Error ? cause : new Error(String(cause));
      endSession(session, false);
      setError(nextError);
      setTentative("");
      setElapsed(0);
      updateStatus("error");
    },
    [endSession, updateStatus],
  );

  const sendAudio = useCallback((session: Session, pcm: ArrayBuffer) => {
    if (session.ws?.readyState === WebSocket.OPEN && session.ready) {
      try {
        session.ws.send(pcm);
        return;
      } catch {
        session.ws = null;
      }
    }
    if (session.pending.length < MAX_PENDING_CHUNKS) session.pending.push(pcm);
  }, []);

  const beginIfReady = useCallback(
    (session: Session) => {
      if (!session.active || !session.ready || !session.audioStarted) return;
      if (statusRef.current !== "connecting") return;
      session.startedAt = Date.now();
      for (const pcm of session.pending) sendAudio(session, pcm);
      session.pending = [];
      updateStatus("recording");
      session.tickTimer = setInterval(() => {
        setElapsed((Date.now() - session.startedAt) / 1000);
      }, 250);
      session.maxTimer = setTimeout(() => stopRef.current?.(), MAX_SESSION_MS);
    },
    [sendAudio, updateStatus],
  );

  const onBuffer = useCallback(
    (buffer: AudioStreamBuffer) => {
      const session = sessionRef.current;
      if (!session || !session.active) return;
      if (statusRef.current === "idle" || statusRef.current === "error") {
        return;
      }
      const pcm = normalizePcm16(buffer.data, buffer.sampleRate, buffer.channels);
      setLevel(pcm16Level(pcm));
      sendAudio(session, pcm);
    },
    [sendAudio],
  );

  const { stream } = useAudioStream({
    sampleRate: 16000,
    channels: 1,
    encoding: "int16",
    onBuffer,
  });
  streamRef.current = stream;

  const start = useCallback(() => {
    const current = sessionRef.current;
    if (current) endSession(current, true);
    const id = ++counterRef.current;
    const session: Session = {
      id,
      ws: null,
      ready: false,
      audioStarted: false,
      active: true,
      pending: [],
      startedAt: 0,
      tickTimer: null,
      maxTimer: null,
      finishTimer: null,
    };
    sessionRef.current = session;
    setCommitted("");
    setTentative("");
    setError(null);
    setElapsed(0);
    setLevel(0);
    updateStatus("connecting");

    void (async () => {
      try {
        const permission = await requestRecordingPermissionsAsync();
        if (!permission.granted) {
          throw new Error(
            permission.canAskAgain
              ? "Izin mikrofon ditolak. Coba lagi dan izinkan akses mikrofon."
              : "Izin mikrofon diblokir. Aktifkan mikrofon untuk Infinite di pengaturan Android.",
          );
        }
        if (sessionRef.current?.id !== id) return;
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        if (sessionRef.current?.id !== id) return;

        const ws = new WebSocket(`${getWsBase()}/ws/voice`);
        session.ws = ws;
        ws.onopen = () => {
          try {
            ws.send(
              JSON.stringify({
                type: "start",
                language: lang,
                sampleRate: 16000,
                audioEncoding: "pcm16",
                partialText: true,
              }),
            );
          } catch {
            failSession(session, new Error("Gagal memulai sesi voice."));
          }
        };
        ws.onmessage = (event) => {
          if (!session.active) return;
          const message = parseVoiceMessage(String(event.data));
          if (!message) return;
          if (message.type === "ready") {
            session.ready = true;
            beginIfReady(session);
            return;
          }
          if (message.type === "update") {
            if (message.text) {
              setCommitted(message.text.committed);
              setTentative(message.text.tentative);
            }
            return;
          }
          if (message.type === "finished") {
            clearTimers(session);
            const text = message.text;
            session.active = false;
            endSession(session, false);
            setCommitted(text);
            setTentative("");
            setElapsed(0);
            updateStatus("idle");
            onFinalRef.current?.(text);
            return;
          }
          failSession(session, new Error(message.message));
        };
        ws.onclose = () => {
          if (!session.active) return;
          if (statusRef.current === "idle" || statusRef.current === "error") return;
          failSession(session, new Error("Koneksi voice server terputus."));
        };
        ws.onerror = () => {
          if (!session.active) return;
          if (statusRef.current === "idle" || statusRef.current === "error") return;
          failSession(session, new Error("Tidak bisa terhubung ke voice server. Cek Server API URL."));
        };

        await streamRef.current?.start();
        if (sessionRef.current?.id !== id) return;
        session.audioStarted = true;
        beginIfReady(session);
      } catch (cause) {
        if (sessionRef.current?.id === id) failSession(session, cause);
      }
    })();
  }, [beginIfReady, endSession, failSession, lang, updateStatus]);

  const stop = useCallback(() => {
    const session = sessionRef.current;
    if (!session || statusRef.current !== "recording") return;
    updateStatus("processing");
    if (session.tickTimer) {
      clearInterval(session.tickTimer);
      session.tickTimer = null;
    }
    if (session.maxTimer) {
      clearTimeout(session.maxTimer);
      session.maxTimer = null;
    }
    streamRef.current?.stop();
    restoreAudioMode();
    const ws = session.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      failSession(session, new Error("Koneksi voice server sudah tertutup."));
      return;
    }
    session.finishTimer = setTimeout(() => {
      if (sessionRef.current?.id === session.id) {
        failSession(session, new Error("Voice server tidak merespons saat menyelesaikan transkrip."));
      }
    }, FINISH_TIMEOUT_MS);
    setTimeout(() => {
      if (!session.active || sessionRef.current?.id !== session.id) return;
      try {
        ws.send(JSON.stringify({ type: "finish" }));
      } catch {
        failSession(session, new Error("Koneksi voice server terputus."));
      }
    }, 100);
  }, [failSession, restoreAudioMode, updateStatus]);
  stopRef.current = stop;

  const cancel = useCallback(() => {
    const session = sessionRef.current;
    if (session) endSession(session, true);
    setCommitted("");
    setTentative("");
    setError(null);
    setElapsed(0);
    setLevel(0);
    updateStatus("idle");
  }, [endSession, updateStatus]);

  useEffect(() => {
    let alive = true;
    const check = () => {
      fetch(`${getApiBase()}/api/voice/status`)
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error("status failed"))))
        .then((data: { available?: boolean }) => {
          if (alive) setAvailable(Boolean(data.available));
        })
        .catch(() => {
          if (alive) setAvailable(false);
        });
    };
    check();
    const timer = setInterval(check, 15000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const clearTimer = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const subscription = AppState.addEventListener("change", (state) => {
      clearTimer();
      if (state === "active") return;
      const session = sessionRef.current;
      // Permission dialogs and other transient system UI pause the activity
      // while the session is still connecting; don't kill it there.
      if (!session?.active || statusRef.current !== "recording") return;
      // Android can't keep the microphone in the background without a
      // microphone foreground service. If the app really stays inactive,
      // finish the turn cleanly instead of discarding the recording.
      timer = setTimeout(() => {
        timer = null;
        if (AppState.currentState === "active") return;
        if (statusRef.current !== "recording") return;
        stopRef.current?.();
      }, 1000);
    });

    return () => {
      clearTimer();
      subscription.remove();
    };
  }, []);

  useEffect(
    () => () => {
      const session = sessionRef.current;
      if (session) endSession(session, true);
    },
    [endSession],
  );

  return {
    status,
    committed,
    tentative,
    error,
    level,
    elapsed,
    available,
    start,
    stop,
    cancel,
    reset: cancel,
  };
}