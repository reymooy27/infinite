import { useCallback, useRef, useState } from "react";
import {
  ExpoSpeechRecognitionModule as SR,
  useSpeechRecognitionEvent,
} from "expo-speech-recognition";

export interface UseDictationOptions {
  lang?: string;
  onEnd?: (transcript: string) => void;
  onError?: (error: string) => void;
}

export function useDictation(options: UseDictationOptions = {}) {
  const { lang = "id-ID" } = options;
  const [recording, setRecording] = useState(false);
  const [finalText, setFinalText] = useState("");
  const [interim, setInterim] = useState("");

  const onEndRef = useRef(options.onEnd);
  onEndRef.current = options.onEnd;
  const onErrorRef = useRef(options.onError);
  onErrorRef.current = options.onError;
  const finalRef = useRef("");

  useSpeechRecognitionEvent("start", () => setRecording(true));
  useSpeechRecognitionEvent("result", (event) => {
    const result = event.results?.[0];
    if (!result) return;
    if (event.isFinal) {
      finalRef.current = finalRef.current
        ? `${finalRef.current} ${result.transcript}`
        : result.transcript;
      setFinalText(finalRef.current);
      setInterim("");
    } else {
      setInterim(result.transcript);
    }
  });
  useSpeechRecognitionEvent("error", (event) => {
    if (event.error !== "no-speech" && event.error !== "aborted") {
      onErrorRef.current?.(event.error);
    }
    setInterim("");
  });
  useSpeechRecognitionEvent("end", () => {
    setRecording(false);
    setInterim("");
    const text = finalRef.current;
    finalRef.current = "";
    setFinalText("");
    onEndRef.current?.(text);
  });

  const start = useCallback(async () => {
    const permission = await SR.requestPermissionsAsync();
    if (!permission.granted) {
      onErrorRef.current?.("Izin mikrofon ditolak");
      return;
    }
    finalRef.current = "";
    setFinalText("");
    setInterim("");
    SR.start({ lang, interimResults: true, continuous: true });
  }, [lang]);

  const stop = useCallback(() => SR.stop(), []);

  return {
    recording,
    text: finalText + (interim ? (finalText ? " " : "") + interim : ""),
    start,
    stop,
  };
}
