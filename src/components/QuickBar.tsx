// @ts-nocheck
import { useCallback } from "react";
import { Copy, MoreHorizontal } from "lucide-react";
import VoiceInlineButton from "@/components/VoiceInlineButton";
import { useSettingsStore } from "@/stores/useSettingsStore";
import type { QuickBarSlot } from "@/stores/useSettingsStore";

export function QuickBar({
  onSend,
  onCopy,
  onPaste,
  onVoice,
  onVoicePreview,
  voiceShortcutEvent,
  voiceLang,
  onToggleDrawer,
  copyFeedback,
  pasteFeedback,
  drawerOpen,
}: {
  onSend: (data: string) => void;
  onCopy: () => void;
  onPaste: () => void;
  onVoice: (text: string) => void;
  onVoicePreview?: (preview: { committed: string; tentative: string }) => void;
  voiceShortcutEvent?: string;
  voiceLang?: string;
  onToggleDrawer: () => void;
  copyFeedback: boolean;
  pasteFeedback: boolean;
  drawerOpen: boolean;
}) {
  const slots = useSettingsStore((s) => s.quickBarSlots);

  const press = useCallback(
    (s: QuickBarSlot) => {
      if (navigator.vibrate) navigator.vibrate(10);
      onSend(s.data);
    },
    [onSend],
  );

  const btn = "shrink-0 w-12 h-10 flex items-center justify-center rounded-lg bg-neutral-800 active:bg-neutral-600 text-[11px] font-mono text-neutral-300 transition-colors";

  return (
    <div
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      className="flex items-center gap-1 px-2 py-1.5 bg-neutral-900 border border-neutral-700 rounded-lg overflow-x-auto scrollbar-hide"
    >
      <VoiceInlineButton
        onText={onVoice}
        onPreview={onVoicePreview}
        shortcutEvent={voiceShortcutEvent}
        lang={voiceLang}
        iconSize={13}
        className={`${btn} !text-blue-400`}
      />
      {slots.map((s, i) => (
        <button key={`${s.label}-${i}`} onClick={() => press(s)} className={btn}>{s.label}</button>
      ))}
      <button onClick={onCopy} className={btn}>
        {copyFeedback ? <span className="text-green-400 text-[10px]">✓</span> : <Copy size={13} />}
      </button>
      <button onClick={onPaste} className={btn}>
        {pasteFeedback ? <span className="text-green-400 text-[10px]">✓</span> : <span className="text-[10px]">Paste</span>}
      </button>
      <button
        onClick={onToggleDrawer}
        className={`${btn} ${drawerOpen ? "!bg-neutral-600 text-white" : ""}`}
      >
        <MoreHorizontal size={14} />
      </button>
    </div>
  );
}
