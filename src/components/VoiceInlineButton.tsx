import { useEffect, useRef } from "react";
import { Loader2, Mic, MicOff } from "lucide-react";
import { useVoiceToText } from "@/hooks/useVoiceToText";

const BAR_WEIGHTS = [0.45, 0.75, 1, 0.65, 0.4];

interface VoiceInlineButtonProps {
  onText: (text: string) => void;
  onPreview?: (preview: { committed: string; tentative: string }) => void;
  shortcutEvent?: string;
  className?: string;
  iconSize?: number;
  title?: string;
}

export default function VoiceInlineButton({
  onText,
  onPreview,
  shortcutEvent,
  className = "",
  iconSize = 15,
  title = "Voice input (Ctrl/Cmd+Shift+Space)",
}: VoiceInlineButtonProps) {
  const {
    status,
    finalTranscript,
    interimTranscript,
    error,
    level,
    start,
    stop,
    cancel,
    reset,
  } = useVoiceToText({ lang: "id" });
  const onTextRef = useRef(onText);
  onTextRef.current = onText;
  const onPreviewRef = useRef(onPreview);
  onPreviewRef.current = onPreview;

  useEffect(() => {
    if (status !== "editable") return;
    const text = finalTranscript.trim();
    if (text) onTextRef.current(text);
    reset();
  }, [status, finalTranscript, reset]);

  useEffect(() => {
    const emit = onPreviewRef.current;
    if (!emit) return;
    const active = status === "connecting" || status === "recording" || status === "processing";
    emit(
      active
        ? { committed: finalTranscript, tentative: interimTranscript }
        : { committed: "", tentative: "" },
    );
  }, [status, finalTranscript, interimTranscript]);

  const recording = status === "recording";
  const busy = status === "connecting" || status === "processing";
  const active = recording || busy;
  const label = error
    ? error.message
    : recording
      ? "Stop recording"
      : busy
        ? "Cancel voice input"
        : title;

  const handleClick = () => {
    if (recording) stop();
    else if (busy) cancel();
    else {
      reset();
      start();
    }
  };
  const clickRef = useRef(handleClick);
  clickRef.current = handleClick;

  useEffect(() => {
    if (!shortcutEvent) return;
    const handler = () => clickRef.current();
    window.addEventListener(shortcutEvent, handler);
    return () => window.removeEventListener(shortcutEvent, handler);
  }, [shortcutEvent]);

  return (
    <button
      type="button"
      onClick={handleClick}
      title={label}
      aria-label={label}
      className={`${className} ${
        active ? "!w-auto min-w-9 !bg-red-500/15 px-2 !text-rose-300" : ""
      }`}
    >
      {recording ? (
        <span className="flex h-5 items-center gap-0.5" aria-hidden="true">
          {BAR_WEIGHTS.map((weight, index) => (
            <span
              key={index}
              className="w-1 rounded-full bg-current transition-all duration-100"
              style={{ height: `${3 + Math.min(1, level * weight) * 15}px` }}
            />
          ))}
        </span>
      ) : busy ? (
        <Loader2 size={iconSize} className="animate-spin" />
      ) : status === "error" ? (
        <MicOff size={iconSize} className="text-red-400" />
      ) : (
        <Mic size={iconSize} />
      )}
    </button>
  );
}
